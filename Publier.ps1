# Publie les modifications de l'appli sur GitHub (commit + push), sans ouvrir GitHub Desktop.
# GitHub Actions remet ensuite le site en ligne tout seul.
#
# Utilisation (dans PowerShell, depuis ce dossier) :
#   .\Publier.ps1                         -> message automatique avec la date
#   .\Publier.ps1 "Couleurs plus lisibles" -> message choisi
#
# Étapes : récupère d'abord les dernières mises à jour automatiques (données du robot),
# puis enregistre tes changements et les envoie. Les fichiers listés dans .gitignore
# (dont firestore-coach.rules avec l'e-mail du coach) ne sont jamais envoyés.
param([string]$Message)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

# Git : celui du PATH s'il existe, sinon celui livré avec GitHub Desktop (la version la plus récente)
$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $git) {
  $git = Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop" -Directory -Filter 'app-*' -ErrorAction SilentlyContinue |
    Sort-Object { [version]($_.Name -replace '^app-', '') } -Descending |
    ForEach-Object { Join-Path $_.FullName 'resources\app\git\cmd\git.exe' } |
    Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $git) { Write-Host "Git introuvable : installe GitHub Desktop ou Git pour Windows." -ForegroundColor Red; exit 1 }

function Invoke-Git { & $git @args; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') a échoué (code $LASTEXITCODE)" } }

# Garde-fou : ce fichier contient l'e-mail du coach et ne doit jamais partir sur GitHub
$suivi = & $git ls-files -- firestore-coach.rules
if ($suivi) { Write-Host "STOP : firestore-coach.rules est suivi par Git. Rien n'a été envoyé." -ForegroundColor Red; exit 1 }

Invoke-Git add -A
$changes = & $git status --porcelain
if ($changes) {
  Write-Host "Fichiers modifiés :" -ForegroundColor Cyan
  & $git status --short
  if (-not $Message) { $Message = "Mise à jour de l'appli du $(Get-Date -Format 'dd/MM/yyyy HH:mm')" }
  Invoke-Git commit -q -m $Message
} else {
  Write-Host "Aucune modification locale." -ForegroundColor Yellow
}

Write-Host "Récupération des mises à jour de GitHub..." -ForegroundColor Cyan
Invoke-Git pull --rebase -q origin main

$ahead = & $git rev-list --count origin/main..HEAD
if ([int]$ahead -eq 0) { Write-Host "Rien à envoyer : GitHub est déjà à jour." -ForegroundColor Green; exit 0 }

Write-Host "Envoi sur GitHub ($ahead commit(s))..." -ForegroundColor Cyan
Invoke-Git push -q origin HEAD:main
Write-Host "Publié. Le site sera à jour dans quelques minutes (GitHub Actions)." -ForegroundColor Green
