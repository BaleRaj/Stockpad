# scripts/backup.ps1 — StockPad database backup
#
# Makes a compressed copy of the whole database (every bill, item, payment and expense)
# into the backups folder, optionally copies it to a second place (USB drive, Google Drive
# folder), and deletes backups older than -KeepDays.
#
# Run by hand:
#   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -CopyTo "E:\StockPadBackups"
#
# Schedule it every night at 9 pm (run once in a Command Prompt, with your own path):
#   schtasks /Create /SC DAILY /ST 21:00 /TN "StockPad backup" /TR "powershell -NoProfile -ExecutionPolicy Bypass -File \"C:\StockPad\scripts\backup.ps1\" -CopyTo \"E:\StockPadBackups\""
#
# Restore (this REPLACES the current data with the backup):
#   pg_restore --clean --if-exists --no-owner --dbname "postgresql://USER:PASSWORD@localhost:5432/stockpad" "backups\stockpad-2026-12-13_2100.dump"

param(
  [string]$BackupDir   = "",   # default: <project>\backups
  [string]$CopyTo      = "",   # second copy, e.g. a USB drive or a synced Google Drive / OneDrive folder
  [int]   $KeepDays    = 30,
  [string]$DatabaseUrl = ""    # default: DATABASE_URL from the project's .env file
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
if (-not $BackupDir) { $BackupDir = Join-Path $root "backups" }

function Write-Log([string]$msg) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Output $line
  Add-Content -Path (Join-Path $BackupDir "backup.log") -Value $line -Encoding utf8
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

try {
  # 1. Database connection string from .env (the last definition wins, as in the app)
  if (-not $DatabaseUrl) {
    $envFile = Join-Path $root ".env"
    if (-not (Test-Path $envFile)) { throw ".env not found at $envFile" }
    foreach ($line in Get-Content $envFile) {
      if ($line -match '^\s*DATABASE_URL\s*=\s*"?([^"]+)"?\s*$') { $DatabaseUrl = $Matches[1] }
    }
    if (-not $DatabaseUrl) { throw "DATABASE_URL is not set in .env" }
  }
  # Prisma's ?schema=public option is not understood by pg_dump
  $DatabaseUrl = $DatabaseUrl -replace '([?&])schema=[^&]*&?', '$1' -replace '[?&]$', ''

  # 2. Find pg_dump (on PATH, or the newest PostgreSQL install)
  $pgDump = (Get-Command pg_dump -ErrorAction SilentlyContinue).Source
  if (-not $pgDump) {
    $pgDump = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\pg_dump.exe" -ErrorAction SilentlyContinue |
      Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending |
      Select-Object -First 1 -ExpandProperty FullName
  }
  if (-not $pgDump) { throw "pg_dump.exe not found. Install PostgreSQL command line tools or add its bin folder to PATH." }

  # 3. Dump
  $stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
  $file = Join-Path $BackupDir "stockpad-$stamp.dump"
  & $pgDump --dbname=$DatabaseUrl --format=custom --no-owner --file=$file
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
  $sizeKb = [math]::Round((Get-Item $file).Length / 1KB)
  if ($sizeKb -lt 1) { throw "Backup file is empty: $file" }
  Write-Log "Backup saved: $file ($sizeKb KB)"

  # 4. Second copy
  if ($CopyTo) {
    New-Item -ItemType Directory -Force -Path $CopyTo | Out-Null
    Copy-Item $file -Destination $CopyTo -Force
    Write-Log "Copied to $CopyTo"
  }

  # 5. Remove old backups
  $cutoff = (Get-Date).AddDays(-$KeepDays)
  foreach ($dir in @($BackupDir, $CopyTo) | Where-Object { $_ }) {
    Get-ChildItem -Path $dir -Filter "stockpad-*.dump" -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -lt $cutoff } |
      ForEach-Object { Remove-Item $_.FullName -Force; Write-Log "Deleted old backup $($_.Name)" }
  }
  exit 0
}
catch {
  Write-Log "BACKUP FAILED: $($_.Exception.Message)"
  exit 1
}
