# Mise à jour des données de l'appli HBC Lezay
# Usage : powershell -ExecutionPolicy Bypass -File Update.ps1 [-Equipe 1|2|3|4]
#   Équipe 1 : Excellence Régionale Masculine - Poule C  -> site\data.json
#   Équipe 2 : Pré-Région Masculine Deux-Sèvres          -> site\data-2.json
#   Équipe 3 : -15 Garçons RT Lezay / Brioux (79)        -> site\data-3.json
#   Équipe 4 : -13 Garçons RT Lezay / Brioux (79)        -> site\data-4.json
# poule='auto' : le script prend la poule la plus récente où joue Lezay (les jeunes changent de poule à chaque phase)
#   -Rapide : passages du week-end ; saute l'équipe si rien n'est attendu, et réutilise arbitres et vidéos du dernier passage
param([string]$Equipe = '1', [switch]$Rapide)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
. "$Root\Ffhb.ps1"
. "$Root\PdfText.ps1"

# Réglages par équipe. refComps : compétitions où l'on cherche les matchs des arbitres (saison, type, compétition)
$refRegion = @(
  @('22','regional','nationale-3f-territoriale-32431'),@('22','regional','prenationale-masculine-32442'),@('22','regional','prenationale-feminine-32432'),
  @('22','regional','excellence-regionale-masculine-32443'),@('22','regional','excellence-regionale-feminine-32433'),@('22','regional','honneur-regionale-masculine-32478'),
  @('22','regional','region-u-17-masculins-33172'),@('22','regional','region-u-17-feminines-33173'),@('22','regional','18-elite-feminin-32475'),@('22','regional','17-elite-masculin-32474')
)
$ref79 = @(
  @('22','departemental','pre-region-masculine-32344'),@('22','departemental','pre-region-feminine-32345'),@('22','departemental','excellence-masculine-32375'),
  @('22','departemental','u18-masculins-32376'),@('22','departemental','u18-feminines-32377')
)
$refJeunes = $ref79 + @(@('22','departemental','u15-masculins-32378'),@('22','departemental','u15-feminines-32380'),@('22','departemental','u13-masculins-32381'))
$EQUIPES = @{
  '1' = @{ type='regional'; comp='excellence-regionale-masculine-32443'; poule='190625'; out='data.json'
           label='Excellence Régionale Masculine — Poule C'; court='Excellence Régionale · Poule C'; playlist='PLUig_EmWIVCM'
           refComps=$refRegion; refLabel='Excellence'; refCompLabel="toute l'Excellence Régionale Masculine"
           refScope='compétitions régionales de la Ligue Nouvelle-Aquitaine (seniors et jeunes)' }
  '2' = @{ type='departemental'; comp='pre-region-masculine-32344'; poule='192670'; out='data-2.json'
           label='Pré-Région Masculine — Deux-Sèvres'; court='Pré-Région · Deux-Sèvres'; playlist=''
           refComps=($ref79 + $refRegion); refLabel='Pré-Région'; refCompLabel='toute la Pré-Région Masculine des Deux-Sèvres'
           refScope='compétitions départementales des Deux-Sèvres et régionales de la Ligue Nouvelle-Aquitaine' }
  '3' = @{ type='departemental'; comp='u15-masculins-32378'; poule='auto'; out='data-3.json'
           label='-15 Garçons — RT Lezay / Brioux (Deux-Sèvres)'; court='-15 Garçons · Deux-Sèvres'; playlist=''
           refComps=$refJeunes; refLabel='-15 Garçons'; refCompLabel='tous les -15 garçons des Deux-Sèvres'
           refScope='compétitions départementales des Deux-Sèvres' }
  '4' = @{ type='departemental'; comp='u13-masculins-32381'; poule='auto'; out='data-4.json'
           label='-13 Garçons — RT Lezay / Brioux (Deux-Sèvres)'; court='-13 Garçons · Deux-Sèvres'; playlist=''
           refComps=$refJeunes; refLabel='-13 Garçons'; refCompLabel='tous les -13 garçons des Deux-Sèvres'
           refScope='compétitions départementales des Deux-Sèvres' }
}
$CFG = $EQUIPES[$Equipe]; if(-not $CFG){ throw "Equipe inconnue : $Equipe (1 a 4)" }
# Format des matchs : nombre de périodes x durée (min), tranches des temps forts (min)
$FORMATS = @{ '1'=@(2,30,10); '2'=@(2,30,10); '3'=@(2,25,5); '4'=@(3,15,5) }
$NPER=$FORMATS[$Equipe][0]; $PERS=$FORMATS[$Equipe][1]*60; $DUREE=$NPER*$PERS
$TRS=$FORMATS[$Equipe][2]*60; $NTR=[int]($DUREE/$TRS); $FIN=$DUREE-600   # 10 dernières minutes
# Mode rapide (passages du week-end) : rien à faire si aucun match de la poule des 48 dernières heures
# n'attend encore son score ou sa feuille de match. Les passages complets de 10h et 20h refont tout.
$oldData=$null; $oldFile=Join-Path $Root "site\$($CFG.out)"
if(Test-Path $oldFile){ try { $oldData=Get-Content $oldFile -Raw -Encoding utf8 | ConvertFrom-Json } catch { $oldData=$null } }
if($Rapide -and $oldData){
  $now=[DateTimeOffset]::Now; $attente=0
  # Matchs de coupe compris : leur score doit aussi remonter le week-end
  foreach($m in @($oldData.matchs) + @($oldData.coupe.matchs | Where-Object { $_ })){
    $d=[DateTimeOffset]::MinValue
    if(-not [DateTimeOffset]::TryParse("$($m.date)",[ref]$d)){ continue }
    if($d -gt $now -or $d -lt $now.AddHours(-48) -or $m.forfait){ continue }
    if($m.sd -eq $null -or -not $m.code -or -not (Test-Path (Join-Path $Root "cache\$($m.code).json"))){ $attente++ }
  }
  if(-not $attente){ Write-Host "OK : mode rapide, aucun match en attente de score ou de feuille -> site\$($CFG.out) inchange"; exit 0 }
  Write-Host "Mode rapide : $attente match(s) en attente de score ou de feuille"
}
$script:FfhbComp = @{ saison='22'; type=$CFG.type; comp=$CFG.comp; poule=$CFG.poule }
if($CFG.poule -eq 'auto'){
  # Poule la plus récente (date de début) dans laquelle figure une équipe de Lezay
  $script:FfhbComp.poule = ''
  $sel = @(Get-FfhbBlock 'competitions---poule-selector') | Where-Object { $_.poules } | Select-Object -First 1
  $cands = foreach($p in $sel.poules){
    $js = @(($p.journees | ConvertFrom-Json) | ForEach-Object { $_ })   # PowerShell 5.1 : déroule le tableau JSON
    [pscustomobject]@{ id="$($p.ext_pouleId)"; libelle=$p.libelle; debut=(@($js | ForEach-Object { "$($_.date_debut)" } | Sort-Object) | Select-Object -First 1) }
  }
  $found = $null
  foreach($c in ($cands | Sort-Object debut -Descending)){
    $script:FfhbComp.poule = $c.id
    $cl = (Get-FfhbBlock 'competitions---mini-classement-or-ads').classements
    if(@($cl | Where-Object { $_.equipe_libelle -like '*LEZAY*' }).Count){ $found = $c; break }
    Start-Sleep -Milliseconds 300
  }
  if(-not $found){ throw "Aucune poule avec une equipe de Lezay dans $($CFG.comp)" }
  $CFG.poule = $found.id; $script:FfhbComp.poule = $found.id
  Write-Host "  poule trouvee : $($found.libelle) ($($found.id)), debut $($found.debut)"
}
$compUrl = "https://www.ffhandball.fr/competitions/saison-2026-2027-22/$($CFG.type)/$($CFG.comp)/poule-$($CFG.poule)"
Write-Host "Equipe $Equipe : $($CFG.label)"
$cache = Join-Path $Root 'cache'; New-Item -ItemType Directory -Force $cache | Out-Null
$ci = [Globalization.CultureInfo]::InvariantCulture

function Get-Sec([string]$t){ $p=$t.Split(':'); [int]$p[0]*60+[int]$p[1] }
function Normalize([string]$n){ ($n -replace '\s+',' ').Trim().ToUpperInvariant() }
# Score : nombre, vide (pas joué) ou lettres en cas de forfait ("FO" = forfait, compté 0 comme dans le règlement)
function To-Score($v){ $s="$v".Trim(); if($s -eq ''){ return $null }; $n=0; if([int]::TryParse($s,[ref]$n)){ return $n }; return 0 }
function Test-Forfait($r){ "$($r.equipe1Score)$($r.equipe2Score)" -match '[A-Za-z]' }

