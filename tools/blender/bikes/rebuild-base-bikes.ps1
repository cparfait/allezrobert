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

# mark : inscription d'équipe sur le tube oblique. opts : options de bike_team.py propres à la famille.
#  - route et gravel : --no-pieces, la fourche et le cintre suivent le coloris du cadre (vélo d'équipe) ;
#  - chrono : --no-pieces + --cockpit-carbon 0,79, la base bar, les prolongateurs et les repose-bras passent en
#    carbone noir (ils sont dans le même matériau que le cadre, ils sortaient donc entièrement blancs) ;
#  - VTT : ni l'un ni l'autre, mais --inner-parts (amortisseur et biellettes), et le modèle est le Scott Spark
#    MTB 2022, le seul du catalogue Zwift avec un vrai cintre plat (le Canyon Lux n'a que deux fils de 45 cm).
$jobs = @(
  @{ id = 'base';        family = 'canyonaeroad2024';      mark = $true;  opts = @('--no-pieces'); cockpit = '' },
  @{ id = 'base-tt';     family = 'canyonspeedmaxcfr2026'; mark = $false; opts = @('--no-pieces', '--cockpit-carbon', '0.79'); cockpit = '' },
  @{ id = 'base-gravel'; family = 'canyoninflite2019';     mark = $false; opts = @('--no-pieces'); cockpit = '' },
  @{ id = 'base-mtb';    family = 'scottsparkmtb2022';     mark = $false; opts = @('--inner-parts'); cockpit = '0.35' }
)

foreach ($j in $jobs) {
  if ($Only -notcontains $j.id) { continue }
  $src = Src $j.family
  if (-not $src) { Write-Output "$($j.id) :: SOURCE INTROUVABLE"; continue }

  $step1 = "out/bikes/base/$($j.id)-1.glb"
  $args1 = @('-b', '--factory-startup', '--python', 'tools/blender/bikes/bike_team.py', '--',
             '--bike', $src, '--out', $step1) + $j.opts
  if (-not $j.mark) { $args1 += '--no-mark' }
  & $bl @args1 2>&1 |
    Select-String -Pattern 'cadre :|pièces :|selle :|suspension :|poste de pilotage|exporté|Traceback' |
    ForEach-Object { "$($j.id) :: $($_.Line.Trim())" }

  $step2 = "out/bikes/base/$($j.id)-2.glb"
  & $bl -b --factory-startup --python tools/blender/bikes/add_computer.py -- --bike $step1 --out $step2 --no-mount 2>&1 |
    Select-String -Pattern 'cintre :|surface sous|compteur posé|sens|exporté|Traceback|introuvable' |
    ForEach-Object { "$($j.id) :: $($_.Line.Trim())" }

  # VTT : le cintre plat de 84 cm du Scott laissait les mains du coureur 8 cm à l'intérieur des poignées (la
  # posture VTT pose les mains à ±0,35 m, voir tools/blender/measure_hands.mjs). On ramène le cintre à cette
  # largeur — 70 cm, une largeur de VTT réaliste.
  $current = $step2
  if ($j.cockpit) {
    $step3 = "out/bikes/base/$($j.id)-3.glb"
    & $bl -b --factory-startup --python tools/blender/bikes/fit_cockpit.py -- --bike $current --out $step3 --half-width $j.cockpit 2>&1 |
      Select-String -Pattern 'cintre|exporté|Traceback' | ForEach-Object { "$($j.id) :: $($_.Line.Trim())" }
    $current = $step3
  }

  Copy-Item $current "apps/client/public/models/avatar/v3/bike/$($j.id).glb" -Force
  Write-Output ("{0} :: livré {1:N2} Mo" -f $j.id, ((Get-Item "apps/client/public/models/avatar/v3/bike/$($j.id).glb").Length / 1MB))
}
