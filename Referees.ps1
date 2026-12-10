# Évaluation des arbitres désignés sur les matchs de Lezay
# Dot-sourcé par Update.ps1 après le calcul de $allMatches et $favId. Produit $refData.
# - Retrouve les matchs de chaque arbitre dans les compétitions régionales de la Ligue Nouvelle-Aquitaine
# - Compte cartons jaunes, 2 min, rouges et bleus sur ses 10 derniers matchs (feuilles de match)
# - Compare à la moyenne de l'Excellence Régionale Masculine (toutes poules)

$refCache = Join-Path $cache 'arbitres'; New-Item -ItemType Directory -Force $refCache | Out-Null
$saveComp = $script:FfhbComp.Clone()

# Compétitions régionales de la ligue (saison 2026-2027). À mettre à jour à chaque nouvelle saison.
# Compétitions régionales de la saison en cours (22). On garde les 5 derniers matchs de chaque arbitre.
# La liste (saison, type, compétition) vient des réglages de l'équipe dans Update.ps1 ($CFG.refComps).
$refComps = $CFG.refComps
$REF_N = 5
$today = (Get-Date).Date
$runStart = $null; if($env:MAJ_DEBUT){ $tmpD=[datetime]::MinValue; if([datetime]::TryParse($env:MAJ_DEBUT,[ref]$tmpD)){ $runStart=$tmpD } }

function Get-RefPoules([string]$saison,[string]$type,[string]$comp){
  $f = Join-Path $refCache "poules-$comp.json"
  if(Test-Path $f){ return (Get-Content $f -Raw -Encoding utf8 | ConvertFrom-Json) }
  $script:FfhbComp.saison=$saison; $script:FfhbComp.type=$type; $script:FfhbComp.comp=$comp; $script:FfhbComp.poule=''
  $b = Get-FfhbBlock 'competitions---poule-selector'
  $x = @($b) | Where-Object { $_.poules } | Select-Object -First 1
  $res = @($x.poules | ForEach-Object { [ordered]@{ id=$_.ext_pouleId; libelle=$_.libelle; journees=($_.journees | ConvertFrom-Json) } })
  ($res | ConvertTo-Json -Depth 5) | Out-File $f -Encoding utf8
  $res
}

