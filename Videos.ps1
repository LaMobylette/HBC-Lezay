# Vidéos des matchs de Lezay : lues sur la playlist YouTube (vidéos non répertoriées).
# Le flux RSS ignore les vidéos non répertoriées : on lit donc la page HTML de la playlist.
# Le titre doit contenir "J" + numéro de journée (ex. "J8 Vs Cauderan").
$PLAYLIST_ID = $CFG.playlist   # réglé par équipe dans Update.ps1 (vide = pas de playlist)
$videos = @()
if($PLAYLIST_ID){ try {
  $tmp = Join-Path $env:TEMP 'hbc-playlist.html'
  curl.exe -s -L -H "Accept-Language: fr-FR" -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36" -o $tmp "https://www.youtube.com/playlist?list=$PLAYLIST_ID"
  $h = [IO.File]::ReadAllText($tmp, [Text.Encoding]::UTF8)
  $vidDir = Join-Path $Root 'site\videos'; New-Item -ItemType Directory -Force $vidDir | Out-Null
  $seen = @{}
  foreach($m in [regex]::Matches($h, '"lockupMetadataViewModel":\{"title":\{"content":"((?:[^"\\]|\\.)*)"')){
    $title = [regex]::Unescape($m.Groups[1].Value)
    $before = $h.Substring([Math]::Max(0, $m.Index - 4000), [Math]::Min(4000, $m.Index))
    $ids = [regex]::Matches($before, '"videoId":"([\w-]{11})"')
    if($ids.Count -eq 0){ continue }
    $id = $ids[$ids.Count-1].Groups[1].Value
    if($seen[$id]){ continue }; $seen[$id] = 1
    $jm = [regex]::Match($title, '(?i)\bJ(?:ourn[ée]e)?\s*(\d{1,2})\b')
    if(-not $jm.Success){ Write-Warning "  video sans numero de journee : $title"; continue }
    $thumb = Join-Path $vidDir "$id.jpg"
    if(-not (Test-Path $thumb)){ curl.exe -s -o $thumb "https://i.ytimg.com/vi/$id/hqdefault.jpg" }
    $videos += [ordered]@{ j=[int]$jm.Groups[1].Value; id=$id; titre=$title; img=$(if((Test-Path $thumb) -and (Get-Item $thumb).Length -gt 1000){ "videos/$id.jpg" } else { '' }) }
  }
  Write-Host "  videos : $($videos.Count) trouvee(s) dans la playlist"
} catch { Write-Warning "  videos : $_" } } else { Write-Host "  videos : pas de playlist pour cette equipe" }
