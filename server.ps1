param([switch]$NoBrowser)

# NEON VAULT - локальный сервер сайта.
#
# Обслуживает файлы сайта из своей папки на loopback-порту 8765 (или следующем
# свободном). Каждое соединение обрабатывается в отдельном потоке: браузер
# держит "пустые" сокеты (preconnect/keep-alive), и однопоточный сервер
# зависал бы на них, не отвечая на настоящие запросы.

$ErrorActionPreference = 'Stop'

$code = @'
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Collections.Generic;

public static class NvServer
{
    static TcpListener listener = null;
    static string root = null;

    static readonly Dictionary<string, string> map =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { "/", "index.html" },
            { "/index.html", "index.html" },
            { "/styles.css", "styles.css" },
            { "/rocket.css", "rocket.css" },
            { "/theme.css", "theme.css" },
            { "/extras.css", "extras.css" },
            { "/extras.js", "extras.js" },
            { "/app.js", "app.js" }
        };

    public static int Start(string rootDir, int firstPort, int lastPort)
    {
        root = rootDir;

        // Браузер держит несколько "пустых" соединений (preconnect/keep-alive).
        // Каждое висит в своём потоке, поэтому потоков должно быть с запасом,
        // иначе настоящий запрос встанет в очередь и страница не откроется.
        int min, max;
        ThreadPool.GetMinThreads(out min, out max);
        if (min < 64) ThreadPool.SetMinThreads(64, 64);

        for (int p = firstPort; p <= lastPort; p++)
        {
            try
            {
                TcpListener l = new TcpListener(IPAddress.Loopback, p);
                l.Start();
                listener = l;
                Thread t = new Thread(AcceptLoop);
                t.IsBackground = true;
                t.Start();
                return p;
            }
            catch (SocketException) { }
        }
        throw new Exception("No free local port in range.");
    }

    static void AcceptLoop()
    {
        while (true)
        {
            TcpClient client;
            try { client = listener.AcceptTcpClient(); }
            catch { return; }
            ThreadPool.QueueUserWorkItem(delegate(object state) {
                try { Handle((TcpClient)state); } catch { }
            }, client);
        }
    }

    static void Handle(TcpClient client)
    {
        using (client)
        {
            // 2 с хватает: браузер присылает запрос сразу после соединения,
            // а "пустой" сокет отваливается быстро и не держит поток.
            client.ReceiveTimeout = 2000;
            client.SendTimeout = 3000;
            NetworkStream s = client.GetStream();
            StreamReader reader = new StreamReader(s, Encoding.ASCII, false, 1024, true);

            string requestLine = reader.ReadLine();
            if (requestLine == null) return;
            for (int i = 0; i < 100; i++)
            {
                string header = reader.ReadLine();
                if (string.IsNullOrEmpty(header)) break;
            }

            string[] parts = requestLine.Split(' ');
            if (parts.Length < 2) return;
            string method = parts[0];
            string path = parts[1].Split('?')[0];

            byte[] body;
            string status = "404 Not Found";
            string ctype = "text/plain; charset=utf-8";

            string file;
            if ((method == "GET" || method == "HEAD") && map.TryGetValue(path, out file))
            {
                string full = Path.Combine(root, file);
                if (File.Exists(full))
                {
                    body = File.ReadAllBytes(full);
                    status = "200 OK";
                    if (file.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
                        ctype = "text/html; charset=utf-8";
                    else if (file.EndsWith(".css", StringComparison.OrdinalIgnoreCase))
                        ctype = "text/css; charset=utf-8";
                    else
                        ctype = "text/javascript; charset=utf-8";
                }
                else body = Encoding.UTF8.GetBytes("Not found");
            }
            else body = Encoding.UTF8.GetBytes("Not found");

            string head = "HTTP/1.1 " + status + "\r\n" +
                          "Content-Type: " + ctype + "\r\n" +
                          "Content-Length: " + body.Length + "\r\n" +
                          "Connection: close\r\n" +
                          "Cache-Control: no-cache\r\n\r\n";

            byte[] headerBytes = Encoding.ASCII.GetBytes(head);
            s.Write(headerBytes, 0, headerBytes.Length);
            if (method != "HEAD" && body.Length > 0) s.Write(body, 0, body.Length);
            s.Flush();
        }
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp

$port = [NvServer]::Start($PSScriptRoot, 8765, 8784)
$url = "http://127.0.0.1:$port/"

Write-Host "NEON VAULT is running at $url"
Write-Host 'Press Ctrl+C to stop the server.'

if (-not $NoBrowser) { Start-Process $url }

# Держим процесс живым, пока его не закроют.
try {
    while ($true) { Start-Sleep -Seconds 3600 }
} finally {
    # ничего освобождать не нужно: процесс завершается целиком
}