# 1. Base des matchs arbitrés (avec identifiants des arbitres)
# Étape a : liste des journées à lire (cache) ou à télécharger ; étape b : téléchargements en parallèle ; étape c : lecture.
$refMatches = New-Object System.Collections.Generic.List[object]
$todo = New-Object System.Collections.Generic.List[object]
foreach($rc in $refComps){
  $saison=$rc[0]; $ctype=$rc[1]; $comp=$rc[2]
  try { $poules = @(Get-RefPoules $saison $ctype $comp) } catch { Write-Warning "  poules $comp : $_"; continue }
  foreach($p in $poules){
    $jl = if($p.journees.value){ @($p.journees.value) } else { @($p.journees) }   # ConvertTo-Json (PS 5.1) peut emballer le tableau dans {value,Count}
    foreach($j in $jl){
      if(-not $j.journee_numero){ continue }
      $fin=[datetime]::MinValue; $raw="$($j.date_fin)"; if(-not $raw){ $raw="$($j.date_debut)" }
      if(-not [datetime]::TryParse(($raw -replace 'T.*$',''),[ref]$fin)){ if($saison -eq '22'){ continue } else { $fin=$today.AddYears(-1) } }
      if($fin -gt $today){ continue }
      $f = Join-Path $refCache "rl-$($p.id)-$($j.journee_numero).json"
      $frozen = $fin -lt $today.AddDays(-10)        # journée ancienne : on garde le cache
      # Déjà téléchargée pendant ce passage par une autre équipe (MAJ_DEBUT fixé par le workflow) : on la réutilise
      $fresh = $runStart -and (Test-Path $f) -and ((Get-Item $f).LastWriteTime -ge $runStart)
      $todo.Add([pscustomobject]@{ f=$f; dl=-not ((Test-Path $f) -and ($frozen -or $fresh)); ko=$false; comp=$comp; plib=$p.libelle; poule=$p.id; jn=$j.journee_numero
        c=@{ saison=$saison; type=$ctype; comp=$comp; poule="$($p.id)" } })
    }
  }
}
$dl = @($todo | Where-Object { $_.dl })
if($dl.Count){
  Write-Host "  arbitres : $($dl.Count) journée(s) récente(s) à relire"
  $blks = Get-FfhbBlocks @($dl | ForEach-Object { @{ block='competitions---rencontre-list'; extra=@{ numero_journee="$($_.jn)" }; comp=$_.c } })
  for($i=0; $i -lt $dl.Count; $i++){
    try {
      if($blks[$i] -eq $null){ throw 'bloc illisible' }   # comme avant : journée ignorée, l'ancienne copie n'est pas utilisée
      $rl = @($blks[$i].rencontres | ForEach-Object { [ordered]@{ id=$_.ext_rencontreId; date=$_.date; code=$_.fdmCode; dom=$_.equipe1Libelle; ext=$_.equipe2Libelle; sd=$_.equipe1Score; se=$_.equipe2Score; a1=$_.arbitre1Id; a2=$_.arbitre2Id; n1=$_.arbitre1; n2=$_.arbitre2 } })
      ($rl | ConvertTo-Json -Depth 4) | Out-File $dl[$i].f -Encoding utf8
    } catch { Write-Warning "  $($dl[$i].comp) $($dl[$i].poule) J$($dl[$i].jn) : $_"; $dl[$i].ko = $true }
  }
}
foreach($t in $todo){
  if($t.ko -or -not (Test-Path $t.f)){ continue }
  # Lecture directe du fichier (bien plus rapide que Get-Content sur un millier de fichiers)
  $rl = [IO.File]::ReadAllText($t.f, [Text.Encoding]::UTF8) | ConvertFrom-Json
  foreach($r in @($rl)){ if($r){ $refMatches.Add([pscustomobject]@{ id=$r.id; date=$r.date; code=$r.code; dom=$r.dom; ext=$r.ext; sd=$r.sd; se=$r.se; a1=$r.a1; a2=$r.a2; n1=$r.n1; n2=$r.n2; comp=$t.comp; poule=$t.plib }) } }
}
$script:FfhbComp = $saveComp
Write-Host "  arbitres : $($refMatches.Count) rencontres régionales indexées"

# 2. Comptage des sanctions sur une feuille de match (mis en cache)
$countsFile = Join-Path $refCache 'sanctions.json'
$counts=@{}; if(Test-Path $countsFile){
  # Cache illisible (ex. marques de conflit Git) : on repart de zéro, les feuilles sont recomptées
  try { (Get-Content $countsFile -Raw -Encoding utf8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $counts[$_.Name]=$_.Value } }
  catch { Write-Warning "  sanctions.json illisible, reconstruit"; $counts=@{} } }
function Get-Sanctions([string]$code){
  if($counts.ContainsKey($code)){ return $counts[$code] }
  $pdf = Join-Path $cache "$code.pdf"
  if(-not (Test-Path $pdf)){
    for($t=1;$t -le 4;$t++){
      $st=Save-FdmPdf $code $pdf; if($st -ne 'absent'){ Start-Sleep -Milliseconds 2500 }
      if($st -ne 'erreur'){ break }   # 'absent' (404) : feuille pas publiée, inutile d'insister (revérifiée au passage suivant)
      Start-Sleep -Seconds (15*$t)
    }
    if(-not (Test-Path $pdf)){ return $null }
  }
  try { $lines = Get-PdfLines $pdf } catch { return $null }
  if(@($lines).Count -lt 10){ return $null }      # feuille illisible : on ne compte pas de faux zéros
  $txt = ($lines | Where-Object { $_ -notmatch '^##PAGE 1$' }) -join "`n"
  $page2 = ($txt -split '##PAGE 2',2)[-1]
  $c=[ordered]@{
    avert=([regex]::Matches($page2,'\| Avertissement ')).Count
    deuxMin=([regex]::Matches($page2,'\| 2 \| MN ')).Count
    bleu=([regex]::Matches($page2,'\| Disqualification avec rapport ')).Count
    rouge=([regex]::Matches($page2,'\| Disqualification (?!avec rapport)')).Count
  }
  $counts[$code]=$c
  $c
}

