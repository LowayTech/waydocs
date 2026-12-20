# Builds l10n-pt.bin (Brazilian Portuguese) from pt.txt, for the web build: web/build copies it beside the page.
# pt.txt lines are "<index>|<portuguese>"; <index> is the position of the tr("zh","en") pair in the
# extraction below (src, in file order), so regenerate pt.txt's keys only by appending new strings at the end.
# usage: powershell -File tools\l10n-pt\make_bin.ps1 <repo> <out.bin>
param([string]$Repo, [string]$Out)
$ErrorActionPreference = 'Stop'
$skip = 'l10n\\strings|\\cloud\\|\\settings\\sync|agent|\\mobile|phone|selftest|devtools|printing|crash|update|tests?\.rs'
$pairs = [ordered]@{}
Get-ChildItem (Join-Path $Repo 'src') -Recurse -Filter *.rs | Where-Object { $_.FullName -notmatch $skip } | ForEach-Object {
  $c = [IO.File]::ReadAllText($_.FullName)
  foreach($m in [regex]::Matches($c,'tr\("((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"\)')){ $pairs[$m.Groups[1].Value] = $m.Groups[2].Value } }
function Unesc([string]$s){
  $s = [regex]::Replace($s,'\\\r?\n\s*','')
  [regex]::Replace($s,'\\(u\{([0-9a-fA-F]+)\}|.)',{ param($m)
    $c=$m.Groups[1].Value
    if($c.StartsWith('u{')){ [char]::ConvertFromUtf32([Convert]::ToInt32($m.Groups[2].Value,16)) }
    else { switch($c){ 'n'{"`n"} 't'{"`t"} 'r'{"`r"} '0'{"`0"} default{$c} } } })
}
# pt.txt is "<index>|<pt>", the index being the row of the frozen pairs.tsv (the pairs as they were when it was
# translated); the strings are matched to the code's current ones by their Chinese text, so code changes can't shift them.
$frozen = @{}; Get-Content (Join-Path $PSScriptRoot 'pairs.tsv') -Encoding UTF8 | ForEach-Object { $f = $_ -split "`t"; if($f.Count -ge 2){ $frozen[[int]$f[0]] = $f[1] } }
$byZh = @{}
Get-Content (Join-Path $PSScriptRoot 'pt.txt') -Encoding UTF8 | ForEach-Object { $i = $_.IndexOf('|'); if($i -gt 0){ $z = $frozen[[int]$_.Substring(0,$i)]; if($z){ $byZh[(Unesc $z)] = $_.Substring($i+1) } } }
$ms = New-Object IO.MemoryStream; $n = 0
foreach($key in $pairs.Keys){
  $z = Unesc $key
  $p = $byZh[$z]; if(-not $p){ $p = $byZh[$z.Replace('Waydocs','Quiet')] }
  if(-not $p){ continue }
  $k = [Text.Encoding]::UTF8.GetBytes($z); $v = [Text.Encoding]::UTF8.GetBytes((Unesc $p))
  $ms.Write([BitConverter]::GetBytes([uint32]$k.Length),0,4); $ms.Write($k,0,$k.Length)
  $ms.Write([BitConverter]::GetBytes([uint32]$v.Length),0,4); $ms.Write($v,0,$v.Length); $n++ }
[IO.File]::WriteAllBytes($Out,$ms.ToArray()); "wrote $n strings of $($pairs.Count) to $Out"
