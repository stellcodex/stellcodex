param([switch]$Enroll)
$ErrorActionPreference='Stop'
$r=Join-Path $env:LOCALAPPDATA 'StellCodex\Replica17'
Set-Location $r
$env:STELL_NEON_HOST=(Get-Content -Raw neon-host.txt).Trim()
if($env:STELL_NEON_HOST -notmatch '^[a-z0-9.-]+[.]aws[.]neon[.]tech$'){throw 'Invalid Neon host'}
if($Enroll){
 Add-Type -AssemblyName System.Windows.Forms
 $f=New-Object Windows.Forms.Form
 $f.Text='Stell Neon - DPAPI'
 $f.Width=430
 $f.Height=135
 $t=New-Object Windows.Forms.TextBox
 $t.UseSystemPasswordChar=$true
 $t.Dock='Top'
 $b=New-Object Windows.Forms.Button
 $b.Text='Kaydet'
 $b.Dock='Bottom'
 $b.DialogResult='OK'
 $f.Controls.AddRange(@($t,$b))
 $f.AcceptButton=$b
 if($f.ShowDialog() -ne 'OK'){exit 1}
 if(!$t.Text.Contains("@$env:STELL_NEON_HOST/stellcodex")){throw 'Endpoint mismatch'}
 $t.Text | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content source.dpapi
 if([Windows.Forms.Clipboard]::GetText() -eq $t.Text){[Windows.Forms.Clipboard]::Clear()}
 $f.Dispose()
 exit
}
try {
 $env:STELL_LOCAL=[Net.NetworkCredential]::new('',(Get-Content local.dpapi | ConvertTo-SecureString)).Password
 $env:STELL_SOURCE=[Net.NetworkCredential]::new('',(Get-Content source.dpapi | ConvertTo-SecureString)).Password
 Add-Content sync.log "$(Get-Date -Format o) start"
 & "$env:LOCALAPPDATA\Programs\Python\Python314\python.exe" -I "$r\sync.py" --live >> sync.log 2>> sync-error.log
 if($LASTEXITCODE){throw 'Sync failed'}
 Add-Content sync.log "$(Get-Date -Format o) verified"
} finally {Remove-Item Env:STELL_LOCAL,Env:STELL_SOURCE -ErrorAction SilentlyContinue}