# ---------- 1. Calendrier complet ----------
Write-Host "Calendrier..."
$first = Get-FfhbBlock 'competitions---rencontre-list' @{ numero_journee='1' }
$journees = $first.poule.journees | ConvertFrom-Json
$matches_ = New-Object System.Collections.Generic.List[object]
# Les autres journées sont téléchargées en parallèle (un bloc raté est repris seul, comme avant)
$autres = @($journees | Where-Object { $_.journee_numero -ne 1 })
$blks = Get-FfhbBlocks @($autres | ForEach-Object { @{ block='competitions---rencontre-list'; extra=@{ numero_journee="$($_.journee_numero)" } } })
$parJ = @{}; for($i=0; $i -lt $autres.Count; $i++){
  if($blks[$i] -eq $null){ throw "Journee $($autres[$i].journee_numero) illisible sur le site FFHandball" }   # calendrier incomplet : on ne publie rien
  $parJ["$($autres[$i].journee_numero)"] = $blks[$i] }
foreach($j in $journees){
  $blk = if($j.journee_numero -eq 1){ $first } else { $parJ["$($j.journee_numero)"] }
  foreach($r in $blk.rencontres){ $matches_.Add($r) }
}
Write-Host "  $($matches_.Count) rencontres"

# ---------- 2. Classement ----------
$cl = (Get-FfhbBlock 'competitions---mini-classement-or-ads').classements

# ---------- 2 bis. Score pas encore affiché sur le site FFHandball mais feuille de match déjà publiée ----------
# Score final : en haut à droite de la feuille, ligne d'en-tête « RECEVANT / VISITEUR | 45 | 25 » (juste avant « Date | »).
# Score à la pause (ou après le 1er tiers-temps) : 1re paire de la ligne « Détail score | REC | VIS | … ».
# On remplit le match avec, et le classement est complété plus bas. Le score officiel le remplace dès qu'il est affiché.
function Get-FdmScore([string[]]$lines){
  $fin = $null; $prev = ''
  foreach($l in $lines){
    if($l -match '^##PAGE (\d+)' -and [int]$Matches[1] -gt 1){ break }
    if($l -like 'Date |*' -and $prev -match ' / .+\| (\d{1,3}) \| (\d{1,3})\s*$'){ $fin = @([int]$Matches[1], [int]$Matches[2]); break }
    $prev = $l
  }
  if(-not $fin -or ($fin[0] + $fin[1]) -eq 0){ return $null }   # feuille pas encore remplie
  $s = @{ sd=$fin[0]; se=$fin[1]; sdMT=$null; seMT=$null }
  $l = $lines | Where-Object { $_ -like 'Détail score*' } | Select-Object -First 1
  if($l){
    $n = @([regex]::Matches($l, '\b\d{1,3}\b') | ForEach-Object { [int]$_.Value })
    if($n.Count -ge 2 -and $n[0] -le $s.sd -and $n[1] -le $s.se){ $s.sdMT = $n[0]; $s.seMT = $n[1] }
  }
  $s
}
$fromSheet = @{}
$nowS = [DateTimeOffset]::Now
foreach($r in $matches_){
  if("$($r.equipe1Score)".Trim() -ne '' -or -not $r.fdmCode){ continue }
  $d = [DateTimeOffset]::MinValue
  if(-not [DateTimeOffset]::TryParse("$($r.date)", [ref]$d)){ continue }
  # Match commencé depuis plus d'1 h 15 et joué dans les 21 derniers jours (inutile de chercher plus loin : match reporté)
  if($d -gt $nowS.AddMinutes(-75) -or $d -lt $nowS.AddDays(-21)){ continue }
  $code = $r.fdmCode; $pdf = Join-Path $cache "$code.pdf"
  if(-not (Test-Path $pdf)){
    Invoke-Http "https://fdm.fdme.ffhandball.fr/$($code[0])/$($code[1])/$($code[2])/$($code[3])/$code.pdf" $pdf; Start-Sleep -Milliseconds 1500
  }
  if(-not (Test-Path $pdf)){ continue }
  if([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($pdf)[0..3]) -ne '%PDF'){ Remove-Item $pdf; continue }   # feuille pas encore publiée
  try { $s = Get-FdmScore (Get-PdfLines $pdf) } catch { Write-Warning "  $code : feuille illisible ($_)"; $s = $null }
  if(-not $s){ Remove-Item $pdf -ErrorAction SilentlyContinue; continue }   # feuille vide (pas encore remplie) : on réessaiera
  foreach($k in @{ equipe1Score=$s.sd; equipe2Score=$s.se; equipe1ScoreMT=$s.sdMT; equipe2ScoreMT=$s.seMT }.GetEnumerator()){
    $r | Add-Member -NotePropertyName $k.Key -NotePropertyValue $(if($k.Value -ne $null){ "$($k.Value)" } else { '' }) -Force
  }
  $fromSheet["$($r.ext_rencontreId)"] = $true
  Write-Host "  J$($r.journeeNumero) $($r.equipe1Libelle) - $($r.equipe2Libelle) : score pas encore sur le site FFHandball, tiré de la feuille ($($s.sd)-$($s.se))"
}

# ---------- 3. Feuilles de match ----------
# Officiels de chaque équipe (page 1) : « Officiel Resp. A | NOM Prénom | licence » → A = responsable d'équipe (l'entraîneur du match)
function Get-FdmOfficials([string[]]$lines){
  $off=[ordered]@{ h=@(); a=@() }; $section=0; $page=0
  foreach($l in $lines){
    if($l -match '^##PAGE (\d+)'){ $page=[int]$Matches[1]; continue }
    if($page -ne 1){ continue }
    if($l -like 'Capt | N°*'){ $section++; continue }
    if($l -like 'Période 1*' -or $l -like 'Détail score*'){ break }
    if(($section -eq 1 -or $section -eq 2) -and $l -match 'Officiel Resp\. ([A-D]) \| ([^|]+?) \|'){
      $nm=(($Matches[2] -replace '\(N[ée]\.?e? [^)]*\)','') -replace '\s+',' ').Trim()
      $o=[ordered]@{ r=$Matches[1]; n=$nm }
      if($section -eq 1){ $off.h+=$o } else { $off.a+=$o }
    }
  }
  $off
}
function Parse-Fdm([string[]]$lines){
  $hmP=@{}; $awP=@{}; $section=0; $events=New-Object System.Collections.Generic.List[object]
  $rxPlayer=[regex]'(?:^|\| )(\d{1,3}) \| ([^|]+?) \| (\d{13})'
  $rxEv=[regex]'(\d{2}:\d{2}) \| (\d+) - (\d+) \| (.+?)(?= \| \d{2}:\d{2} \| \d+ - \d+ \| |$)'
  $page=0
  foreach($l in $lines){
    if($l -match '^##PAGE (\d+)'){ $page=[int]$Matches[1]; continue }
    if($page -eq 1){
      if($l -like 'Capt | N°*'){ $section++; continue }
      if($l -like 'Période 1*' -or $l -like 'Détail score*'){ $section=9 }
      if($section -eq 1 -or $section -eq 2){
        $m=$rxPlayer.Match($l)
        if($m.Success){ $nm=Normalize $m.Groups[2].Value; if($section -eq 1){$hmP[$nm]=$m.Groups[1].Value}else{$awP[$nm]=$m.Groups[1].Value} }
      }
    } else {
      foreach($m in $rxEv.Matches($l)){
        $events.Add([pscustomobject]@{ t=Get-Sec $m.Groups[1].Value; h=[int]$m.Groups[2].Value; a=[int]$m.Groups[3].Value; act=$m.Groups[4].Value.Trim() })
      }
    }
  }
  # Classement des actions
  $out=New-Object System.Collections.Generic.List[object]
  $i=0
  foreach($e in ($events | Sort-Object t)){  # Sort-Object est stable en PS 5.1 ? on ajoute l'index pour stabilité
    $i++
    $a=$e.act; $type='autre'; $name=''
    if($a -match '^Temps mort (Recevant|Visiteur)'){ $type='tm'; $side= if($Matches[1] -eq 'Recevant'){'h'}else{'a'} }
    elseif($a -match '^But 7m (.+)$'){ $type='but7'; $name=$Matches[1] }
    elseif($a -match '^But (.+)$'){ $type='but'; $name=$Matches[1] }
    elseif($a -match '^Arr\S+ 7m (.+)$'){ $type='arret7'; $name=$Matches[1] }
    elseif($a -match '^Arr\S+ (.+)$'){ $type='arret'; $name=$Matches[1] }
    elseif($a -match '^2 \| MN (.+)$' -or $a -match "^2 ?(?:'|MN|min) (.+)$"){ $type='2min'; $name=$Matches[1] }
    elseif($a -match '^Avertissement (.+)$'){ $type='avert'; $name=$Matches[1] }
    elseif($a -match '^(?:Disqualification|Carton rouge|Carton bleu)\S* ?(.*)$'){ $type='disq'; $name=$Matches[1] }
    elseif($a -match '^Tir 7m non-cadr\S+ (.+)$'){ $type='tir7'; $name=$Matches[1] }
    elseif($a -match '^Tir non-cadr\S+ (.+)$'){ $type='tir'; $name=$Matches[1] }
    else { $name='' }
    if($type -ne 'tm'){
      $nn=Normalize $name; $side=$null
      if($hmP.ContainsKey($nn)){ $side='h' } elseif($awP.ContainsKey($nn)){ $side='a' }
      else {
        # correspondance partielle (noms tronqués)
        foreach($k in $hmP.Keys){ if($k.StartsWith($nn) -or $nn.StartsWith($k)){ $side='h'; break } }
        if(-not $side){ foreach($k in $awP.Keys){ if($k.StartsWith($nn) -or $nn.StartsWith($k)){ $side='a'; break } } }
      }
    }
    $out.Add([pscustomobject]@{ t=$e.t; h=$e.h; a=$e.a; ty=$type; s=$side; n=(Normalize $name); raw=$a })
  }
  # Correction : le côté d'un but se déduit aussi du score qui évolue
  @{ home=$hmP; away=$awP; ev=$out; off=(Get-FdmOfficials $lines) }
}

