# NEON VAULT - запуск сайта на чистом ПК.
#
# Скрипт вызывается платой Digispark: она "печатает" в окно "Выполнить"
# короткую команду PowerShell, которая скачивает этот файл и запускает его.
# Сама плата ничего не хранит и ничего не устанавливает.
#
# Что делает скрипт:
#   1) если сайт уже работает - открывает браузер и выходит;
#   2) не даёт запуститься дважды (плата делает две попытки ввода);
#   3) скачивает исходники с GitHub в Downloads\NEON-VAULT;
#   4) поднимает локальный сервер и открывает страницу в браузере.

$ErrorActionPreference = 'Stop'

$repoZip = 'https://github.com/chilopek/neon-vault/archive/refs/heads/main.zip'
$dest    = Join-Path $env:USERPROFILE 'Downloads\NEON-VAULT'
$work    = Join-Path $env:TEMP 'neonvault_setup'
$zip     = Join-Path $env:TEMP 'neonvault.zip'
$index   = Join-Path $dest 'index.html'
$lock    = Join-Path $env:TEMP 'neonvault.lock'

# Защита от двойного запуска: плата вводит команду дважды
# (вторая попытка идёт после смены раскладки). Повтор молча выходит.
if (Test-Path $lock) {
    $age = ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalSeconds
    if ($age -lt 90) { return }
}
Set-Content -Path $lock -Value (Get-Date -Format 'o') -Encoding ASCII

# Сайт уже запущен (порт 8765 занят) - открываем браузер и выходим.
# Проверка через bind: это мгновенно, в отличие от connect к закрытым портам.
$busy = $false
try {
    $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 8765)
    $probe.Start()
    $probe.Stop()
} catch { $busy = $true }
if ($busy) {
    Start-Process 'http://127.0.0.1:8765/'
    return
}

# Скачиваем/обновляем исходники с GitHub.
$ok = $false
try {
    Remove-Item $work, $zip -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    Invoke-WebRequest -Uri $repoZip -OutFile $zip -UseBasicParsing -TimeoutSec 30
    Expand-Archive -Path $zip -DestinationPath $work -Force
    $found = Get-ChildItem $work -Recurse -Filter 'index.html' | Select-Object -First 1
    if ($found) {
        $src = $found.Directory.FullName
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue }
        New-Item -ItemType Directory -Path $dest -Force | Out-Null
        Copy-Item (Join-Path $src '*') $dest -Recurse -Force
        $ok = $true
    }
} catch { }

# Нет ни скачанного, ни локального - выходим.
if (-not $ok -and -not (Test-Path $index)) { return }

# Поднимаем сервер (он сам откроет браузер).
# Запускаем server.ps1 напрямую: без cmd-обёртки и без пауз,
# и с рабочим каталогом вне папки сайта - тогда папку можно удалять,
# даже когда сервер работает.
Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
    -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $dest 'server.ps1')) `
    -WorkingDirectory $env:TEMP -WindowStyle Hidden
