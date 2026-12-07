# NEON VAULT — локальный запуск по горячей клавише Ctrl+Alt+F9.
# 1) если сайт уже запущен — просто открывает браузер;
# 2) если нет — пробует обновить исходники с GitHub;
# 3) если GitHub недоступен — запускает копию из Downloads.

$ErrorActionPreference = 'Stop'

$repoZip = 'https://github.com/chilopek/neon-vault/archive/refs/heads/main.zip'
$dest    = Join-Path $env:USERPROFILE 'Downloads\NEON-VAULT'
$work    = Join-Path $env:TEMP 'neonvault_setup'
$zip     = Join-Path $env:TEMP 'neonvault.zip'
$index   = Join-Path $dest 'index.html'

function Test-Port([int]$port) {
    $c = New-Object System.Net.Sockets.TcpClient
    try { $c.Connect('127.0.0.1', $port); return $true }
    catch { return $false }
    finally { $c.Dispose() }
}

# Уже запущено — открываем браузер и выходим.
foreach ($p in 8765..8784) {
    if (Test-Port $p) {
        Start-Process "http://127.0.0.1:$p/"
        return
    }
}

# Пробуем скачать/обновить исходники.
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

# Нет ни скачанного, ни локального — молча выходим.
if (-not $ok -and -not (Test-Path $index)) { return }

Start-Process -FilePath (Join-Path $dest 'start.bat') -WorkingDirectory $dest
