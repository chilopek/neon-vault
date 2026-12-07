# NEON VAULT - запуск сайта на чистом ПК.
#
# Скрипт вызывается платой Digispark: она "печатает" в окно "Выполнить"
# короткую команду PowerShell, которая скачивает этот файл и запускает его.
# Сама плата ничего не хранит и ничего не устанавливает.
#
# Что делает скрипт:
#   1) если сайт уже работает - открывает браузер и выходит;
#   2) если сервер висит, но страницу не отдаёт - гасит его;
#   3) скачивает исходники с GitHub в Downloads\NEON-VAULT;
#   4) поднимает локальный сервер, ждёт ответа и открывает страницу.
#
# Плата вводит команду дважды (вторая попытка идёт после смены раскладки).
# Второй запуск не дублирует работу: он ждёт первый и упирается в мьютекс.
# Никаких "мёртвых" пауз: мьютекс отпускается сразу по завершении.
#
# Ход работы пишется в %TEMP%\neonvault-boot.log.

$ErrorActionPreference = 'Stop'

$repoZip = 'https://github.com/chilopek/neon-vault/archive/refs/heads/main.zip'
$dest    = Join-Path $env:USERPROFILE 'Downloads\NEON-VAULT'
$work    = Join-Path $env:TEMP 'neonvault_setup'
$zip     = Join-Path $env:TEMP 'neonvault.zip'
$index   = Join-Path $dest 'index.html'
$log     = Join-Path $env:TEMP 'neonvault-boot.log'

function Write-Log($message) {
    try { Add-Content -Path $log -Value ('{0:HH:mm:ss}  {1}' -f (Get-Date), $message) -Encoding UTF8 } catch { }
}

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

# Сайт реально отвечает? Проверяем "сырым" HTTP-запросом через сокет:
# так мы не зависим от прокси/настроек Invoke-WebRequest и отклик идёт в мс.
function Test-SiteUp($port) {
    $client = $null
    try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $ar = $client.BeginConnect('127.0.0.1', $port, $null, $null)
        if (-not $ar.AsyncWaitHandle.WaitOne(1000)) { return $false }
        $client.EndConnect($ar)
        $client.ReceiveTimeout = 2000
        $stream = $client.GetStream()
        $req = [System.Text.Encoding]::ASCII.GetBytes("GET / HTTP/1.0`r`nHost: 127.0.0.1`r`n`r`n")
        $stream.Write($req, 0, $req.Length)
        $stream.Flush()
        $buf = New-Object byte[] 4096
        $n = $stream.Read($buf, 0, $buf.Length)
        if ($n -le 0) { return $false }
        $text = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n)
        return ($text -match '^HTTP/1\.[01] 200')
    } catch { return $false } finally { if ($client) { $client.Close() } }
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

function Find-SitePort {
    foreach ($port in (Get-BusyPorts)) { if (Test-SiteUp $port) { return $port } }
    return 0
}

# Открываем сайт и выводим браузер на передний план: иначе вкладка
# открывается в уже запущенном Chrome "за" текущим окном и кажется,
# что ничего не произошло.
function Open-Site($url) {
    Start-Process $url
    Start-Sleep -Milliseconds 900
    try {
        $shell = New-Object -ComObject WScript.Shell
        foreach ($name in @('chrome','msedge','firefox','opera','brave','vivaldi','yandex','browser')) {
            $proc = Get-Process $name -ErrorAction SilentlyContinue |
                        Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
            if ($proc) { [void]$shell.AppActivate($proc.Id); return }
        }
    } catch { }
}

# --- Защита от двойного ввода платы ---------------------------------------
# Мьютекс живёт ровно столько, сколько идёт разворачивание. Вторая попытка
# ввода платы не дублирует работу, а ждёт, пока сайт поднимется.
$mutex = New-Object System.Threading.Mutex($false, 'Local\NeonVaultSetup')
$haveMutex = $false
try { $haveMutex = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $haveMutex = $true }

if (-not $haveMutex) {
    Write-Log '--- second attempt: setup already running, waiting ---'
    for ($i = 0; $i -lt 160; $i++) {
        Start-Sleep -Milliseconds 250
        $port = Find-SitePort
        if ($port) {
            Write-Log "site up on $port (by first attempt)"
            Open-Site "http://127.0.0.1:$port/"
            $mutex.Dispose()
            return
        }
    }
    Write-Log 'first attempt did not finish - taking over'
    try { $haveMutex = $mutex.WaitOne(30000) } catch [System.Threading.AbandonedMutexException] { $haveMutex = $true }
    if (-not $haveMutex) { Write-Log 'still busy - abort'; $mutex.Dispose(); return }
}

try {
    Write-Log '--- start ---'

    # 1) Сайт уже работает - просто открываем его.
    $port = Find-SitePort
    if ($port) {
        Write-Log "site already running on $port"
        Open-Site "http://127.0.0.1:$port/"
        return
    }

    # 2) Порт занят, но страница не отдаётся - это зависший сервер
    #    (например, папку сайта удалили). Гасим и разворачиваем заново.
    foreach ($busyPort in (Get-BusyPorts)) {
        foreach ($procId in (Get-PortPids $busyPort)) {
            Write-Log "stale listener on $busyPort (pid $procId) - killing"
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        }
    }
    Start-Sleep -Milliseconds 400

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
            # Ставим текущее время: иначе в проводнике папка выглядит
            # "старой" (у файлов сохраняется время из архива), и кажется,
            # что ничего не скачалось.
            $now = Get-Date
            Get-ChildItem $dest -Recurse -File -ErrorAction SilentlyContinue |
                ForEach-Object { try { $_.LastWriteTime = $now } catch { } }
            try { (Get-Item $dest).LastWriteTime = $now } catch { }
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
    #    удалять, даже когда сервер работает.
    try {
        Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
            -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $dest 'server.ps1'),'-NoBrowser') `
            -WorkingDirectory $env:TEMP -WindowStyle Hidden
    } catch {
        Write-Log ('server start failed: ' + $_.Exception.Message)
        return
    }

    # 5) Ждём, пока страница начнёт отдаваться, и открываем браузер.
    for ($i = 0; $i -lt 100; $i++) {
        Start-Sleep -Milliseconds 150
        $port = Find-SitePort
        if ($port) {
            Write-Log "server up on $port"
            Open-Site "http://127.0.0.1:$port/"
            return
        }
    }
    Write-Log 'server did not answer in 15s'
}
finally {
    try { $mutex.ReleaseMutex() } catch { }
    $mutex.Dispose()
}
