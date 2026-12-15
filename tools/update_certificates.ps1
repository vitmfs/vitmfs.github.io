<#
.SYNOPSIS
  Regenerates assets/certificates.json and assets/certificates.js from the public MediaFire folder.

.DESCRIPTION
  Calls the public (no login) MediaFire API, lists every file in the Certificates folder, parses
  the file names and rewrites:
    assets/certificates.json   - plain data (handy for other tools)
    assets/certificates.js     - the same data as "window.CERTIFICATES = [...]" so certificates.html
                                 also works when opened straight from disk (file://)

  File name format:  certificate_YYYYMMDD_<issuer words>_<hours>h_<title words>.<ext>
    - YYYYMMDD   : 00000000 = unknown date; 00 for month/day = unknown month/day
    - hours      : 50h, 3h ... or xxh when unknown. A number right before the hours token is the
                   integer part of a decimal: udemy_6_5h = 6.5 hours.
  Each entry also stores id (MediaFire quickkey) and hash4 (first 4 characters of the file hash); together they
  give the image URL  https://www.mediafire.com/convkey/<hash4>/<id><size>g.jpg  built in js/certificates-page.js.
  Hours that are unknown are stored as null; the page counts them using UNKNOWN_HOURS_DEFAULT
  (see js/certificates-page.js).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\update_certificates.ps1
#>
[CmdletBinding()]
param(
  [string]$FolderKey = 'rt1swyb47mnla',
  [string]$OutDir = ''
)
$ErrorActionPreference = 'Stop'
$here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $OutDir) { $OutDir = Join-Path (Split-Path $here -Parent) 'assets' }
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
$inv = [Globalization.CultureInfo]::InvariantCulture

# ---------- 1. download the listing (handles more than one chunk) ----------
$files = @()
$chunk = 1
do {
  $url = "https://www.mediafire.com/api/1.5/folder/get_content.php?folder_key=$FolderKey&content_type=files&chunk_size=1000&chunk=$chunk&response_format=json"
  $resp = Invoke-RestMethod -Uri $url
  if ($resp -is [string]) { $resp = $resp | ConvertFrom-Json }
  if ($resp.response.result -ne 'Success') { throw "MediaFire API error: $($resp.response.message)" }
  $content = $resp.response.folder_content
  $files += @($content.files)
  $more = ($content.more_chunks -eq 'yes')
  $chunk++
} while ($more)
if ($files.Count -eq 0) { throw 'MediaFire returned no files; nothing was changed.' }

# ---------- 2. name helpers ----------
$Special = @{
  sql='SQL'; php='PHP'; css='CSS'; css3='CSS3'; html='HTML'; html5='HTML5'; api='API'; mvc='MVC'; js='JS'
  ui='UI'; ide='IDE'; cv='CV'; ip='IP'; xp='XP'; ci='CI'; cd='CD'; ia='IA'; ai='AI'; es6='ES6'; ux='UX'
  aspnet='ASP.NET'; net='.NET'; cs='C#'; cpp='C++'
  javascript='JavaScript'; typescript='TypeScript'; jquery='jQuery'; postgresql='PostgreSQL'; mysql='MySQL'
  teamcity='TeamCity'; springboot='SpringBoot'; github='GitHub'; devops='DevOps'; nodejs='Node.js'
}
$Small = @('a','an','and','at','by','de','do','e','em','en','for','from','in','is','la','of','on','or','the','to','tu','y','with')
$Issuers = @{
  'sololearn'='SoloLearn'; 'futurelearn'='FutureLearn'; 'datacamp'='DataCamp'; 'freecodecamp'='freeCodeCamp'
  'testdome'='TestDome'; 'wallstreetmojo'='WallStreetMojo'; 'proprofs'='ProProfs'; 'educba'='EDUCBA'
  'icsi'='ICSI'; 'suny'='SUNY'; 'mhr'='MHR'; 'nau'='NAU'; 'aesbuc'='AESBUC'; 'techgig'='TechGig'
  'certiprof'='CertiProf'; 'eusoudigital'='Eu Sou Digital'
  'ciencias e letras'=("Ci" + [char]0x00EA + "ncias e Letras")
}
function ConvertTo-Words([string[]]$Tokens) {
  $out = @()
  for ($i = 0; $i -lt $Tokens.Count; $i++) {
    $w = $Tokens[$i]
    if ($Special.ContainsKey($w)) { $out += $Special[$w] }
    elseif ($w -match '^[a-z]{2,5}\d{3}[a-z]?$') { $out += $w.ToUpper() }          # course codes: cs205, prdv430
    elseif ($i -gt 0 -and $Small -contains $w) { $out += $w }
    elseif ($w.Length -gt 0) { $out += ($w.Substring(0,1).ToUpper() + $w.Substring(1)) }
  }
  return ($out -join ' ')
}