$parsed=@{}
$played = $matches_ | Where-Object { $_.fdmCode -and $_.equipe1Score -ne $null -and $_.equipe1Score -ne '' -and -not (Test-Forfait $_) }
$n=0
foreach($r in $played){
  $n++
  $code=$r.fdmCode; $pdf=Join-Path $cache "$code.pdf"; $js=Join-Path $cache "$code.json"
  if(Test-Path $js){
    $P=(Get-Content $js -Raw -Encoding utf8 | ConvertFrom-Json)
    # Anciennes feuilles en cache sans les officiels : on les relit une fois (PDF local, sinon téléchargé)
    if(-not ($P.PSObject.Properties.Name -contains 'off')){
      $url="https://fdm.fdme.ffhandball.fr/$($code[0])/$($code[1])/$($code[2])/$($code[3])/$code.pdf"
      try {
        if(-not (Test-Path $pdf)){ Invoke-Http $url $pdf; Start-Sleep -Milliseconds 1500 }
        if([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($pdf)[0..3]) -eq '%PDF'){
          $P | Add-Member -NotePropertyName off -NotePropertyValue (Get-FdmOfficials (Get-PdfLines $pdf)) -Force
          $P | ConvertTo-Json -Depth 6 -Compress | Out-File $js -Encoding utf8
          $P=(Get-Content $js -Raw -Encoding utf8 | ConvertFrom-Json)
        }
      } catch { Write-Warning "  $code : officiels illisibles ($_)" }
    }
    $parsed[$code]=$P; continue
  }
  Write-Host "  FDM $n/$($played.Count) $code"
  for($try=1; $try -le 5; $try++){
    if(Test-Path $pdf){ break }
    $st=Save-FdmPdf $code $pdf; if($st -ne 'absent'){ Start-Sleep -Milliseconds 2500 }
    if($st -ne 'erreur'){ break }   # 'ok', ou 'absent' : pas encore publiée, le passage suivant revérifiera
    Write-Host "    serveur occupé, nouvel essai dans $(15*$try) s"; Start-Sleep -Seconds (15*$try)
  }
  if(-not (Test-Path $pdf)){ Write-Warning "  $code : feuille pas encore disponible"; continue }
  try {
    $head=[IO.File]::ReadAllBytes($pdf)[0..3]; if([Text.Encoding]::ASCII.GetString($head) -ne '%PDF'){ throw 'pas un PDF' }
    $res=Parse-Fdm (Get-PdfLines $pdf)
    $obj=[pscustomobject]@{ home=$res.home; away=$res.away; ev=$res.ev; off=$res.off }
    $obj | ConvertTo-Json -Depth 6 -Compress | Out-File $js -Encoding utf8
    $parsed[$code]=(Get-Content $js -Raw -Encoding utf8 | ConvertFrom-Json)
  } catch { Write-Warning "  $code : $_"; Remove-Item $pdf -ErrorAction SilentlyContinue }
}

# ---------- 4. Statistiques par équipe ----------
$teams=@{}
foreach($c in $cl){
  $teams[$c.equipeId]=[ordered]@{
    id=$c.equipeId; nom=$c.equipe_libelle; logo= if($c.structure_logo){"https://media-logos-clubs.ffhandball.fr/128/$([IO.Path]::GetFileNameWithoutExtension($c.structure_logo)).webp"}else{''}
    place=[int]$c.place; pts=[int]$c.point; j=[int]$c.joue; g=[int]$c.gagne; n=[int]$c.nul; p=[int]$c.perdu
    bp=[int]$c.butPlus; bc=[int]$c.butMoins; diff=[int]$c.diff; forme=$c.dernieresRencontres
  }
}
function Get-PdfUrl($code){ if(-not $code){return ''}; "https://fdm.fdme.ffhandball.fr/$($code[0])/$($code[1])/$($code[2])/$($code[3])/$code.pdf" }
$allMatches = foreach($r in $matches_){
  $fo = Test-Forfait $r
  [ordered]@{ id=$r.ext_rencontreId; j=[int]$r.journeeNumero; date=$r.date; dom=$r.equipe1Id; ext=$r.equipe2Id
    domNom=$r.equipe1Libelle; extNom=$r.equipe2Libelle
    sd=(To-Score $r.equipe1Score); se=(To-Score $r.equipe2Score)
    sdMT=(To-Score $r.equipe1ScoreMT); seMT=(To-Score $r.equipe2ScoreMT); forfait=$fo
    pdf= if($fo){ '' } else { (Get-PdfUrl $r.fdmCode) }; code= if($fo){ $null } else { $r.fdmCode }
    a1=$r.arbitre1Id; a2=$r.arbitre2Id; n1=$r.arbitre1; n2=$r.arbitre2
    # Entraîneur du match de chaque équipe = officiel responsable A de la feuille de match
    ent=$(if(-not $fo -and $r.fdmCode -and $parsed[$r.fdmCode] -and $parsed[$r.fdmCode].off){ $O=$parsed[$r.fdmCode].off
      [ordered]@{ d="$((@($O.h) | Where-Object { $_.r -eq 'A' } | Select-Object -First 1).n)"; e="$((@($O.a) | Where-Object { $_.r -eq 'A' } | Select-Object -First 1).n)" } } else { $null })
    url="$compUrl/rencontre-$($r.ext_rencontreId)/" }
}
# Scores tirés de la feuille : repérés pour l'appli, et ajoutés au classement s'il ne les compte pas encore
# (FFHandball : victoire 3 pts, nul 2, défaite 1 ; une équipe a « joue » matchs comptés, on ne rajoute que ce qui manque)
if($fromSheet.Count){
  foreach($m in $allMatches){ if($fromSheet["$($m.id)"]){ $m.viaFdm = $true } }
  $scored = @{}; foreach($m in $allMatches){ if($m.sd -ne $null){ foreach($t in $m.dom, $m.ext){ $scored[$t] = 1 + [int]$scored[$t] } } }
  $retouche = $false
  foreach($m in @($allMatches | Where-Object { $_.viaFdm })){
    foreach($side in 'dom', 'ext'){
      $T = $teams[$m[$side]]; if(-not $T -or $T.j -ge [int]$scored[$m[$side]]){ continue }
      $bp = if($side -eq 'dom'){ $m.sd } else { $m.se }; $bc = if($side -eq 'dom'){ $m.se } else { $m.sd }
      $T.j++; $T.bp += $bp; $T.bc += $bc; $T.diff = $T.bp - $T.bc
      if($bp -gt $bc){ $T.g++; $T.pts += 3 } elseif($bp -eq $bc){ $T.n++; $T.pts += 2 } else { $T.p++; $T.pts += 1 }
      $retouche = $true
    }
  }
  if($retouche){
    # Nouvel ordre : points, puis goal-average particulier (matchs entre équipes à égalité), puis points de ces matchs,
    # puis différence de buts générale, puis ancien rang
    $hd = @{}; $hp = @{}; foreach($T in $teams.Values){ $hd[$T.id] = 0; $hp[$T.id] = 0 }
    foreach($m in $allMatches){
      if($m.sd -eq $null -or -not $teams[$m.dom] -or -not $teams[$m.ext] -or $teams[$m.dom].pts -ne $teams[$m.ext].pts){ continue }
      $d = $m.sd - $m.se; $hd[$m.dom] += $d; $hd[$m.ext] -= $d
      if($d -gt 0){ $hp[$m.dom] += 3; $hp[$m.ext] += 1 } elseif($d -lt 0){ $hp[$m.dom] += 1; $hp[$m.ext] += 3 } else { $hp[$m.dom] += 2; $hp[$m.ext] += 2 }
    }
    $i = 0; foreach($T in @($teams.Values | Sort-Object @{e={$_.pts};Descending=$true}, @{e={$hd[$_.id]};Descending=$true}, @{e={$hp[$_.id]};Descending=$true}, @{e={$_.diff};Descending=$true}, @{e={$_.place}})){ $i++; $T.place = $i }
    Write-Host "  classement complete avec les scores des feuilles de match"
  }
}

