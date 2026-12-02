# Extraction de texte positionnÃ© depuis une feuille de match FDME (PDF AES-256, mot de passe vide)
# Usage : . .\PdfText.ps1 ; $lines = Get-PdfLines 'fichier.pdf'   -> tableau de lignes "cellule | cellule | ..."
$script:latin = [Text.Encoding]::GetEncoding(28591)
$script:w1252 = [Text.Encoding]::GetEncoding(1252)

function Convert-HexToBytes($h){ $h=$h -replace '\s',''; if($h.Length % 2){$h+='0'}; $b=New-Object byte[] ($h.Length/2); for($i=0;$i -lt $b.Length;$i++){$b[$i]=[Convert]::ToByte($h.Substring($i*2,2),16)}; ,$b }
function Convert-PdfLiteral($s){
  $out=New-Object System.Collections.Generic.List[byte]; $i=0
  while($i -lt $s.Length){ $c=$s[$i]
    if($c -eq '\'){ $i++; $n=$s[$i]
      switch -CaseSensitive ($n){ 'n'{$out.Add(10)} 'r'{$out.Add(13)} 't'{$out.Add(9)} 'b'{$out.Add(8)} 'f'{$out.Add(12)} "`r"{ if($s[$i+1] -eq "`n"){$i++} } "`n"{}
        default { if($n -match '[0-7]'){ $o="$n"; while($o.Length -lt 3 -and $s[$i+1] -match '[0-7]'){ $i++; $o+=$s[$i] }; $out.Add([byte]([Convert]::ToInt32($o,8) -band 255)) } else { $out.Add([byte][char]$n) } } }
    } else { $out.Add([byte][char]$c) }
    $i++ }
  ,$out.ToArray() }

# Clé intermédiaire pour le chiffrement AES-256 révision 6 (ISO 32000-2, algorithme 2.B), mot de passe vide
function Get-R6Hash([byte[]]$salt){
  $K=[Security.Cryptography.SHA256]::Create().ComputeHash($salt)
  $round=0
  while($true){
    $one=$K                                   # mot de passe vide, pas de données utilisateur
    $K1=New-Object byte[] ($one.Length*64)
    for($i=0;$i -lt 64;$i++){ [Array]::Copy($one,0,$K1,$i*$one.Length,$one.Length) }
    $a=[Security.Cryptography.Aes]::Create(); $a.KeySize=128; $a.Mode='CBC'; $a.Padding='None'
    $a.Key=$K[0..15]; $a.IV=$K[16..31]
    $E=$a.CreateEncryptor().TransformFinalBlock($K1,0,$K1.Length)
    $s=0; for($i=0;$i -lt 16;$i++){ $s+=$E[$i] }
    switch($s % 3){
      0 { $K=[Security.Cryptography.SHA256]::Create().ComputeHash($E) }
      1 { $K=[Security.Cryptography.SHA384]::Create().ComputeHash($E) }
      2 { $K=[Security.Cryptography.SHA512]::Create().ComputeHash($E) }
    }
    $round++
    if($round -ge 64 -and $E[$E.Length-1] -le ($round-32)){ break }
  }
  ,([byte[]]$K[0..31])
}

