param([string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path)
$ErrorActionPreference = 'Stop'
function Read-ProjectEnv([string]$Name, [string]$Default = '') {
    $prefix = "$Name="
    foreach ($line in Get-Content -LiteralPath (Join-Path $ProjectRoot '.env')) {
        if ($line.StartsWith($prefix)) { return $line.Substring($prefix.Length).Trim().Trim('"').Trim("'") }
    }
    return $Default
}
$dbName = Read-ProjectEnv 'DB_NAME'
$dbUser = Read-ProjectEnv 'DB_USER'
$dbHost = Read-ProjectEnv 'DB_HOST' '127.0.0.1'
$dbPort = Read-ProjectEnv 'DB_PORT' '5432'
$dbPassword = Read-ProjectEnv 'DB_PASSWORD'
if (!$dbName -or !$dbUser -or !$dbPassword) { throw 'Database settings are incomplete; no backup was started.' }
$backupDirectory = Read-ProjectEnv 'BACKUP_DIRECTORY' 'backups'
if (![IO.Path]::IsPathRooted($backupDirectory)) { $backupDirectory = Join-Path $ProjectRoot $backupDirectory }
$backupDirectory = Join-Path $backupDirectory 'automated'
New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null
# Keep inherited project-folder permissions. Some Windows profiles cannot
# rewrite DACL inheritance without SeSecurityPrivilege.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$dumpFile = Join-Path $backupDirectory "db-$dbName-$stamp.dump"
$mediaFile = Join-Path $backupDirectory "media-$stamp.zip"
$pgpassFile = Join-Path $env:TEMP ("nisars-pgpass-" + [guid]::NewGuid().ToString('N'))
try {
    $escapedPassword = $dbPassword.Replace('\', '\\').Replace(':', '\:')
    $pgpassLine = @($dbHost,$dbPort,$dbName,$dbUser,$escapedPassword) -join ':'
    Set-Content -LiteralPath $pgpassFile -Value $pgpassLine -Encoding Ascii
    # The temporary file inherits the current user's profile ACL. Its contents
    # are never printed or placed in a command-line argument.
    $env:PGPASSFILE = $pgpassFile
    $pgDump = Read-ProjectEnv 'PG_DUMP' 'C:\Program Files\PostgreSQL\17\bin\pg_dump.exe'
    if (!(Test-Path -LiteralPath $pgDump)) { $pgDump = (Get-Command pg_dump.exe -ErrorAction Stop).Source }
    & $pgDump --host=$dbHost --port=$dbPort --username=$dbUser --dbname=$dbName --format=custom --no-password -f $dumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed (exit $LASTEXITCODE); check PostgreSQL availability." }
    $mediaDirectory = Join-Path $ProjectRoot 'media'
    if (Test-Path -LiteralPath $mediaDirectory) { Compress-Archive -Path (Join-Path $mediaDirectory '*') -DestinationPath $mediaFile -CompressionLevel Optimal }
    $retentionDays = [Math]::Max(1, [int](Read-ProjectEnv 'BACKUP_RETENTION_DAYS' '30'))
    Get-ChildItem -LiteralPath $backupDirectory -File | Where-Object {
        ($_.Name -like 'db-*.dump' -or $_.Name -like 'media-*.zip') -and $_.LastWriteTime -lt (Get-Date).AddDays(-$retentionDays)
    } | Remove-Item -Force
    Get-Item -LiteralPath $dumpFile,$mediaFile -ErrorAction SilentlyContinue | Select-Object FullName,Length,LastWriteTime
}
finally {
    Remove-Item Env:PGPASSFILE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $pgpassFile -Force -ErrorAction SilentlyContinue
    $dbPassword = $null
    $escapedPassword = $null
}