# ---------- 3. parse every file ----------
$items = foreach ($f in ($files | Sort-Object { $_.filename })) {
  $name = [string]$f.filename
  $base = [IO.Path]::GetFileNameWithoutExtension($name)
  $t = $base.Split('_')
  if ($t[0] -eq 'certificate') { $t = $t[1..($t.Count - 1)] }

  # date
  $date = $null
  if ($t.Count -gt 0 -and $t[0] -match '^(\d{4})(\d{2})(\d{2})$') {
    $y = $Matches[1]; $m = $Matches[2]; $d = $Matches[3]
    if ($y -ne '0000') {
      $date = $y
      if ($m -ne '00') { $date = "$y-$m"; if ($d -ne '00') { $date = "$y-$m-$d" } }
    }
    $t = $t[1..($t.Count - 1)]
  }

  # hours token: first "NNh" or "xxh"
  $hi = -1
  for ($i = 0; $i -lt $t.Count; $i++) { if ($t[$i] -match '^(\d+|xx)h$') { $hi = $i; break } }
  $hoursRaw = $null; $hours = $null
  if ($hi -ge 0) {
    $issuerTokens = if ($hi -gt 0) { $t[0..($hi - 1)] } else { @() }
    $titleTokens = if ($hi -lt $t.Count - 1) { $t[($hi + 1)..($t.Count - 1)] } else { @() }
    $hoursRaw = $t[$hi]
    if ($hoursRaw -ne 'xxh') {
      $num = $hoursRaw.Substring(0, $hoursRaw.Length - 1)
      # "udemy_6_5h": a number directly before the hours token (after an issuer word) is the integer part
      if ($hi -ge 2 -and $t[$hi - 1] -match '^\d+$') {
        $num = $t[$hi - 1] + '.' + $num
        $hoursRaw = $num + 'h'
        $issuerTokens = $t[0..($hi - 2)]
      }
      $hours = [double]::Parse($num, $inv)
    }
  } else {
    $issuerTokens = @(); $titleTokens = $t
  }

  $issuerKey = ($issuerTokens -join ' ')
  $issuer = if ($Issuers.ContainsKey($issuerKey)) { $Issuers[$issuerKey] } else { ConvertTo-Words $issuerTokens }

  [ordered]@{
    id       = [string]$f.quickkey
    hash4    = $(if ($f.hash) { ([string]$f.hash).Substring(0, [Math]::Min(4, ([string]$f.hash).Length)) } else { $null })
    date     = $date
    issuer   = $issuer
    hoursRaw = $hoursRaw
    hours    = $hours
    title    = (ConvertTo-Words $titleTokens)
    filename = $name
    url      = [string]$f.links.normal_download
  }
}

# ---------- 4. write the data files ----------
$items = @($items)
$json = ConvertTo-Json -InputObject $items -Depth 4
$utf8 = New-Object Text.UTF8Encoding($false)
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
[IO.File]::WriteAllText((Join-Path $OutDir 'certificates.json'), $json + "`n", $utf8)
$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
$js = "// Generated by tools/update_certificates.ps1 on $stamp - do not edit by hand.`nwindow.CERTIFICATES = $json;`n"
[IO.File]::WriteAllText((Join-Path $OutDir 'certificates.js'), $js, $utf8)

$known = 0.0; $unknown = 0
foreach ($it in $items) { if ($null -ne $it.hours) { $known += $it.hours } else { $unknown++ } }
Write-Host ("Wrote {0} certificates ({1} with known hours = {2} h, {3} with unknown hours) to {4}" -f $items.Count, ($items.Count - $unknown), $known, $unknown, $OutDir)
