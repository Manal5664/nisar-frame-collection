param([int[]]$UserLevels = @(10,25,50,100,200), [int]$RunSeconds = 45, [switch]$BrowseOnly)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$root = Join-Path $env:TEMP ("nisars-frame-loadtest-" + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $root
$results = Join-Path $root 'results'
$null = New-Item -ItemType Directory -Path $results
$reportName = 'results-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,6)
$reportDirectory = Join-Path $project "loadtest\$reportName"
$env:LOADTEST_ROOT = $root
$env:DJANGO_SETTINGS_MODULE = 'config.settings_loadtest'
$env:AUTH_RATE_LIMIT_ENABLED = 'False'
$env:LOADTEST_CHECKOUT_ENABLED = if ($BrowseOnly) { '0' } else { '1' }
$server = $null
$serverProcessId = $null
$perfJob = $null
$completed = $false
$pythonExe = Join-Path $project '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $pythonExe)) { throw 'Create the Python 3.11+ .venv and install requirements-loadtest.txt first.' }
try {
    & $pythonExe manage.py migrate --noinput --settings=config.settings_loadtest *> (Join-Path $root 'migrate.log')
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic SQLite migrations failed; the PostgreSQL application database was not used.' }
    & $pythonExe loadtest/setup_synthetic_store.py *> (Join-Path $root 'seed.log')
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic catalog setup failed.' }

    $server = Start-Process -FilePath $pythonExe `
        -ArgumentList @('manage.py','runserver','127.0.0.1:8020','--noreload','--settings=config.settings_loadtest') `
        -WorkingDirectory $project -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $root 'server.stdout.log') `
        -RedirectStandardError (Join-Path $root 'server.stderr.log')
    $ready = $false
    for ($i=0; $i -lt 60; $i++) {
        try { $probe = Invoke-WebRequest -Uri 'http://127.0.0.1:8020/healthz/' -UseBasicParsing -TimeoutSec 2; if ($probe.StatusCode -eq 200) { $ready=$true; break } } catch {}
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Isolated synthetic web server did not become ready.' }
    $listener = Get-NetTCPConnection -LocalPort 8020 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$listener) { throw 'The isolated HTTP listener could not be identified for safe resource sampling.' }
    $serverProcessId = [int]$listener.OwningProcess

    $metricsFile = Join-Path $root 'server-resource-samples.csv'
    $perfJob = Start-Job -ArgumentList $serverProcessId,$metricsFile -ScriptBlock {
        param($serverPid,$outputFile)
        $logical = [Math]::Max(1, [Environment]::ProcessorCount)
        $previousCpu = $null; $previousAt = $null
        while ($true) {
            $p = Get-Process -Id $serverPid -ErrorAction SilentlyContinue
            if (!$p) { break }
            $now = Get-Date
            $counters = Get-Counter '\Processor(_Total)\% Processor Time','\Memory\Available MBytes','\Process(*)\ID Process','\Process(*)\Working Set - Private' -ErrorAction SilentlyContinue
            $systemCpu = $counters.CounterSamples | Where-Object { $_.Path -match 'processor\(_total\).*processor time$' } | Select-Object -First 1
            $availableMemory = $counters.CounterSamples | Where-Object { $_.Path -match 'memory\\available mbytes$' } | Select-Object -First 1
            $serverInstance = $null
            foreach ($idSample in ($counters.CounterSamples | Where-Object { $_.Path -match '\\process\(.*\)\\id process$' })) {
                if ([int]$idSample.CookedValue -eq $serverPid) {
                    $serverInstance = [regex]::Match($idSample.Path, '\\process\(([^)]+)\)').Groups[1].Value
                    break
                }
            }
            $serverMemory = if ($serverInstance) { $counters.CounterSamples | Where-Object { $_.Path -match ('\\process\(' + [regex]::Escape($serverInstance) + '\)\\working set - private$') } | Select-Object -First 1 } else { $null }
            $percent = 0.0
            if ($null -ne $previousCpu) {
                $seconds = [Math]::Max(.1, ($now-$previousAt).TotalSeconds)
                $percent = 100 * ($p.CPU-$previousCpu) / $seconds / $logical
            }
            $sample = [pscustomobject]@{
                timestamp=$now.ToString('o')
                system_cpu_percent=$(if($systemCpu){[Math]::Round($systemCpu.CookedValue,2)}else{$null})
                server_cpu_percent=[Math]::Round($percent,2)
                available_memory_mb=$(if($availableMemory){[Math]::Round($availableMemory.CookedValue,2)}else{$null})
                server_working_set_mb=$(if($serverMemory){[Math]::Round($serverMemory.CookedValue/1MB,2)}else{$null})
            }
            if (Test-Path -LiteralPath $outputFile) { $sample | Export-Csv -NoTypeInformation -Append -LiteralPath $outputFile }
            else { $sample | Export-Csv -NoTypeInformation -LiteralPath $outputFile }
            $previousCpu=$p.CPU; $previousAt=$now
            Start-Sleep -Seconds 1
        }
    }

    $locust = Join-Path $project '.venv\Scripts\locust.exe'
    if (!(Test-Path -LiteralPath $locust)) { throw 'Locust is not installed in .venv. Install requirements-loadtest.txt into the project virtual environment first.' }
    foreach ($users in $UserLevels) {
        if ($users -notin @(10,25,50,100,200)) { throw "Unsupported load level: $users" }
        $memorySample = Get-Counter '\Memory\Available MBytes' -ErrorAction SilentlyContinue
        if (!$memorySample) { throw 'Could not read available memory; stopping before the load test for safety.' }
        $freeMemoryMb = [Math]::Round($memorySample.CounterSamples[0].CookedValue)
        if ($users -ge 200 -and $freeMemoryMb -lt 2048) {
            Write-Output "SKIPPED $users users: only $freeMemoryMb MB RAM was free; 2 GB free is required for this local high-concurrency run."
            continue
        }
        if ($users -ge 100 -and $freeMemoryMb -lt 700) {
            Write-Output "SKIPPED $users users: only $freeMemoryMb MB RAM was free; 700 MB free is the local safety floor."
            continue
        }
        $duration = if ($users -ge 100) { [Math]::Max(75,$RunSeconds) } else { $RunSeconds }
        $prefix = Join-Path $results "users-$users"
        & $locust --locustfile (Join-Path $project 'loadtest\locustfile.py') --headless --host 'http://127.0.0.1:8020' `
            --users $users --spawn-rate 5 --run-time "${duration}s" --stop-timeout 15 `
            --csv $prefix --csv-full-history --html (Join-Path $results "users-$users.html")
        if ($LASTEXITCODE -ne 0) { throw "Locust failed at $users users (exit $LASTEXITCODE); higher levels were not run." }
        Write-Output "Finished isolated benchmark at $users users."
    }
    if ($server) {
        if ($serverProcessId) { Stop-Process -Id $serverProcessId -Force -ErrorAction SilentlyContinue }
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        $server = $null
    }
    if ($perfJob) {
        Wait-Job $perfJob -Timeout 5 | Out-Null
        Receive-Job $perfJob -ErrorAction SilentlyContinue | Out-Null
        Remove-Job $perfJob -Force -ErrorAction SilentlyContinue
        $perfJob = $null
    }
    Copy-Item -LiteralPath $results -Destination $reportDirectory -Recurse
    Copy-Item -LiteralPath $metricsFile -Destination (Join-Path $reportDirectory 'server-resource-samples.csv')
    $completed = $true
    Write-Output "Synthetic benchmark artifacts: $reportDirectory"
}
finally {
    if ($perfJob) { Stop-Job $perfJob -ErrorAction SilentlyContinue; Remove-Job $perfJob -Force -ErrorAction SilentlyContinue }
    if ($server) {
        if ($serverProcessId) { Stop-Process -Id $serverProcessId -Force -ErrorAction SilentlyContinue }
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        Get-CimInstance Win32_Process -Filter "ParentProcessId = $($server.Id)" -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    }
    Remove-Item Env:LOADTEST_ROOT -ErrorAction SilentlyContinue
    Remove-Item Env:DJANGO_SETTINGS_MODULE -ErrorAction SilentlyContinue
    Remove-Item Env:AUTH_RATE_LIMIT_ENABLED -ErrorAction SilentlyContinue
    Remove-Item Env:LOADTEST_CHECKOUT_ENABLED -ErrorAction SilentlyContinue
    if (!$completed) { Write-Output "Isolated test logs retained for diagnosis: $root" }
    elseif (Test-Path -LiteralPath $root) {
        $resolvedTemp = (Resolve-Path -LiteralPath $env:TEMP).Path.TrimEnd('\') + '\'
        $resolvedRoot = (Resolve-Path -LiteralPath $root).Path
        if ($resolvedRoot.StartsWith($resolvedTemp, [System.StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolvedRoot).StartsWith('nisars-frame-loadtest-')) {
            Remove-Item -LiteralPath $resolvedRoot -Recurse -Force
        }
    }
}
