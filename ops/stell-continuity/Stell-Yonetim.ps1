param([ValidateSet("Durum","Esitle","Oku")]$Islem="Durum")
$ErrorActionPreference='Stop'
$r=Join-Path $env:LOCALAPPDATA 'StellCodex\Replica17'
$n='Stell-Neon-Local-Daily'
$t=Get-ScheduledTask -TaskName $n
$i=Get-ScheduledTaskInfo -TaskName $n
$m=@(Get-Content "$r\sync.json" -Raw | ConvertFrom-Json)[0]
if($m.db -notmatch '^stell_copy_[a-f0-9]{12}$'){throw 'Gecersiz kopya'}
$age=([DateTimeOffset]::UtcNow-[DateTimeOffset]$m.utc).TotalHours
[pscustomobject]@{Gorev=$t.State;SonKod=$i.LastTaskResult;Sonraki=$i.NextRunTime;Kopya=$m.db;Tablo=$m.tables;Satir=$m.rows;YasSaat=[math]::Round($age,1)} | Format-List
if($age -gt 30){Write-Warning 'Son kopya 30 saatten eski.'}
if($Islem -eq 'Durum'){return}
if($t.State -ne 'Ready' -or (Test-Path "$r\data\postmaster.pid")){throw 'Gorev veya yerel veritabani mesgul.'}
if($Islem -eq 'Esitle'){Start-ScheduledTask -TaskName $n;Write-Output 'Esitleme baslatildi. Sonucu Durum ile izleyin.';return}
$bin="$r\pgsql\bin"
& "$bin\pg_ctl.exe" -D "$r\data" -l "$r\postgres.log" -w start
if($LASTEXITCODE){throw 'Yerel PostgreSQL baslatilamadi'}
try {
 $env:PGPASSWORD=[Net.NetworkCredential]::new('',(Get-Content "$r\local.dpapi" | ConvertTo-SecureString)).Password
 & "$bin\psql.exe" -X -w -h 127.0.0.1 -p 56471 -U stelllocal -d $m.db -c 'SELECT schemaname,tablename FROM pg_tables WHERE schemaname=''public'' ORDER BY tablename;'
 if($LASTEXITCODE){throw 'Kopya okunamadi'}
} finally {
 Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
 & "$bin\pg_ctl.exe" -D "$r\data" -m fast -w stop
}
