param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$siteRoot = $PSScriptRoot
$allowedFiles = @{
    '/' = 'index.html'
    '/index.html' = 'index.html'
    '/styles.css' = 'styles.css'
    '/rocket.css' = 'rocket.css'
    '/theme.css' = 'theme.css'
    '/extras.css' = 'extras.css'
    '/extras.js' = 'extras.js'
    '/app.js' = 'app.js'
}
$contentTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'
    '.js' = 'text/javascript; charset=utf-8'
}

$listener = $null
$port = $null
foreach ($candidate in 8765..8784) {
    try {
        $attempt = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidate)
        $attempt.Start()
        $listener = $attempt
        $port = $candidate
        break
    } catch [System.Net.Sockets.SocketException] {
        if ($attempt) { $attempt.Stop() }
    }
}
if (-not $listener) {
    throw 'No free local port found (8765-8784).'
}

$url = "http://127.0.0.1:$port/"
Write-Host "NEON VAULT is running at $url"
Write-Host 'Press Ctrl+C to stop the server.'
if (-not $NoBrowser) { Start-Process $url }

try {
    while ($true) {
        $client = $null
        try {
            $client = $listener.AcceptTcpClient()
            $client.ReceiveTimeout = 5000
            $client.SendTimeout = 5000
            $stream = $client.GetStream()
            $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
            $requestLine = $reader.ReadLine()
            if (-not $requestLine) { continue }
            for ($i = 0; $i -lt 100; $i++) {
                $header = $reader.ReadLine()
                if ([string]::IsNullOrEmpty($header)) { break }
            }

            $parts = $requestLine.Split(' ')
            $method = $parts[0]
            $path = $parts[1].Split('?')[0]
            $status = '200 OK'
            $bytes = [byte[]]@()
            $contentType = 'text/plain; charset=utf-8'

            $file = $null
            if ($allowedFiles.ContainsKey($path)) { $file = Join-Path $siteRoot $allowedFiles[$path] }

            if (($method -ne 'GET' -and $method -ne 'HEAD') -or -not $file -or -not (Test-Path -LiteralPath $file)) {
                $status = '404 Not Found'
                $bytes = [System.Text.Encoding]::UTF8.GetBytes('Not found')
            } else {
                $bytes = [System.IO.File]::ReadAllBytes($file)
                $contentType = $contentTypes[[System.IO.Path]::GetExtension($file)]
            }

            $response = "HTTP/1.1 $status`r`nContent-Type: $contentType`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`nCache-Control: no-cache`r`n`r`n"
            $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($response)
            $stream.Write($headerBytes, 0, $headerBytes.Length)
            if ($method -ne 'HEAD' -and $bytes.Length) { $stream.Write($bytes, 0, $bytes.Length) }
            $stream.Flush()
        } catch [System.IO.IOException] {
            # A browser can disconnect before the response finishes.
        } catch {
            # Любая неожиданная ошибка (например, файл удалили на ходу)
            # не должна убивать сервер - просто пропускаем запрос.
        } finally {
            if ($client) { $client.Close() }
        }
    }
} finally {
    $listener.Stop()
}
