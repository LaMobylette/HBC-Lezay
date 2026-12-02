# Compare deux data.json sur le fond : ignore la date "maj" et l'ordre des clés et des listes
# (Update.ps1 utilise des tables dont l'ordre varie d'un passage à l'autre).
# Usage : powershell -File Compare-Data.ps1 ancien.json nouveau.json   -> écrit "identique" ou "different"
param([string]$Old, [string]$New)

function ConvertTo-Canon($v){
  if($null -eq $v){ return 'null' }
  if($v -is [string]){ return '"' + $v + '"' }
  if($v -is [bool]){ return "$v".ToLower() }
  if($v -is [ValueType]){ return ([IFormattable]$v).ToString($null, [Globalization.CultureInfo]::InvariantCulture) }
  if($v -is [Collections.IEnumerable]){
    $items = @(foreach($x in $v){ ConvertTo-Canon $x }) | Sort-Object
    return '[' + ($items -join ',') + ']'
  }
  $props = @($v.PSObject.Properties | Where-Object { $_.Name -ne 'maj' } | Sort-Object Name)
  return '{' + (($props | ForEach-Object { '"' + $_.Name + '":' + (ConvertTo-Canon $_.Value) }) -join ',') + '}'
}
function Read-Canon($f){
  if(-not (Test-Path $f) -or (Get-Item $f).Length -eq 0){ return '' }
  ConvertTo-Canon ([IO.File]::ReadAllText($f, [Text.Encoding]::UTF8) | ConvertFrom-Json)
}
if((Read-Canon $Old) -eq (Read-Canon $New)){ 'identique' } else { 'different' }