# Reclassement des actions depuis le texte brut (corrige les cellules fusionnées et les tirs "Tir NOM")
function Get-Side($nn,$P){
  $hk=@($P.home.PSObject.Properties.Name); $ak=@($P.away.PSObject.Properties.Name)
  if($hk -contains $nn){ return 'h' }; if($ak -contains $nn){ return 'a' }
  foreach($k in $hk){ if($nn -and ($k.StartsWith($nn) -or $nn.StartsWith($k))){ return 'h' } }
  foreach($k in $ak){ if($nn -and ($k.StartsWith($nn) -or $nn.StartsWith($k))){ return 'a' } }
  $null
}
foreach($code in @($parsed.Keys)){
  $P=$parsed[$code]; $list=New-Object System.Collections.Generic.List[object]
  foreach($e in @($P.ev)){
    $raw=($e.raw -replace '\s*\|\s*(Temps|Score|Action|PERIODE \d)\b.*$','').Trim()
    if($e.t -eq 0 -and ($e.h+$e.a) -gt 1){ continue }   # ligne parasite (score final en 00:00)
    $ty=$e.ty; $nm=$e.n
    if($raw -match '^Temps mort (Recevant|Visiteur)'){ $ty='tm' }
    elseif($raw -match '^Temps mort'){ $ty='autre' }
    elseif($raw -match '^Tir (?:7m )?non-cadr\S+ (.+)$'){ $ty='tir'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^Tir (.+)$'){ $ty='tir'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^But 7m (.+)$'){ $ty='but7'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^But (.+)$'){ $ty='but'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^Arr\S+ (?:7m )?(.+)$'){ $ty='arret'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^2 \| MN (.+)$'){ $ty='2min'; $nm=Normalize $Matches[1] }
    elseif($raw -match '^Avertissement (.+)$'){ $ty='avert'; $nm=Normalize $Matches[1] }
    $side= if($ty -eq 'tm'){ $null } else { Get-Side $nm $P }
    $list.Add([pscustomobject]@{ t=$e.t; h=$e.h; a=$e.a; ty=$ty; s=$side; n=$nm; raw=$raw })
  }
  $P.ev=$list.ToArray()
}

foreach($tid in @($teams.Keys)){
  $T=$teams[$tid]
  $scorers=@{}; $keepers=@{}; $pl=@{}; $hist=New-Object System.Collections.Generic.List[object]
  $seg=@(0..($NTR-1) | % { [ordered]@{ bp=0; bc=0 } })
  $sus=[ordered]@{ nb=0; bp=0; bc=0 }; $sup=[ordered]@{ nb=0; bp=0; bc=0 }
  $tmOwn=[ordered]@{ nb=0; bp=0; bc=0; premierBut=0; minute=0; ecart=0 }; $tmOpp=[ordered]@{ nb=0; bp=0; bc=0; premierBut=0 }
  $X=[ordered]@{
    dom=[ordered]@{ mj=0; v=0; n=0; d=0; bp=0; bc=0 }; ext=[ordered]@{ mj=0; v=0; n=0; d=0; bp=0; bc=0 }
    tMene=0; tEgal=0; tMeneAdv=0
    mt=[ordered]@{ bp1=0; bc1=0; bp2=0; bc2=0 }
    per=@(1..$NPER | % { [ordered]@{ bp=0; bc=0 } })
    pause=[ordered]@{ devant=[ordered]@{v=0;n=0;d=0}; egalite=[ordered]@{v=0;n=0;d=0}; derriere=[ordered]@{v=0;n=0;d=0} }
    finSerree=[ordered]@{ v=0; n=0; d=0 }
    premierBut=0
    tirs=0; buts=0; buts7=0; tirsAdv=0; butsAdv=0; buts7Adv=0; arrets=0
    buteursParMatch=0
    deuxMin=0; deuxMinAdv=0; avert=0; disq=0
    serieMax=0; serieMaxAdv=0; serieMoy=0; serieMoyAdv=0; disetteMoy=0; disetteMax=0
    pertes=0; recup=0
  }
  $nbFdm=0
  foreach($m in ($allMatches | Where-Object { ($_.dom -eq $tid -or $_.ext -eq $tid) -and $_.code -and $parsed.ContainsKey($_.code) })){
    $P=$parsed[$m.code]; $me= if($m.dom -eq $tid){'h'}else{'a'}; $op= if($me -eq 'h'){'a'}else{'h'}
    $nbFdm++
    # Actions à la même seconde (ex. fin de match à 50:00 ou 60:00) : on les remet dans l'ordre du score,
    # sinon l'équipe du buteur, déduite de l'évolution du score, peut être inversée
    $ev=@($P.ev | Sort-Object @{e={[int]$_.t}}, @{e={[int]$_.h+[int]$_.a}})
    # Résultat et domicile/extérieur
    $fs= if($me -eq 'h'){$m.sd}else{$m.se}; $fc= if($me -eq 'h'){$m.se}else{$m.sd}
    $res= if($fs -gt $fc){'v'}elseif($fs -lt $fc){'d'}else{'n'}
    $loc= if($me -eq 'h'){$X.dom}else{$X.ext}; $loc.mj++; $loc[$res]++; $loc.bp+=$fs; $loc.bc+=$fc
    # Buts : détermination du marqueur via l'évolution du score (plus fiable que le nom)
    $prevH=0; $prevA=0; $goals=New-Object System.Collections.Generic.List[object]
    foreach($e in $ev){
      if($e.ty -eq 'but' -or $e.ty -eq 'but7'){
        $side=$e.s
        if($e.h -gt $prevH){ $side='h' } elseif($e.a -gt $prevA){ $side='a' }
        $goals.Add([pscustomobject]@{ t=$e.t; s=$side; ty=$e.ty; n=$e.n })
        if($side -eq $me){
          if(-not $scorers.ContainsKey($e.n)){ $scorers[$e.n]=[ordered]@{ nom=$e.n; buts=0; b7=0; matchs=@{} } }
          $scorers[$e.n].buts++; if($e.ty -eq 'but7'){ $scorers[$e.n].b7++ }; $scorers[$e.n].matchs[$m.code]=1
        }
      }
      $prevH=[Math]::Max($prevH,$e.h); $prevA=[Math]::Max($prevA,$e.a)
      if(($e.ty -eq 'arret' -or $e.ty -eq 'arret7') -and $e.s -eq $me){
        if(-not $keepers.ContainsKey($e.n)){ $keepers[$e.n]=[ordered]@{ nom=$e.n; arrets=0; a7=0; matchs=@{} } }
        $keepers[$e.n].arrets++; if($e.ty -eq 'arret7'){ $keepers[$e.n].a7++ }; $keepers[$e.n].matchs[$m.code]=1
      }
    }
    # Pertes de balle estimées : on aligne les actions qui terminent une possession (but ou tir ; un arrêt
    # va avec le tir adverse de la même seconde, sinon il compte comme un tir adverse). Deux actions de suite
    # de la même équipe dans une même période = l'adversaire a perdu le ballon entre les deux.
    $acts=New-Object System.Collections.Generic.List[object]; $pM=0; $rM=0
    foreach($g in $goals){ if($g.s){ $acts.Add([pscustomobject]@{ t=[int]$g.t; s=$g.s }) } }
    $tirs=@($ev | Where-Object { $_.ty -eq 'tir' -and $_.s })
    foreach($e in $tirs){ $acts.Add([pscustomobject]@{ t=[int]$e.t; s=$e.s }) }
    foreach($e in @($ev | Where-Object { ($_.ty -eq 'arret' -or $_.ty -eq 'arret7') -and $_.s })){
      $sh= if($e.s -eq 'h'){'a'}else{'h'}
      if(-not @($tirs | Where-Object { $_.s -eq $sh -and [Math]::Abs([int]$_.t-[int]$e.t) -le 3 }).Count){ $acts.Add([pscustomobject]@{ t=[int]$e.t; s=$sh }) }
    }
    $acts=@($acts | Sort-Object t)
    for($i=1; $i -lt $acts.Count; $i++){
      $a0=$acts[$i-1]; $a1=$acts[$i]
      if($a0.s -ne $a1.s){ continue }
      if([Math]::Ceiling([Math]::Max(1,$a0.t)/$PERS) -ne [Math]::Ceiling([Math]::Max(1,$a1.t)/$PERS)){ continue }   # pas par-dessus une pause
      if($a1.s -eq $me){ $X.recup++; $rM++ } else { $X.pertes++; $pM++ }
    }
    # Temps forts / faibles par tranche de 10 min
    foreach($g in $goals){ $k=[Math]::Min($NTR-1,[Math]::Floor($g.t/$TRS)); if($g.s -eq $me){$seg[$k].bp++}elseif($g.s -eq $op){$seg[$k].bc++} }
    $win={ param($t0,$dur,$st) foreach($g in $goals){ if($g.t -gt $t0 -and $g.t -le $t0+$dur){ if($g.s -eq $me){$st.bp++}elseif($g.s -eq $op){$st.bc++} } } }
    $firstAfter={ param($t0,$st) $f=$goals | Where-Object { $_.t -gt $t0 } | Select-Object -First 1; if($f -and $f.s -eq $me){ $st.premierBut++ } }
    foreach($e in $ev){
      if($e.ty -eq '2min' -or $e.ty -eq 'disq'){
        if($e.s -eq $me){ $sus.nb++; & $win $e.t 120 $sus } elseif($e.s -eq $op){ $sup.nb++; & $win $e.t 120 $sup }
      }
      if($e.ty -eq 'tm'){
        $own= ($e.raw -match 'Recevant') -eq ($me -eq 'h')
        if($own){ $tmOwn.nb++; & $win $e.t 300 $tmOwn; & $firstAfter $e.t $tmOwn
          $tmOwn.minute+=$e.t/60.0; $tmOwn.ecart+= if($me -eq 'h'){$e.h-$e.a}else{$e.a-$e.h} }
        else { $tmOpp.nb++; & $win $e.t 300 $tmOpp; & $firstAfter $e.t $tmOpp }
      }
      # Tirs, arrêts, discipline
      if($e.ty -eq 'tir'){ if($e.s -eq $me){$X.tirs++}elseif($e.s -eq $op){$X.tirsAdv++} }
      if($e.ty -eq 'arret' -and $e.s -eq $me){ $X.arrets++ }
      if($e.ty -eq '2min'){ if($e.s -eq $me){$X.deuxMin++}elseif($e.s -eq $op){$X.deuxMinAdv++} }
      if($e.ty -eq 'avert' -and $e.s -eq $me){ $X.avert++ }
      if($e.ty -eq 'disq' -and $e.s -eq $me){ $X.disq++ }
    }
    # Buts, 7m, buteurs différents
    $scorersMatch=@{}
    foreach($g in $goals){
      if($g.s -eq $me){ $X.buts++; if($g.ty -eq 'but7'){$X.buts7++}; $scorersMatch[$g.n]=1 } elseif($g.s -eq $op){ $X.butsAdv++; if($g.ty -eq 'but7'){$X.buts7Adv++} } }
    $X.buteursParMatch+=$scorersMatch.Count
    # Stats individuelles (joueurs à surveiller)
    $ownTM=@($ev | Where-Object { $_.ty -eq 'tm' -and (($_.raw -match 'Recevant') -eq ($me -eq 'h')) } | ForEach-Object { $_.t })
    $getPl={ param($nm) if(-not $pl.ContainsKey($nm)){ $pl[$nm]=[ordered]@{ nom=$nm; buts=0; b7=0; fin=0; mt1=0; apresTM=0; deuxMin=0; avert=0; mj=@{} } }; $pl[$nm] }
    foreach($g in $goals){ if($g.s -eq $me -and $g.n){
      $p_=& $getPl $g.n; $p_.buts++; $p_.mj[$m.code]=1
      if($g.ty -eq 'but7'){$p_.b7++}; if($g.t -ge $FIN){$p_.fin++}; if($g.t -le $PERS){$p_.mt1++}
      foreach($tt in $ownTM){ if($g.t -gt $tt -and $g.t -le $tt+300){ $p_.apresTM++; break } } } }
    foreach($e in $ev){ if($e.s -eq $me -and $e.n){
      if($e.ty -eq '2min'){ $p_=& $getPl $e.n; $p_.deuxMin++; $p_.mj[$m.code]=1 }
      elseif($e.ty -eq 'avert'){ $p_=& $getPl $e.n; $p_.avert++; $p_.mj[$m.code]=1 } } }
    # Historique du match : effectif présent, buts par joueur, arrêts (pour la forme des joueurs et des gardiens)
    $roster= if($me -eq 'h'){ @($P.home.PSObject.Properties.Name) } else { @($P.away.PSObject.Properties.Name) }
    $jm=[ordered]@{}; foreach($nm in $roster){ $jm[$nm]=0 }
    $bM=0; $baM=0
    foreach($g in $goals){ if($g.s -eq $me){ $bM++; if($g.n){ if($jm.Contains($g.n)){ $jm[$g.n]++ } else { $jm[$g.n]=1 } } } elseif($g.s -eq $op){ $baM++ } }
    $arM=@($ev | Where-Object { $_.ty -eq 'arret' -and $_.s -eq $me }).Count
    # Détail par joueur : [buts 7m, tirs ratés, arrêts, 2 min, avertissements, buts 1re mi-temps, buts 10 dernières min]
    $dt=@{}; foreach($nm in $roster){ $dt[$nm]=@(0,0,0,0,0,0,0) }
    foreach($g in $goals){ if($g.s -eq $me -and $g.n){ if(-not $dt.ContainsKey($g.n)){ $dt[$g.n]=@(0,0,0,0,0,0,0) }
      if($g.ty -eq 'but7'){ $dt[$g.n][0]++ }; if($g.t -le $PERS){ $dt[$g.n][5]++ }; if($g.t -ge $FIN){ $dt[$g.n][6]++ } } }
    foreach($e in $ev){ if($e.s -eq $me -and $e.n){ if(-not $dt.ContainsKey($e.n)){ $dt[$e.n]=@(0,0,0,0,0,0,0) }
      switch($e.ty){ 'tir' { $dt[$e.n][1]++ } 'arret' { $dt[$e.n][2]++ } '2min' { $dt[$e.n][3]++ } 'avert' { $dt[$e.n][4]++ } } } }
    $numSrc= if($me -eq 'h'){ $P.home } else { $P.away }
    $nums=[ordered]@{}; foreach($pp in $numSrc.PSObject.Properties){ $nums[$pp.Name]=$pp.Value }
    $hist.Add([ordered]@{ j=[int]$m.j; adv= if($me -eq 'h'){$m.ext}else{$m.dom}; dom=($me -eq 'h'); sf=$fs; sc=$fc; buts=$bM; butsAdv=$baM; arrets=$arM; joueurs=$jm; detail=$dt; num=$nums })
    # Déroulé : temps mené, mi-temps, séries, disette, fin de match serrée
    $sf=0; $sc=0; $last=0; $run=0; $runSide=$null; $mxF=0; $mxC=0; $lastMine=0; $gapMax=0
    $state={ param($a,$b,$dt) if($a -gt $b){$X.tMene+=$dt}elseif($a -lt $b){$X.tMeneAdv+=$dt}else{$X.tEgal+=$dt} }
    $ht=$null; $at50=$null; $firstDone=$false
    foreach($g in ($goals | Sort-Object t)){
      if($ht -eq $null -and $g.t -gt $PERS){ $ht=$sf-$sc }
      if($at50 -eq $null -and $g.t -gt $FIN){ $at50=$sf-$sc }
      $pi=[Math]::Min($NPER-1,[Math]::Max(0,[Math]::Ceiling($g.t/$PERS)-1))
      if($g.s -eq $me){ $X.per[$pi].bp++ } elseif($g.s -eq $op){ $X.per[$pi].bc++ }
      & $state $sf $sc ($g.t-$last); $last=$g.t
      if(-not $firstDone){ $firstDone=$true; if($g.s -eq $me){$X.premierBut++} }
      if($g.s -eq $me){ $sf++; if($g.t -le $PERS){$X.mt.bp1++}else{$X.mt.bp2++}
        $gapMax=[Math]::Max($gapMax,$g.t-$lastMine); $lastMine=$g.t
        if($runSide -eq 'f'){$run++}else{$runSide='f';$run=1}; $mxF=[Math]::Max($mxF,$run) }
      elseif($g.s -eq $op){ $sc++; if($g.t -le $PERS){$X.mt.bc1++}else{$X.mt.bc2++}
        if($runSide -eq 'c'){$run++}else{$runSide='c';$run=1}; $mxC=[Math]::Max($mxC,$run) }
    }
    & $state $sf $sc ([Math]::Max(0,$DUREE-$last))
    $gapMax=[Math]::Max($gapMax,$DUREE-$lastMine)
    if($ht -eq $null){ $ht=$sf-$sc }; if($at50 -eq $null){ $at50=$sf-$sc }
    $pk= if($ht -gt 0){'devant'}elseif($ht -lt 0){'derriere'}else{'egalite'}; $X.pause[$pk][$res]++
    if([Math]::Abs($at50) -le 3){ $X.finSerree[$res]++ }
    $X.serieMax=[Math]::Max($X.serieMax,$mxF); $X.serieMaxAdv=[Math]::Max($X.serieMaxAdv,$mxC)
    $X.serieMoy+=$mxF; $X.serieMoyAdv+=$mxC
    $X.disetteMoy+=$gapMax/60.0; $X.disetteMax=[Math]::Max($X.disetteMax,[Math]::Round($gapMax/60.0,1))
    # Stats du match (analyse du résultat dans l'onglet Résultats), du point de vue de l'équipe
    $cnt={ param($fn) @($ev | Where-Object $fn).Count }
    $tA=0; $tE=0; $tD=0; $s1=0; $s2=0; $lt=0; $mxL=0; $mxD=0; $chg=0; $lead=0; $courbe=@()
    $perM=@(1..$NPER | % { ,@(0,0) })
    foreach($g in ($goals | Sort-Object t)){
      if($s1 -gt $s2){$tA+=$g.t-$lt}elseif($s1 -lt $s2){$tD+=$g.t-$lt}else{$tE+=$g.t-$lt}; $lt=$g.t
      $pi=[Math]::Min($NPER-1,[Math]::Max(0,[Math]::Ceiling($g.t/$PERS)-1))
      if($g.s -eq $me){ $s1++; $perM[$pi][0]++; $courbe+=[int]$g.t } elseif($g.s -eq $op){ $s2++; $perM[$pi][1]++; $courbe+=-[int]$g.t } else { continue }
      $mxL=[Math]::Max($mxL,$s1-$s2); $mxD=[Math]::Max($mxD,$s2-$s1)
      $nl=[Math]::Sign($s1-$s2); if($nl -ne 0 -and $lead -ne 0 -and $nl -ne $lead){ $chg++ }; if($nl -ne 0){ $lead=$nl }
    }
    if($s1 -gt $s2){$tA+=[Math]::Max(0,$DUREE-$lt)}elseif($s1 -lt $s2){$tD+=[Math]::Max(0,$DUREE-$lt)}else{$tE+=[Math]::Max(0,$DUREE-$lt)}
    $susM=[ordered]@{ nb=0; bp=0; bc=0 }; $supM=[ordered]@{ nb=0; bp=0; bc=0 }
    foreach($e in $ev){ if($e.ty -eq '2min' -or $e.ty -eq 'disq'){ if($e.s -eq $me){ $susM.nb++; & $win $e.t 120 $susM } elseif($e.s -eq $op){ $supM.nb++; & $win $e.t 120 $supM } } }
    $t7=& $cnt { $_.ty -eq 'tir' -and $_.s -eq $me -and $_.raw -match '^Tir 7m' }
    $t7A=& $cnt { $_.ty -eq 'tir' -and $_.s -eq $op -and $_.raw -match '^Tir 7m' }
    $b7=@($goals | Where-Object { $_.s -eq $me -and $_.ty -eq 'but7' }).Count; $b7A=@($goals | Where-Object { $_.s -eq $op -and $_.ty -eq 'but7' }).Count
    # Fil du match pour le déroulé cliquable : [seconde, type (b but, 7 but 7 m, 2 deux minutes, r carton, t temps mort), 1 = équipe / 0 = adversaire, numéro]
    $numOp= if($me -eq 'h'){ $P.away } else { $P.home }
    $nOf={ param($s,$n) if(-not $n){ return '' }; $src= if($s -eq $me){$numSrc}else{$numOp}; $v=$src.$n; if($v){ "$v" } else { '' } }
    $evL=New-Object System.Collections.Generic.List[object]
    foreach($g in $goals){ if($g.s){ $evL.Add([pscustomobject]@{ i=$evL.Count; a=@([int]$g.t, $(if($g.ty -eq 'but7'){'7'}else{'b'}), [int]($g.s -eq $me), (& $nOf $g.s $g.n)) }) } }
    foreach($e in $ev){
      $c=switch($e.ty){ '2min'{'2'} 'disq'{'r'} 'tm'{'t'} default{''} }
      if($c -and $e.s){ $evL.Add([pscustomobject]@{ i=$evL.Count; a=@([int]$e.t, $c, [int]($e.s -eq $me), $(if($c -eq 't'){''}else{& $nOf $e.s $e.n})) }) }
    }
    # Tri par seconde ; à seconde égale, l'ordre d'origine (les buts restent dans l'ordre du score)
    $evM=@($evL | Sort-Object @{e={$_.a[0]}}, @{e={$_.i}} | ForEach-Object { ,$_.a })
    $hist[$hist.Count-1].st=[ordered]@{
      tirs=(& $cnt { $_.ty -eq 'tir' -and $_.s -eq $me }); tirsAdv=(& $cnt { $_.ty -eq 'tir' -and $_.s -eq $op })
      arr=$arM; arrAdv=(& $cnt { $_.ty -eq 'arret' -and $_.s -eq $op })
      b7=$b7; t7=$b7+$t7; b7Adv=$b7A; t7Adv=$b7A+$t7A
      deuxMin=(& $cnt { $_.ty -eq '2min' -and $_.s -eq $me }); deuxMinAdv=(& $cnt { $_.ty -eq '2min' -and $_.s -eq $op })
      avert=(& $cnt { $_.ty -eq 'avert' -and $_.s -eq $me }); disq=(& $cnt { $_.ty -eq 'disq' -and $_.s -eq $me })
      tm=@($ownTM).Count; pertes=$pM; recup=$rM
      tMene=[Math]::Round($tA/60.0,1); tEgal=[Math]::Round($tE/60.0,1); tMeneAdv=[Math]::Round($tD/60.0,1)
      serie=$mxF; serieAdv=$mxC; disette=[Math]::Round($gapMax/60.0,1)
      ht=$ht; at50=$at50; per=$perM; ecartMax=$mxL; retardMax=$mxD; changements=$chg
      premierBut=[bool](@($goals | Sort-Object t | Select-Object -First 1 | Where-Object { $_.s -eq $me }).Count)
      sus=$susM; sup=$supM; buteurs=$scorersMatch.Count; courbe=$courbe; ev=$evM
    }
  }
  if($nbFdm){
    $X.serieMoy=[Math]::Round($X.serieMoy/$nbFdm,1); $X.serieMoyAdv=[Math]::Round($X.serieMoyAdv/$nbFdm,1)
    $X.disetteMoy=[Math]::Round($X.disetteMoy/$nbFdm,1); $X.buteursParMatch=[Math]::Round($X.buteursParMatch/$nbFdm,1)
  }
  if($tmOwn.nb){ $tmOwn.minute=[Math]::Round($tmOwn.minute/$tmOwn.nb,0); $tmOwn.ecart=[Math]::Round($tmOwn.ecart/$tmOwn.nb,1) }
  $X.tMene=[Math]::Round($X.tMene/60.0); $X.tEgal=[Math]::Round($X.tEgal/60.0); $X.tMeneAdv=[Math]::Round($X.tMeneAdv/60.0)
  $top=@($scorers.Values | Sort-Object @{e={$_.buts};Descending=$true})
  $tot=0; foreach($s_ in $top){ $tot+=$s_.buts }
  $t3=0; foreach($s_ in ($top | Select-Object -First 3)){ $t3+=$s_.buts }
  $X.partTop1= if($tot){ [Math]::Round(100*$top[0].buts/$tot) } else { 0 }
  $X.partTop3= if($tot){ [Math]::Round(100*$t3/$tot) } else { 0 }
  $X.nbButeurs=$scorers.Count
  $T.nbFdm=$nbFdm
  $T.buteurs=@($scorers.Values | % { [ordered]@{ nom=$_.nom; buts=$_.buts; b7=$_.b7; mj=$_.matchs.Count } } | Sort-Object @{e={$_.buts};Descending=$true} | Select-Object -First 5)
  $T.gardiens=@($keepers.Values | % { [ordered]@{ nom=$_.nom; arrets=$_.arrets; a7=$_.a7; mj=$_.matchs.Count } } | Sort-Object @{e={$_.arrets};Descending=$true} | Select-Object -First 3)
  $T.scouting=[ordered]@{ tranches=$seg; inferiorite=$sus; superiorite=$sup; tmPerso=$tmOwn; tmAdverse=$tmOpp; plus=$X }
  $T.historique=@($hist | Sort-Object @{e={$_['j']}})
  $T.joueurs=@($pl.Values | ForEach-Object { [ordered]@{ nom=$_.nom; buts=$_.buts; b7=$_.b7; fin=$_.fin; mt1=$_.mt1; apresTM=$_.apresTM; deuxMin=$_.deuxMin; avert=$_.avert; mj=$_.mj.Count } })
  # Dernier / prochain match
  $mine=@($allMatches | Where-Object { $_.dom -eq $tid -or $_.ext -eq $tid } | Sort-Object { $_.j })
  $T.dernier=($mine | Where-Object { $_.sd -ne $null } | Select-Object -Last 1)
  $T.prochain=($mine | Where-Object { $_.sd -eq $null } | Select-Object -First 1)
  # Dernier/prochain des feuilles de chaque équipe déjà renseignés dans matchs
}

# Infos pratiques (salle, arbitres) des prochains matchs de chaque équipe
Add-Type -AssemblyName System.Web
$infos=[ordered]@{}
$favId=($teams.Values | Where-Object { $_.nom -like '*LEZAY*' } | Select-Object -First 1).id
$lezayLeft=@($allMatches | Where-Object { $_.sd -eq $null -and ($_.dom -eq $favId -or $_.ext -eq $favId) } | ForEach-Object { $_.id })
$nextIds=@(@($teams.Values | ForEach-Object { $_.prochain } | Where-Object { $_ } | ForEach-Object { $_.id }) + $lezayLeft | Select-Object -Unique)
# Pages des matchs téléchargées en parallèle ; une page ratée est reprise seule (méthode d'avant)
$pgDir=Join-Path ([IO.Path]::GetTempPath()) ("hbc-r-"+[guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Force $pgDir | Out-Null
Invoke-HttpMany @($nextIds | ForEach-Object { @{ url="$compUrl/rencontre-$_/"; out=(Join-Path $pgDir "$_.html") } })
foreach($rid in $nextIds){
  try {
    $pf=Join-Path $pgDir "$rid.html"; $h= if(Test-Path $pf){ [IO.File]::ReadAllText($pf,[Text.Encoding]::UTF8) } else { '' }
    if($h -notmatch "name='competitions---rencontre-salle'"){ Start-Sleep -Milliseconds 800; $h=Invoke-Http "$compUrl/rencontre-$rid/" }
    $get={ param($n) $mm=[regex]::Match($h,"name='competitions---$n' attributes=`"([^`"]*)`""); if($mm.Success){ [Web.HttpUtility]::HtmlDecode($mm.Groups[1].Value) | ConvertFrom-Json } }
    $s=& $get 'rencontre-salle'; $a=& $get 'rencontre-arbitres'
    $eq=$s.equipement
    $infos[$rid]=[ordered]@{
      salle= if($eq){ (($eq.libelle) -replace '\s+',' ').Trim() } else { '' }
      adresse= if($eq){ ((("$($eq.rue), $($eq.codePostal) $($eq.ville)") -replace '\s+',' ').Trim(' ',',')) } else { '' }
      lat= if($eq){ $eq.latitude } else { '' }; lng= if($eq){ $eq.longitude } else { '' }
      arbitres=@($a.arbitres | Where-Object { $_ })
    }
  } catch { Write-Warning "  infos $rid : $_" }
}
Remove-Item -Recurse -Force $pgDir -ErrorAction SilentlyContinue

# Salle habituelle de chaque équipe (lue sur son dernier match à domicile joué), mise en cache
$sallesFile=Join-Path $cache 'salles.json'
$salles=@{}; if(Test-Path $sallesFile){
  # Cache illisible (ex. marques de conflit Git) : on repart de zéro, les salles sont relues sur le site
  try { (Get-Content $sallesFile -Raw -Encoding utf8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $salles[$_.Name]=$_.Value } }
  catch { Write-Warning "  salles.json illisible, reconstruit" ; $salles=@{} } }
foreach($tid in @($teams.Keys)){
  if($salles.ContainsKey($tid)){ continue }
  $hm=$allMatches | Where-Object { $_.dom -eq $tid -and $_.sd -ne $null } | Sort-Object { $_.j } | Select-Object -Last 1
  if(-not $hm){ continue }
  try {
    $h=Invoke-Http "$compUrl/rencontre-$($hm.id)/"
    $mm=[regex]::Match($h,"name='competitions---rencontre-salle' attributes=`"([^`"]*)`"")
    if($mm.Success){ $eq=([Web.HttpUtility]::HtmlDecode($mm.Groups[1].Value) | ConvertFrom-Json).equipement
      if($eq){ $salles[$tid]=[ordered]@{ salle=(($eq.libelle) -replace '\s+',' ').Trim(); adresse=((("$($eq.rue), $($eq.codePostal) $($eq.ville)") -replace '\s+',' ').Trim(' ',',')); lat=$eq.latitude; lng=$eq.longitude } } }
    Start-Sleep -Milliseconds 800
  } catch { Write-Warning "  salle $tid : $_" }
}
($salles | ConvertTo-Json -Depth 4) | Out-File $sallesFile -Encoding utf8

# ---------- Coupe / challenge des Deux-Sèvres ----------
# Le comité 79 crée ses coupes en cours de saison (« COUPE DEUX-SEVRES U13 MASCULINS », « CHALLENGE DEUX-SEVRES SENIORS MASCULINS »…).
# À chaque passage on regarde la liste des compétitions du comité : dès que la coupe de l'équipe existe et qu'un match de Lezay
# y est programmé, il part dans data.coupe (à part du championnat : ni classement, ni prédictions).
$COUPES = @{
  '1' = @{ re='COUPE.*(DEUX|79).*SENIORS? MASC'; nom='Coupe des Deux-Sèvres'; lez='LEZAY(?!.*\b2\s*$)' }
  '2' = @{ re='CHALLENGE.*(DEUX|79).*SENIORS? MASC'; nom='Challenge des Deux-Sèvres'; lez='LEZAY' }
  '3' = @{ re='COUPE.*(DEUX|79).*U ?15 MASC'; nom='Coupe des Deux-Sèvres'; lez='LEZAY|BRIOUX' }
  '4' = @{ re='COUPE.*(DEUX|79).*U ?13 MASC'; nom='Coupe des Deux-Sèvres'; lez='LEZAY|BRIOUX' }
}
function Get-Slug([string]$s){
  $n = $s.Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}',''
  (($n.ToLowerInvariant() -replace '[^a-z0-9]+','-').Trim('-'))
}
function Get-TourNom([string]$lib, [int]$k, [bool]$apresQuart){
  $u = ($lib -replace '\s+',' ').Trim().ToUpperInvariant()
  if($u -match '^1/2') { return 'Demi-finale' }
  if($u -match '^1/4') { return 'Quart de finale' }
  if($u -match '^1/(\d+)') { return "$($Matches[1])e de finale" }
  if($u -match '^FINALE') { return 'Finale' }
  if($u -match 'PRELIMINAIRE') { return 'Tour préliminaire' }
  if($u -match '^(\d+)\D*TOUR') { return $(if($Matches[1] -eq '1'){ '1er tour' } else { "$($Matches[1])e tour" }) }
  if($u -match 'POULE') { if($apresQuart){ return 'Phase finale' }; return $(if($k -eq 1){ '1er tour' } else { "$($k)e tour" }) }
  (Get-Culture).TextInfo.ToTitleCase($lib.ToLowerInvariant())
}
$coupe = $null; $coupeEquipes = [ordered]@{}
$CC = $COUPES[$Equipe]
if($CC){
  $savedComp = $script:FfhbComp.Clone()
  try {
    $q = "block=competitions---competition-main-menu&ext_saison_id=$($savedComp.saison)&url_competition_type=departemental&url_structure=comite-des-deux-sevres-109&url_competition=&ext_poule_id="
    $tmp = [IO.Path]::GetTempFileName(); Invoke-Http "$($script:FfhbBase)/wp-json/competitions/v1/computeBlockAttributes?$q" $tmp
    $raw = [IO.File]::ReadAllText($tmp) | ConvertFrom-Json; Remove-Item $tmp
    if($raw -is [string]){ $k=[Text.Encoding]::UTF8.GetBytes((Get-FfhbKey)); $b=[Convert]::FromBase64String($raw); for($i=0;$i -lt $b.Length;$i++){ $b[$i]=$b[$i] -bxor $k[$i % $k.Length] }; $raw=[Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json }
    $comp = @($raw.competitions) | Where-Object { "$($_.libelle)".ToUpperInvariant() -match $CC.re } | Select-Object -First 1
    if(-not $comp){ Write-Host "  $($CC.nom) : pas encore publiée par le comité" }
    else {
      $slug = "$(Get-Slug $comp.libelle)-$($comp.ext_competitionId)"
      Write-Host "  $($CC.nom) : $($comp.libelle) ($slug)"
      $script:FfhbComp = @{ saison=$savedComp.saison; type='departemental'; comp=$slug; poule='' }
      $sel = @(Get-FfhbBlock 'competitions---poule-selector') | Where-Object { $_.poules } | Select-Object -First 1
      # Tours dans l'ordre chronologique
      $tours = @(foreach($p in @($sel.poules)){
        $js = @(($p.journees | ConvertFrom-Json) | ForEach-Object { $_ })
        [pscustomobject]@{ id="$($p.ext_pouleId)"; libelle="$($p.libelle)"; js=$js; debut=(@($js | ForEach-Object { "$($_.date_debut)" } | Sort-Object) | Select-Object -First 1) }
      }) | Sort-Object debut
      $cm = New-Object System.Collections.Generic.List[object]; $k = 0; $vuQuart = $false
      foreach($t in $tours){
        $k++; $script:FfhbComp.poule = $t.id; $tourNom = Get-TourNom $t.libelle $k $vuQuart; if($t.libelle -match '^\s*1/'){ $vuQuart = $true }
        foreach($jj in $t.js){
          $blk = Get-FfhbBlock 'competitions---rencontre-list' @{ numero_journee="$($jj.journee_numero)" }
          foreach($r in @($blk.rencontres)){
            $l1 = "$($r.equipe1Libelle)".ToUpperInvariant() -match $CC.lez; $l2 = "$($r.equipe2Libelle)".ToUpperInvariant() -match $CC.lez
            if(-not ($l1 -or $l2)){ continue }
            # L'équipe de Lezay garde l'identifiant du championnat : l'appli la reconnaît partout (domicile, trajets, agenda)
            $d1 = if($l1){ $favId } else { "c$($r.equipe1Id)" }; $d2 = if($l2 -and -not $l1){ $favId } else { "c$($r.equipe2Id)" }
            foreach($x in @(@($d1,$r.equipe1Libelle,$r.structure1Logo), @($d2,$r.equipe2Libelle,$r.structure2Logo))){
              if($x[0] -ne $favId -and -not $coupeEquipes.Contains($x[0])){
                $coupeEquipes[$x[0]] = [ordered]@{ id=$x[0]; nom="$($x[1])"; logo= if($x[2]){ "https://media-logos-clubs.ffhandball.fr/128/$([IO.Path]::GetFileNameWithoutExtension($x[2])).webp" } else { '' } }
              }
            }
            $fo = Test-Forfait $r
            $cm.Add([ordered]@{ id="$($r.ext_rencontreId)"; coupe=$true; tour=$tourNom; jour="$($jj.date_debut)".Substring(0,[Math]::Min(10,"$($jj.date_debut)".Length))
              date= if("$($r.date)"){ $r.date } else { $null }; dom=$d1; ext=$d2; domNom=$r.equipe1Libelle; extNom=$r.equipe2Libelle
              sd=(To-Score $r.equipe1Score); se=(To-Score $r.equipe2Score); sdMT=(To-Score $r.equipe1ScoreMT); seMT=(To-Score $r.equipe2ScoreMT); forfait=$fo
              pdf= if($fo -or -not $r.fdmCode){ '' } else { (Get-PdfUrl $r.fdmCode) }; code= if($fo){ $null } else { $r.fdmCode }
              url="https://www.ffhandball.fr/competitions/saison-2026-2027-22/departemental/$slug/poule-$($t.id)/rencontre-$($r.ext_rencontreId)/" })
          }
          Start-Sleep -Milliseconds 300
        }
      }
      # Salle et arbitres des matchs à venir
      foreach($m in @($cm | Where-Object { $_.sd -eq $null })){
        try {
          $h = Invoke-Http $m.url
          $get={ param($n) $mm=[regex]::Match($h,"name='competitions---$n' attributes=`"([^`"]*)`""); if($mm.Success){ [Web.HttpUtility]::HtmlDecode($mm.Groups[1].Value) | ConvertFrom-Json } }
          $s=& $get 'rencontre-salle'; $a=& $get 'rencontre-arbitres'; $eq=$s.equipement
          $infos[$m.id]=[ordered]@{
            salle= if($eq){ (($eq.libelle) -replace '\s+',' ').Trim() } else { '' }
            adresse= if($eq){ ((("$($eq.rue), $($eq.codePostal) $($eq.ville)") -replace '\s+',' ').Trim(' ',',')) } else { '' }
            lat= if($eq){ $eq.latitude } else { '' }; lng= if($eq){ $eq.longitude } else { '' }
            arbitres=@($a.arbitres | Where-Object { $_ })
          }
          Start-Sleep -Milliseconds 800
        } catch { Write-Warning "  infos coupe $($m.id) : $_" }
      }
      $coupe = [ordered]@{ nom=$CC.nom; libelle="$($comp.libelle)"; url="https://www.ffhandball.fr/competitions/saison-2026-2027-22/departemental/$slug/"; matchs=@($cm | Sort-Object { "$($_.date)$($_.jour)" }) }
      Write-Host "  $($CC.nom) : $($cm.Count) match(s) de Lezay"
    }
  } catch { Write-Warning "  $($CC.nom) : $_" }
  $script:FfhbComp = $savedComp
}
# Matchs de coupe connus avant leur publication par le comité (donnés par le coach).
# Dès que la FFHandball publie un match de Lezay le même jour, c'est lui qui est gardé (score, feuille, arbitres).
# Salle : laisser vide pour la salle habituelle de l'équipe. Tour : laisser vide s'il n'est pas connu.
$COUPE_MANUELLE = @{
  '4' = @(
    @{ id='man-u13-20261212'; tour=''; date='2026-12-12T11:30:00+01:00'; domicile=$true; adv='CELLES SUR BELLE'
       salle='GYMNASE DE LEZAY'; adresse='ROUTE DE MELLE, 79120 LEZAY'; lat='46.26256'; lng='-0.01275' }
  )
}
foreach($mm in @($COUPE_MANUELLE[$Equipe] | Where-Object { $_ })){
  $jour = $mm.date.Substring(0,10)
  if($coupe -and @($coupe.matchs | Where-Object { "$($_.date)$($_.jour)".Contains($jour) }).Count){ Write-Host "  coupe ($jour) : publiée par la FFHandball, saisie manuelle ignorée"; continue }
  # Adversaire : équipe de la poule si son nom correspond (logo et fiche), sinon équipe de coupe simple
  $advT = $teams.Values | Where-Object { (Normalize $_.nom) -like "*$($mm.adv)*" } | Select-Object -First 1
  if($advT){ $advId = $advT.id; $advNom = $advT.nom }
  else { $advId = "c$($mm.id)"; $advNom = $mm.adv; if(-not $coupeEquipes.Contains($advId)){ $coupeEquipes[$advId] = [ordered]@{ id=$advId; nom=$advNom; logo='' } } }
  $favNom = $teams[$favId].nom
  if(-not $coupe){ $coupe = [ordered]@{ nom=$CC.nom; libelle=''; url=''; matchs=@() } }
  $coupe.matchs = @(@($coupe.matchs) + [ordered]@{ id=$mm.id; coupe=$true; manuel=$true; tour=$mm.tour; jour=$jour; date=$mm.date
    dom= if($mm.domicile){ $favId } else { $advId }; ext= if($mm.domicile){ $advId } else { $favId }
    domNom= if($mm.domicile){ $favNom } else { $advNom }; extNom= if($mm.domicile){ $advNom } else { $favNom }
    sd=$null; se=$null; sdMT=$null; seMT=$null; forfait=$false; pdf=''; code=$null; url='' } | Sort-Object { "$($_.date)$($_.jour)" })
  if($mm.salle){ $infos[$mm.id] = [ordered]@{ salle=$mm.salle; adresse=$mm.adresse; lat=$mm.lat; lng=$mm.lng; arbitres=@() } }
  Write-Host "  coupe ($jour) : match saisi par le coach ajouté ($(if($mm.tour){$mm.tour}else{'tour ?'}), $(if($mm.domicile){'vs'}else{'à'}) $advNom)"
}

# Évaluation des arbitres désignés sur les matchs de Lezay
# En mode rapide, arbitres et vidéos sont repris du dernier passage (les passages de 10h et 20h les recalculent)
$refData=$null; $videos=@()
if($Rapide -and $oldData){
  $refData=$oldData.arbitres; $videos=@($oldData.videos | Where-Object { $_ })
  Write-Host "  arbitres et videos : repris du dernier passage (mode rapide)"
} else {
  try { . (Join-Path $Root 'Referees.ps1') } catch { Write-Warning "  arbitres : $_" }
  # Vidéos des matchs (playlist YouTube)
  try { . (Join-Path $Root 'Videos.ps1') } catch { Write-Warning "  videos : $_" }
}

# Le cache des salles est commun aux deux équipes : on ne garde que les équipes de cette poule
$sallesPoule=[ordered]@{}; foreach($tid in ($teams.Keys | Sort-Object)){ if($salles.ContainsKey($tid)){ $sallesPoule[$tid]=$salles[$tid] } }
$data=[ordered]@{
  format=[ordered]@{ periodes=$NPER; min=[int]($PERS/60); tranche=[int]($TRS/60) }
  videos=@($videos)
  arbitres=$refData
  infos=$infos
  salles=$sallesPoule
  journees=@($journees | ForEach-Object { [ordered]@{ j=[int]$_.journee_numero; debut=$_.date_debut; fin=$_.date_fin } })
  maj=(Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
  equipe=$Equipe
  competition=$CFG.label
  competitionCourte=$CFG.court
  ligue='Ligue Nouvelle-Aquitaine'
  equipeFavorite=($teams.Values | Where-Object { $_.nom -like '*LEZAY*' } | Select-Object -First 1).id
  equipes=@($teams.Values | Sort-Object { $_.place })
  matchs=@($allMatches)
  coupe=$coupe
  coupeEquipes=@($coupeEquipes.Values)
}
# Logos : téléchargés localement (l'appli publiée ne peut pas charger d'images externes)
$site=Join-Path $Root 'site'; $logoDir=Join-Path $site 'logos'; New-Item -ItemType Directory -Force $logoDir | Out-Null
foreach($T in @($data.equipes) + @($data.coupeEquipes)){
  if($T.logo){
    $fn=Split-Path $T.logo -Leaf; $dst=Join-Path $logoDir $fn
    if(-not (Test-Path $dst)){ Invoke-Http $T.logo $dst; Start-Sleep -Milliseconds 500 }
    $T.logo = if((Test-Path $dst) -and (Get-Item $dst).Length -gt 200){ "logos/$fn" } else { '' }
  }
}
$json=$data | ConvertTo-Json -Depth 10 -Compress
[IO.File]::WriteAllText((Join-Path $site $CFG.out), $json, (New-Object Text.UTF8Encoding($false)))
Write-Host "OK : $($played.Count) matchs joues, $($parsed.Count) feuilles analysees -> site\$($CFG.out)"
