# NEON VAULT - запуск сайта на чистом ПК.
#
# Скрипт вызывается платой Digispark: она "печатает" в окно "Выполнить"
# короткую команду PowerShell, которая скачивает этот файл и запускает его.
# Сама плата ничего не хранит и ничего не устанавливает.
#
# Что делает скрипт:
#   1) не даёт запуститься дважды (плата делает две попытки ввода);
#   2) если сайт уже работает - открывает браузер и выходит;
#   3) если сервер висит, но страницу не отдаёт - гасит его;
#   4) скачивает исходники с GitHub в Downloads\NEON-VAULT;
#   5) поднимает локальный сервер, ждёт ответа и открывает страницу.
#
# Ход работы пишется в %TEMP%\neonvault-boot.log.

$ErrorActionPreference = 'Stop'

$repoZip = 'https://github.com/chilopek/neon-vault/archive/refs/heads/main.zip'
$dest    = Join-Path $env:USERPROFILE 'Downloads\NEON-VAULT'
$work    = Join-Path $env:TEMP 'neonvault_setup'
$zip     = Join-Path $env:TEMP 'neonvault.zip'
$index   = Join-Path $dest 'index.html'
$lock    = Join-Path $env:TEMP 'neonvault.lock'
$log     = Join-Path $env:TEMP 'neonvault-boot.log'

function Write-Log($message) {
    try { Add-Content -Path $log -Value ('{0:HH:mm:ss}  {1}' -f (Get-Date), $message) -Encoding UTF8 } catch { }
}

# Защита от двойного запуска: плата вводит команду дважды
# (вторая попытка идёт после смены раскладки). Повтор молча выходит.
if (Test-Path $lock) {
    $age = ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalSeconds
    if ($age -lt 90) { return }
}
Set-Content -Path $lock -Value (Get-Date -Format 'o') -Encoding ASCII

Write-Log '--- start ---'

# Порт занят? Проверка через bind: мгновенно (обращение к закрытому порту
# на loopback идёт ~2 с из-за проверки прокси, bind - микросекунды).
function Test-PortBusy($port) {
    try {
        $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
        $probe.Start()
        $probe.Stop()
        return $false
    } catch { return $true }
}

# Сайт реально отвечает? Вызывать только для заведомо занятых портов.
function Test-SiteUp($port) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 5
        return ($r.StatusCode -eq 200 -and $r.RawContentLength -gt 0)
    } catch { return $false }
}

function Get-BusyPorts {
    return @(8765..8784 | Where-Object { Test-PortBusy $_ })
}

function Get-PortPids($port) {
    $result = @()
    try {
        $result = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop |
                        Select-Object -ExpandProperty OwningProcess -Unique)
    } catch { }
    if (-not $result.Count) {
        $result = @(netstat -ano | Select-String ":$port\s" | Select-String 'LISTENING' |
                        ForEach-Object { ($_.Line -split '\s+')[-1] } | Select-Object -Unique)
    }
    return @($result | Where-Object { $_ -and $_ -ne $PID })
}

# 1) Если какой-то из занятых портов уже отдаёт сайт - просто открываем его.
$busyPorts = Get-BusyPorts
foreach ($port in $busyPorts) {
    if (Test-SiteUp $port) {
        Write-Log "site already running on $port"
        Start-Process "http://127.0.0.1:$port/"
        return
    }
}

# 2) Порт занят, но страница не открывается - это зависший сервер
#    (например, его папку удалили). Гасим его и разворачиваем сайт заново.
foreach ($port in $busyPorts) {
    foreach ($procId in (Get-PortPids $port)) {
        Write-Log "stale listener on $port (pid $procId) - killing"
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
}
Start-Sleep -Milliseconds 500

# 3) Скачиваем/обновляем исходники с GitHub.
$ok = $false
try {
    Remove-Item $work, $zip -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    Invoke-WebRequest -Uri $repoZip -OutFile $zip -UseBasicParsing -TimeoutSec 45
    Expand-Archive -Path $zip -DestinationPath $work -Force
    $found = Get-ChildItem $work -Recurse -Filter 'index.html' | Select-Object -First 1
    if ($found) {
        $src = $found.Directory.FullName
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue }
        New-Item -ItemType Directory -Path $dest -Force | Out-Null
        Copy-Item (Join-Path $src '*') $dest -Recurse -Force
        $ok = $true
        Write-Log "sources downloaded to $dest"
    }
} catch {
    Write-Log ('download failed: ' + $_.Exception.Message)
}

# Нет ни скачанного, ни локального - выходим.
if (-not $ok -and -not (Test-Path $index)) {
    Write-Log 'no sources and no local copy - abort'
    return
}
if (-not $ok) { Write-Log 'download failed, using existing local copy' }

# 4) Поднимаем сервер. Запускаем server.ps1 напрямую: без cmd-обёртки
#    и без пауз, рабочий каталог вне папки сайта - тогда папку можно
#    удалять, даже когда сервер работает. Браузер сервер откроет сам.
try {
    Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
        -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $dest 'server.ps1'),'-NoBrowser') `
        -WorkingDirectory $env:TEMP -WindowStyle Hidden
} catch {
    Write-Log ('server start failed: ' + $_.Exception.Message)
    return
}

# 5) Ждём, пока страница начнёт отдаваться, и открываем браузер.
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 150
    foreach ($port in (Get-BusyPorts)) {
        if (Test-SiteUp $port) {
            Write-Log "server up on $port"
            Start-Process "http://127.0.0.1:$port/"
            return
        }
    }
}
Write-Log 'server did not answer in 9s'
