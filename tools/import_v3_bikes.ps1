# Importe dans le style Réel tous les vélos du catalogue V3 Zwift, sauf les vélos de la marque Zwift.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/import_v3_bikes.ps1 [-Only <famille>]
#
# Deux étapes, dans cet ordre :
#   1. tools/import_v3_bikes.py choisit une variante complète par famille, réduit les textures (512 px, WebP)
#      et écrit catalogue.json (noms, marques, types, poids et traînée de l'étude Zwift) ;
#   2. tools/blender/avatars/compress.mjs quantifie la géométrie et la compresse (meshopt), ce qui ramène un
#      vélo de ~6 Mo à ~1,2 Mo au lieu de 2,7 Mo.
param([string]$Only = '')
$ErrorActionPreference = 'Continue'
Set-Location (Join-Path $PSScriptRoot '..')
$raw = 'out/bikes/raw'
$shipped = 'apps/client/public/models/avatar/v3/bike'
New-Item -ItemType Directory -Force -Path $raw, $shipped | Out-Null

$pythonArgs = @('tools/import_v3_bikes.py', '--out', $raw)
if ($Only) { $pythonArgs += @('--only', $Only) }
& python @pythonArgs 2>&1 | ForEach-Object { $_ } | Select-Object -Last 6 | ForEach-Object { $_.ToString() }

$report = Get-Content 'out/v3/bikes-import.json' -Raw | ConvertFrom-Json
Write-Output ("rapport : {0} famille(s) | {1}" -f $report.Count, (($report | Group-Object state | ForEach-Object { $_.Name + '=' + $_.Count }) -join ', '))
$done = 0
$bytes = 0
foreach ($entry in $report) {
  if ($entry.state -ne 'imported') { continue }
  $source = Join-Path $raw ($entry.family + '.glb')
  $target = Join-Path $shipped ($entry.family + '.glb')
  if (-not (Test-Path $source)) { Write-Output "$($entry.family) :: source absente"; continue }
  node tools/blender/avatars/compress.mjs $source $target 2>$null | Out-Null
  if (Test-Path $target) {
    $done++
    $bytes += (Get-Item $target).Length
  } else {
    Write-Output "$($entry.family) :: compression échouée"
  }
}
Write-Output ("--- {0} velo(s) optimise(s) et livres | {1:N0} Mo au total" -f $done, ($bytes / 1MB))