function Get-PdfStreams([string]$Pdf){
  $bytes=[IO.File]::ReadAllBytes($Pdf); $raw=$script:latin.GetString($bytes)
  $fileKey=$null
  $encIdx=$raw.IndexOf('/Filter /Standard')
  if($encIdx -ge 0){
    $encObj=$raw.Substring($encIdx,[Math]::Min(2000,$raw.Length-$encIdx))
    $get={ param($name)
      $m=[regex]::Match($encObj,"/$name\s*<([0-9a-fA-F\s]+)>"); if($m.Success){ return ,(Convert-HexToBytes $m.Groups[1].Value) }
      $p=[regex]::Match($encObj,"/$name\s*\(").Index; $st=$encObj.IndexOf('(',$p)+1; $depth=1; $j=$st
      while($depth -gt 0){ $ch=$encObj[$j]; if($ch -eq '\'){$j+=2;continue}; if($ch -eq '('){$depth++}elseif($ch -eq ')'){$depth--}; $j++ }
      ,(Convert-PdfLiteral $encObj.Substring($st,$j-$st-1)) }
    $U=& $get 'U'; $UE=& $get 'UE'
    $sha=[Security.Cryptography.SHA256]::Create(); $ik=$sha.ComputeHash([byte[]]$U[40..47])
    if($encObj -match '/R\s*6\b'){ $ik=Get-R6Hash ([byte[]]$U[40..47]) }
    $aes=[Security.Cryptography.Aes]::Create(); $aes.KeySize=256; $aes.Mode='CBC'; $aes.Padding='None'; $aes.Key=$ik; $aes.IV=(New-Object byte[] 16)
    $fileKey=$aes.CreateDecryptor().TransformFinalBlock($UE,0,32)
  }
  $rx=[regex]'(?s)(\d+) 0 obj\s*<<((?:(?!endobj).)*?)>>\s*stream\r?\n'
  $res=@{}
  foreach($m in $rx.Matches($raw)){
    $dict=$m.Groups[2].Value
    if($dict -match '/Subtype\s*/Image'){ continue }
    $len=[int]([regex]::Match($dict,'/Length (\d+)').Groups[1].Value)
    $data=New-Object byte[] $len; [Array]::Copy($bytes,$m.Index+$m.Length,$data,0,$len)
    if($fileKey){
      if($data.Length -lt 32){ continue }
      $a=[Security.Cryptography.Aes]::Create(); $a.KeySize=256; $a.Mode='CBC'; $a.Padding='PKCS7'; $a.Key=$fileKey; $a.IV=$data[0..15]
      try { $data=$a.CreateDecryptor().TransformFinalBlock($data,16,$data.Length-16) } catch { continue }
    }
    if($dict -match 'FlateDecode'){
      $ms=New-Object IO.MemoryStream(,$data); [void]$ms.ReadByte(); [void]$ms.ReadByte()
      $ds=New-Object IO.Compression.DeflateStream($ms,[IO.Compression.CompressionMode]::Decompress); $o=New-Object IO.MemoryStream
      try { $ds.CopyTo($o) } catch {}; $data=$o.ToArray()
    }
    $res[[int]$m.Groups[1].Value]=@{ dict=$dict; text=$script:latin.GetString($data) }
  }
  @{ raw=$raw; streams=$res }
}

function Get-PdfLines([string]$Pdf){
  $p=Get-PdfStreams $Pdf
  # Ordre des pages : /Kids de l'objet Pages, contenu = /Contents N
  $kids=[regex]::Match($p.raw,'/Type /Pages[^>]*?/Kids \[([^\]]+)\]').Groups[1].Value
  if(-not $kids){
    # Autre ordre des clés (/Kids avant /Type /Pages), fréquent sur les feuilles de la saison 2025-2026
    foreach($dm in [regex]::Matches($p.raw,'(?s)<<((?:(?!<<|>>).)*?)>>')){
      $dd=$dm.Groups[1].Value
      if($dd -match '/Type\s*/Pages\b' -and $dd -match '/Kids\s*\[([^\]]+)\]'){ $kids=$Matches[1]; break }
    }
  }
  $pageIds=[regex]::Matches($kids,'(\d+) 0 R') | % { [int]$_.Groups[1].Value }
  $all=New-Object System.Collections.Generic.List[string]
  $pn=0
  foreach($pgId in $pageIds){
    $pn++
    $pm=[regex]::Match($p.raw,"(?s)\b$pgId 0 obj\s*<<.*?/Contents (\d+) 0 R")
    $cid=[int]$pm.Groups[1].Value
    if(-not $p.streams.ContainsKey($cid)){ continue }
    $content=$p.streams[$cid].text
    $items=New-Object System.Collections.Generic.List[object]
    $ctm=@(1.0,0.0,0.0,1.0,0.0,0.0); $stack=New-Object System.Collections.Stack
    $tm=@(1.0,0.0,0.0,1.0,0.0,0.0); $fs=6
    $ops=[regex]::Matches($content,'(?m)^(.*?)\s*\b(q|Q|cm|Tm|Tf|TJ|Tj)\s*$')
    foreach($op in $ops){
      $args_=$op.Groups[1].Value; $o=$op.Groups[2].Value
      switch -CaseSensitive ($o){
        'q' { $stack.Push($ctm.Clone()) }
        'Q' { if($stack.Count){ $ctm=$stack.Pop() } }
        'cm' { $n=($args_.Trim() -split '\s+') | % {[double]::Parse($_,[Globalization.CultureInfo]::InvariantCulture)}
               $a=$ctm; $ctm=@(($n[0]*$a[0]+$n[1]*$a[2]),($n[0]*$a[1]+$n[1]*$a[3]),($n[2]*$a[0]+$n[3]*$a[2]),($n[2]*$a[1]+$n[3]*$a[3]),($n[4]*$a[0]+$n[5]*$a[2]+$a[4]),($n[4]*$a[1]+$n[5]*$a[3]+$a[5])) }
        'Tm' { $tm=($args_.Trim() -split '\s+') | % {[double]::Parse($_,[Globalization.CultureInfo]::InvariantCulture)} }
        'Tf' { $fs=[double]::Parse(($args_.Trim() -split '\s+')[-1],[Globalization.CultureInfo]::InvariantCulture) }
        default {
          $sb=New-Object Text.StringBuilder
          foreach($hm in [regex]::Matches($args_,'<([0-9a-fA-F]*)>|\(((?:\\.|[^\\)])*)\)')){
            if($hm.Groups[1].Success){ $bb=Convert-HexToBytes $hm.Groups[1].Value } else { $bb=Convert-PdfLiteral $hm.Groups[2].Value }
            [void]$sb.Append($script:w1252.GetString($bb)) }
          $t=$sb.ToString()
          if($t.Trim()){
            $x=$tm[4]*$ctm[0]+$tm[5]*$ctm[2]+$ctm[4]; $y=$tm[4]*$ctm[1]+$tm[5]*$ctm[3]+$ctm[5]
            $items.Add([pscustomobject]@{x=[Math]::Round($x,1); y=[Math]::Round($y,1); t=$t.Trim()}) }
        }
      }
    }
    # Regroupe par ligne (tolÃ©rance 2 pt)
    $sorted=$items | Sort-Object @{e={-$_.y}}, x
    $rows=New-Object System.Collections.Generic.List[object]; $cur=$null; $cy=$null
    foreach($it in $sorted){
      if($cur -eq $null -or [Math]::Abs($it.y-$cy) -gt 2.5){ if($cur){$rows.Add($cur)}; $cur=New-Object System.Collections.Generic.List[object]; $cy=$it.y }
      $cur.Add($it) }
    if($cur){$rows.Add($cur)}
    $all.Add("##PAGE $pn")
    foreach($r in $rows){ $all.Add((($r | Sort-Object x | % { $_.t }) -join ' | ')) }
  }
  ,$all.ToArray()
}

