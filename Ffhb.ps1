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

# Feuille de match (PDF) : 'ok', 'absent' (erreur 404 = pas encore publiée : inutile de réessayer tout de suite,
# le passage suivant revérifiera) ou 'erreur' (serveur occupé ou autre : l'appelant réessaie plus tard dans le passage)
function Save-FdmPdf([string]$code, [string]$pdf){
  $url="https://fdm.fdme.ffhandball.fr/$($code[0])/$($code[1])/$($code[2])/$($code[3])/$code.pdf"
  $st = & curl.exe -s -L --retry 3 -A 'Mozilla/5.0 (HBC Lezay app)' -o $pdf -w '%{http_code}' $url
  if((Test-Path $pdf) -and (Get-Item $pdf).Length -ge 4 -and [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($pdf)[0..3]) -eq '%PDF'){ return 'ok' }
  Remove-Item $pdf -ErrorAction SilentlyContinue
  if("$st" -eq '404'){ return 'absent' }
  'erreur'
}

function Get-FfhbKey {
  if($script:FfhbKey){ return $script:FfhbKey }
  $c=$script:FfhbComp
  $h = Invoke-Http "$($script:FfhbBase)/competitions/saison-2026-2027-$($c.saison)/$($c.type)/$($c.comp)/poule-$($c.poule)/"
  $m=[regex]::Match($h,'data-cfk="([^"]+)"')
  if(-not $m.Success){ throw "Clé data-cfk introuvable" }
  $script:FfhbKey=$m.Groups[1].Value; $script:FfhbKey
}

# Téléchargements en parallèle (plus rapide qu'un par un avec des pauses) : 6 à la fois au plus, pour rester correct
# avec le serveur. $jobs = liste de @{ url=...; out=... }. Un fichier manquant ou vide après coup = échec :
# l'appelant reprend alors la méthode d'avant (un par un), pour ne rien perdre.
function Invoke-HttpMany([object[]]$jobs, [int]$max=6){
  $jobs=@($jobs | Where-Object { $_ })
  for($i=0; $i -lt $jobs.Count; $i+=40){   # paquets de 40 : la ligne de commande Windows est limitée
    $args_=@('-s','-L','--retry','3','-A','Mozilla/5.0 (HBC Lezay app)','--parallel','--parallel-max',"$max")
    foreach($j in $jobs[$i..([Math]::Min($i+39,$jobs.Count-1))]){ $args_ += @('-o',$j.out,$j.url) }
    & curl.exe @args_ | Out-Null
  }
}

# Déchiffrement rapide (code compilé une fois ; repli sur la boucle PowerShell si la compilation échoue)
$script:FfhbXor = $null
function Invoke-FfhbXor([byte[]]$b, [byte[]]$k){
  if($script:FfhbXor -eq $null){
    try {
      Add-Type -TypeDefinition 'public static class HbcXor { public static void Run(byte[] b, byte[] k){ for(int i=0;i<b.Length;i++){ b[i]=(byte)(b[i]^k[i%k.Length]); } } }' -ErrorAction Stop
      $script:FfhbXor = $true
    } catch { $script:FfhbXor = $false }
  }
  if($script:FfhbXor){ [HbcXor]::Run($b,$k) } else { for($i=0;$i -lt $b.Length;$i++){ $b[$i]=$b[$i] -bxor $k[$i % $k.Length] } }
}

function Get-FfhbBlockUrl([string]$block, [hashtable]$extra=@{}, [hashtable]$comp=$script:FfhbComp){
  $c=$comp
  $q="block=$block&ext_saison_id=$($c.saison)&url_competition_type=$($c.type)&url_structure=&url_competition=$($c.comp)&ext_poule_id=$($c.poule)"
  foreach($k in $extra.Keys){ $q+="&$k=$($extra[$k])" }
  "$($script:FfhbBase)/wp-json/competitions/v1/computeBlockAttributes?$q"
}

# Texte brut renvoyé par l'API -> objet (déchiffré si besoin). Lève une erreur si la réponse est vide ou illisible.
function ConvertFrom-FfhbRaw([string]$s){
  if([string]::IsNullOrWhiteSpace($s)){ throw 'reponse vide' }
  $s=($s | ConvertFrom-Json)
  if($s -isnot [string]){ return $s }
  $k=[Text.Encoding]::UTF8.GetBytes((Get-FfhbKey)); $b=[Convert]::FromBase64String($s)
  Invoke-FfhbXor $b $k
  [Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json
}

function Get-FfhbBlock([string]$block, [hashtable]$extra=@{}){
  $tmp=[IO.Path]::GetTempFileName()
  Invoke-Http (Get-FfhbBlockUrl $block $extra) $tmp
  $s=[IO.File]::ReadAllText($tmp); Remove-Item $tmp
  ConvertFrom-FfhbRaw $s
}

# Plusieurs blocs d'un coup, téléchargés en parallèle. $reqs = liste de @{ block; extra; comp }.
# Renvoie les objets dans le même ordre. Un bloc raté est retéléchargé seul (méthode d'avant), avec une pause.
function Get-FfhbBlocks([object[]]$reqs){
  $reqs=@($reqs); if(-not $reqs.Count){ return ,@() }
  [void](Get-FfhbKey)   # clé lue avant, pour ne pas la demander en parallèle
  $dir=Join-Path ([IO.Path]::GetTempPath()) ("hbc-"+[guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Force $dir | Out-Null
  $jobs=for($i=0;$i -lt $reqs.Count;$i++){ $r=$reqs[$i]; $c= if($r.comp){ $r.comp } else { $script:FfhbComp }
    @{ url=(Get-FfhbBlockUrl $r.block $(if($r.extra){ $r.extra } else { @{} }) $c); out=(Join-Path $dir "$i.json") } }
  Invoke-HttpMany $jobs
  $res=New-Object object[] $reqs.Count
  for($i=0;$i -lt $reqs.Count;$i++){
    $f=$jobs[$i].out
    try { $res[$i]=ConvertFrom-FfhbRaw $(if(Test-Path $f){ [IO.File]::ReadAllText($f) } else { '' }) }
    catch {
      $saved=$script:FfhbComp; if($reqs[$i].comp){ $script:FfhbComp=$reqs[$i].comp }
      # Encore raté : $null, l'appelant décide (erreur pour le calendrier, journée ignorée pour les arbitres, comme avant)
      try { Start-Sleep -Milliseconds 300; $res[$i]=Get-FfhbBlock $reqs[$i].block $(if($reqs[$i].extra){ $reqs[$i].extra } else { @{} }) }
      catch { Write-Warning "  bloc $($reqs[$i].block) $(($reqs[$i].extra.Values) -join ' ') : $_"; $res[$i]=$null }
      finally { $script:FfhbComp=$saved }
    }
  }
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
  ,$res
}