# 3. Moyennes de référence : Excellence Régionale Masculine, toutes poules
# Matchs avec score et feuille ; les forfaits ("FO") n'ont pas de vraie feuille de match
function Test-RefJoue($m){ $m.code -and "$($m.sd)" -ne '' -and "$($m.sd)$($m.se)" -notmatch '[A-Za-z]' }
$erm = @($refMatches | Where-Object { $_.comp -eq $CFG.comp -and (Test-RefJoue $_) })
$tot=[ordered]@{ avert=0; deuxMin=0; rouge=0; bleu=0 }; $nb=0
foreach($m in $erm){ $c=Get-Sanctions $m.code; if($c){ $nb++; foreach($k in @('avert','deuxMin','rouge','bleu')){ $tot[$k]+=$c.$k } } }
$base=[ordered]@{ matchs=$nb; label=$CFG.refLabel; compLabel=$CFG.refCompLabel; scope=$CFG.refScope }
foreach($k in @('avert','deuxMin','rouge','bleu')){ $base[$k]= if($nb){ [Math]::Round($tot[$k]/$nb,2) } else { 0 } }
# Indice de sévérité : jaune 1, 2 min 2, rouge 3, bleu 5 points
function Get-Indice($s){ $s.avert*1 + $s.deuxMin*2 + $s.rouge*3 + $s.bleu*5 }
$base.indice=[Math]::Round((Get-Indice $base),2)
Write-Host "  référence Excellence : $nb matchs, indice $($base.indice)"

# 4. Arbitres désignés sur les matchs à venir de Lezay
$targets=@{}
foreach($m in ($allMatches | Where-Object { $_.sd -eq $null -and ($_.dom -eq $favId -or $_.ext -eq $favId) })){
  foreach($k in @('a1','a2')){ $id=$m[$k]; if($id){ $targets[$id]= if($k -eq 'a1'){$m.n1}else{$m.n2} } }
}
$refs=[ordered]@{}
foreach($rid in $targets.Keys){
  $hist = @($refMatches | Where-Object { ($_.a1 -eq $rid -or $_.a2 -eq $rid) -and (Test-RefJoue $_) } | Sort-Object { [datetime]$_.date } -Descending | Select-Object -First $REF_N)
  $list=New-Object System.Collections.Generic.List[object]; $s=[ordered]@{ avert=0; deuxMin=0; rouge=0; bleu=0 }
  foreach($m in $hist){
    $c=Get-Sanctions $m.code; if(-not $c){ continue }
    foreach($k in @('avert','deuxMin','rouge','bleu')){ $s[$k]+=$c.$k }
    $partner= if($m.a1 -eq $rid){ $m.n2 } else { $m.n1 }
    $list.Add([ordered]@{ date=$m.date; comp=$m.comp; poule=$m.poule; dom=$m.dom; ext=$m.ext; sd=$m.sd; se=$m.se; avert=$c.avert; deuxMin=$c.deuxMin; rouge=$c.rouge; bleu=$c.bleu; binome=$partner; pdf="https://fdm.fdme.ffhandball.fr/$($m.code[0])/$($m.code[1])/$($m.code[2])/$($m.code[3])/$($m.code).pdf" })
  }
  $n=$list.Count; $moy=[ordered]@{}
  foreach($k in @('avert','deuxMin','rouge','bleu')){ $moy[$k]= if($n){ [Math]::Round($s[$k]/$n,2) } else { 0 } }
  $refs[$rid]=[ordered]@{ id=$rid; nom=$targets[$rid]; n=$n; moy=$moy; indice=[Math]::Round((Get-Indice $moy),2); matchs=$list.ToArray() }
}
($counts | ConvertTo-Json -Depth 3) | Out-File $countsFile -Encoding utf8
$refData=[ordered]@{ reference=$base; arbitres=$refs }
Write-Host "  arbitres évalués : $($refs.Count)"
