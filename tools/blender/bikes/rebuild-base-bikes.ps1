# Reconstruit les quatre vélos de base du style Réel depuis les modèles Zwift d'origine.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/blender/bikes/rebuild-base-bikes.ps1 [-Only base-mtb]
#
# Recette par vélo :
#   1. bike_team.py   : cadre coloriable (matériau PAINT), pneus noirs, selle / fourche / cintre / potence /
#                       suspension / jantes / pédalier avec leur matière d'origine, inscription d'équipe
#                       seulement sur le vélo de route ;
#   2. add_computer.py: compteur du vélo réel posé sur le poste de pilotage (--no-mount, sans support).
#
# Aucun vélo pro ne doit passer ici : bike_team.py débaderise et aplatit la livrée. Les sources doivent être
# les fichiers Zwift intacts de out/v3/bike/ (jamais un vélo déjà livré dans apps/client/public).
param(
  [string[]]$Only = @('base', 'base-tt', 'base-gravel', 'base-mtb')
)
$ErrorActionPreference = 'Continue'
$bl = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
Set-Location (Join-Path $PSScriptRoot '..\..\..')
New-Item -ItemType Directory -Force -Path out/bikes/base | Out-Null

function Src($family) { (Get-ChildItem out/v3/bike -Filter "$family-0-*.glb" | Select-Object -First 1).FullName }

# mark : inscription d'équipe sur le tube oblique. Le VTT est le Scott Spark MTB 2022 : c'est le modèle du
# catalogue Zwift qui porte un vrai cintre plat (le Canyon Lux n'en a pas, seulement deux fils de 45 cm).
$jobs = @(
  @{ id = 'base';        family = 'canyonaeroad2024';          mark = $true  },
  @{ id = 'base-tt';     family = 'canyonspeedmaxcfr2026';     mark = $false },
  @{ id = 'base-gravel'; family = 'canyoninflite2019';         mark = $false },
  @{ id = 'base-mtb';    family = 'scottsparkmtb2022';         mark = $false }
)

foreach ($j in $jobs) {
  if ($Only -notcontains $j.id) { continue }
  $src = Src $j.family
  if (-not $src) { Write-Output "$($j.id) :: SOURCE INTROUVABLE"; continue }

  $step1 = "out/bikes/base/$($j.id)-1.glb"
  $args1 = @('-b', '--factory-startup', '--python', 'tools/blender/bikes/bike_team.py', '--',
             '--bike', $src, '--out', $step1)
  if (-not $j.mark) { $args1 += '--no-mark' }
  & $bl @args1 2>&1 |
    Select-String -Pattern 'cadre :|selle :|suspension :|exporté|Traceback' | ForEach-Object { "$($j.id) :: $($_.Line.Trim())" }

  $step2 = "out/bikes/base/$($j.id)-2.glb"
  & $bl -b --factory-startup --python tools/blender/bikes/add_computer.py -- --bike $step1 --out $step2 --no-mount 2>&1 |
    Select-String -Pattern 'cintre :|surface sous|compteur posé|sens|exporté|Traceback|introuvable' |
    ForEach-Object { "$($j.id) :: $($_.Line.Trim())" }

  Copy-Item $step2 "apps/client/public/models/avatar/v3/bike/$($j.id).glb" -Force
  Write-Output ("{0} :: livré {1:N2} Mo" -f $j.id, ((Get-Item "apps/client/public/models/avatar/v3/bike/$($j.id).glb").Length / 1MB))
}
