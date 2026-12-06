param(
    [Parameter(Mandatory=$true)][string]$DumpFile,
    [Parameter(Mandatory=$true)][ValidatePattern('^tahirs_frame_restore_[A-Za-z0-9_]+$')][string]$TargetDatabase,
    [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
)
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $DumpFile)) { throw 'The dump file does not exist.' }
if ($TargetDatabase -eq 'tahirs_frame_db') { throw 'Refusing to restore over the working application database.' }
function Read-ProjectEnv([string]$Name, [string]$Default = '') {
    $prefix = "$Name="
    foreach ($line in Get-Content -LiteralPath (Join-Path $ProjectRoot '.env')) {
        if ($line.StartsWith($prefix)) { return $line.Substring($prefix.Length).Trim().Trim('"').Trim("'") }
    }
    return $Default
}
$dbUser = Read-ProjectEnv 'DB_USER'
$dbHost = Read-ProjectEnv 'DB_HOST' '127.0.0.1'
$dbPort = Read-ProjectEnv 'DB_PORT' '5432'
$dbPassword = Read-ProjectEnv 'DB_PASSWORD'
$pgpassFile = Join-Path $env:TEMP ("nisars-restore-pgpass-" + [guid]::NewGuid().ToString('N'))
$createdb = 'C:\Program Files\PostgreSQL\17\bin\createdb.exe'
$pgRestore = 'C:\Program Files\PostgreSQL\17\bin\pg_restore.exe'
try {
    $escaped = $dbPassword.Replace('\', '\\').Replace(':', '\:')
    Set-Content -LiteralPath $pgpassFile -Value (@($dbHost,$dbPort,'*',$dbUser,$escaped) -join ':') -Encoding Ascii
    $acl = Get-Acl -LiteralPath $pgpassFile
    $acl.SetAccessRuleProtection($true, $false)
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule([System.Security.Principal.WindowsIdentity]::GetCurrent().Name, 'FullControl', 'Allow')
    $acl.SetAccessRule($rule)
    Set-Acl -LiteralPath $pgpassFile -AclObject $acl
    $env:PGPASSFILE = $pgpassFile
    if (!(Test-Path -LiteralPath $createdb)) { $createdb = (Get-Command createdb.exe -ErrorAction Stop).Source }
    if (!(Test-Path -LiteralPath $pgRestore)) { $pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source }
    & $createdb --host=$dbHost --port=$dbPort --username=$dbUser --owner=$dbUser $TargetDatabase
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the new disposable restore database; no existing database was changed.' }
    & $pgRestore --host=$dbHost --port=$dbPort --username=$dbUser --dbname=$TargetDatabase --no-password --no-owner --role=$dbUser $DumpFile
    if ($LASTEXITCODE -ne 0) { throw "Restore failed in $TargetDatabase. The disposable database was left intact for inspection." }
    Write-Output "Restored into isolated disposable database $TargetDatabase. Verify it, then remove that database manually when finished."
}
finally {
    Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $pgpassFile -Force -ErrorAction SilentlyContinue
    $dbPassword = $null
    $escaped = $null
}
