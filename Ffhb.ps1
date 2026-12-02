# Accès à l'API (chiffrée) du site FFHandball
$script:FfhbBase = 'https://www.ffhandball.fr'
$script:FfhbComp = @{ saison='22'; type='regional'; comp='excellence-regionale-masculine-32443'; poule='190625' }
$script:FfhbKey = $null

function Invoke-Http([string]$url, [string]$out){
  $args_ = @('-s','-L','--retry','3','-A','Mozilla/5.0 (HBC Lezay app)')
  if($out){ $args_ += @('-o',$out) }
  $args_ += $url
  $r = & curl.exe @args_
  if($out){ return $null }
  ($r -join "`n")
}

function Get-FfhbKey {
  if($script:FfhbKey){ return $script:FfhbKey }
  $c=$script:FfhbComp
  $h = Invoke-Http "$($script:FfhbBase)/competitions/saison-2026-2027-$($c.saison)/$($c.type)/$($c.comp)/poule-$($c.poule)/"
  $m=[regex]::Match($h,'data-cfk="([^"]+)"')
  if(-not $m.Success){ throw "Clé data-cfk introuvable" }
  $script:FfhbKey=$m.Groups[1].Value; $script:FfhbKey
}

function Get-FfhbBlock([string]$block, [hashtable]$extra=@{}){
  $c=$script:FfhbComp
  $q="block=$block&ext_saison_id=$($c.saison)&url_competition_type=$($c.type)&url_structure=&url_competition=$($c.comp)&ext_poule_id=$($c.poule)"
  foreach($k in $extra.Keys){ $q+="&$k=$($extra[$k])" }
  $tmp=[IO.Path]::GetTempFileName()
  Invoke-Http "$($script:FfhbBase)/wp-json/competitions/v1/computeBlockAttributes?$q" $tmp
  $s=[IO.File]::ReadAllText($tmp); Remove-Item $tmp
  $s=($s | ConvertFrom-Json)
  if($s -isnot [string]){ return $s }
  $k=[Text.Encoding]::UTF8.GetBytes((Get-FfhbKey)); $b=[Convert]::FromBase64String($s)
  for($i=0;$i -lt $b.Length;$i++){ $b[$i]=$b[$i] -bxor $k[$i % $k.Length] }
  [Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json
}
