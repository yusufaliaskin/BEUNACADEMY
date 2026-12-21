using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BeunAcademy.Desktop;

internal sealed class MainForm : Form
{
    private const string EmbeddedZipName = "BeunAcademy.Desktop.web-dist.zip";
    private const string WebView2DownloadUrl = "https://developer.microsoft.com/en-us/microsoft-edge/webview2/";

    private readonly bool _smokeCheck;
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly CancellationTokenSource _serverCts = new();
    private HttpListener? _listener;
    private Task? _serverTask;
    private string _webRoot = string.Empty;
    private string _baseUrl = string.Empty;

    public int ExitCode { get; private set; }

    public MainForm(bool smokeCheck)
    {
        _smokeCheck = smokeCheck;
        Text = "BEÜN Academy";
        Size = new Size(1200, 800);
        MinimumSize = new Size(360, 640);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(246, 248, 251);

        try
        {
            using var icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath ?? Application.ExecutablePath);
            if (icon != null) Icon = (Icon)icon.Clone();
        }
        catch
        {
            // Default icon fallback if extraction fails.
        }

        Controls.Add(_webView);
        Load += OnFormLoad;
        FormClosed += OnFormClosed;
    }

    private async void OnFormLoad(object? sender, EventArgs e)
    {
        try
        {
            _webRoot = ExtractEmbeddedWebDist();
            _baseUrl = StartLocalServer(_webRoot);

            if (!IsWebView2Available())
            {
                ShowWebView2Missing();
                if (_smokeCheck)
                {
                    WriteSmokeReport(false, "webview2_missing", 0, 0, false);
                    ExitCode = 2;
                    Close();
                }
                return;
            }

            string userDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "BEUNAcademy",
                "WebView2");
            Directory.CreateDirectory(userDataFolder);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
            await _webView.EnsureCoreWebView2Async(env);

            _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;

            _webView.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
                {
                    args.Handled = true;
                    Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                }
            };

            if (_smokeCheck)
            {
                await RunSmokeCheckAsync();
                return;
            }

            _webView.Source = new Uri(_baseUrl);
        }
        catch (Exception ex)
        {
            if (_smokeCheck)
            {
                WriteSmokeReport(false, ex.Message, 0, 0, false);
                ExitCode = 1;
                Close();
                return;
            }

            MessageBox.Show(
                $"BEÜN Academy başlatılamadı.\n\nAyrıntı: {ex.Message}",
                "BEÜN Academy",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            ExitCode = 1;
            Close();
        }
    }

    private async Task RunSmokeCheckAsync()
    {
        int indexStatus = 0;
        int wasmStatus = 0;
        bool navOk = false;

        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
            indexStatus = (int)(await http.GetAsync(_baseUrl)).StatusCode;

            var wasmFile = Directory.EnumerateFiles(_webRoot, "wa-sqlite*.wasm", SearchOption.AllDirectories).FirstOrDefault();
            if (wasmFile != null)
            {
                string rel = Path.GetRelativePath(_webRoot, wasmFile).Replace('\\', '/');
                wasmStatus = (int)(await http.GetAsync($"{_baseUrl}{rel}")).StatusCode;
            }

            var navTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            void OnNavCompleted(object? s, CoreWebView2NavigationCompletedEventArgs args)
            {
                _webView.CoreWebView2.NavigationCompleted -= OnNavCompleted;
                navTcs.TrySetResult(args.IsSuccess);
            }
            _webView.CoreWebView2.NavigationCompleted += OnNavCompleted;
            _webView.Source = new Uri(_baseUrl);

            var completed = await Task.WhenAny(navTcs.Task, Task.Delay(TimeSpan.FromSeconds(20)));
            navOk = completed == navTcs.Task && await navTcs.Task;

            int domTextLength = 0;
            if (navOk)
            {
                // Poll briefly for React/Expo Router to mount and render real text (catches runtime crashes / blank screen).
                var deadline = DateTime.UtcNow.AddSeconds(12);
                while (DateTime.UtcNow < deadline)
                {
                    string raw = await _webView.CoreWebView2.ExecuteScriptAsync("document.body ? document.body.innerText.trim().length : 0");
                    if (int.TryParse(raw.Trim(), out int len) && len > 0)
                    {
                        domTextLength = len;
                        break;
                    }
                    await Task.Delay(300);
                }
            }

            bool ok = indexStatus == 200 && wasmStatus == 200 && navOk && domTextLength > 0;
            WriteSmokeReport(ok, ok ? "ok" : (domTextLength <= 0 ? "blank_dom" : "smoke_check_failed"), indexStatus, wasmStatus, navOk, domTextLength);
            ExitCode = ok ? 0 : 1;
        }
        catch (Exception ex)
        {
            WriteSmokeReport(false, ex.Message, indexStatus, wasmStatus, navOk, 0);
            ExitCode = 1;
        }
        finally
        {
            Close();
        }
    }

    private static void WriteSmokeReport(bool ok, string status, int indexStatus, int wasmStatus, bool webViewNavOk, int domTextLength = 0)
    {
        string json = JsonSerializer.Serialize(new
        {
            ok,
            status,
            indexHttpStatus = indexStatus,
            wasmHttpStatus = wasmStatus,
            webViewNavOk,
            domTextLength,
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        });
        Console.Out.WriteLine(json);
        Console.Out.Flush();
        try
        {
            string reportPath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "BEUNAcademy",
                "smoke-check.json");
            Directory.CreateDirectory(Path.GetDirectoryName(reportPath)!);
            File.WriteAllText(reportPath, json, Encoding.UTF8);
        }
        catch
        {
            // Best-effort diagnostic file.
        }
    }

    private static bool IsWebView2Available()
    {
        try
        {
            string version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            return !string.IsNullOrWhiteSpace(version);
        }
        catch
        {
            return false;
        }
    }

    private void ShowWebView2Missing()
    {
        Controls.Clear();
        var panel = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.TopDown,
            Padding = new Padding(32),
            AutoScroll = true,
        };
        panel.Controls.Add(new Label
        {
            Text = "Microsoft Edge WebView2 Runtime bulunamadı.",
            Font = new Font("Segoe UI", 14, FontStyle.Bold),
            AutoSize = true,
        });
        panel.Controls.Add(new Label
        {
            Text = "BEÜN Academy masaüstü uygulaması için Microsoft Edge WebView2 Runtime gereklidir.",
            Font = new Font("Segoe UI", 10),
            AutoSize = true,
            Padding = new Padding(0, 8, 0, 12),
        });
        var link = new LinkLabel
        {
            Text = "Resmi WebView2 Runtime İndirme Sayfasını Aç",
            AutoSize = true,
            Font = new Font("Segoe UI", 10),
        };
        link.LinkClicked += (_, _) => Process.Start(new ProcessStartInfo(WebView2DownloadUrl) { UseShellExecute = true });
        panel.Controls.Add(link);
        Controls.Add(panel);
    }

    private static string ExtractEmbeddedWebDist()
    {
        var asm = Assembly.GetExecutingAssembly();
        using var stream = asm.GetManifestResourceStream(EmbeddedZipName)
            ?? throw new InvalidOperationException("Gömülü web paketi (web-dist.zip) bulunamadı.");

        using var ms = new MemoryStream();
        stream.CopyTo(ms);
        byte[] bytes = ms.ToArray();
        string hash = Convert.ToHexString(SHA256.HashData(bytes))[..16].ToLowerInvariant();

        string cacheRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "BEUNAcademy",
            "app-cache",
            hash);
        string marker = Path.Combine(cacheRoot, ".ready");

        if (!File.Exists(marker))
        {
            if (Directory.Exists(cacheRoot)) Directory.Delete(cacheRoot, true);
            Directory.CreateDirectory(cacheRoot);
            ms.Position = 0;
            using var archive = new ZipArchive(ms, ZipArchiveMode.Read);
            archive.ExtractToDirectory(cacheRoot, overwriteFiles: true);
            File.WriteAllText(marker, DateTimeOffset.UtcNow.ToString("O"));
        }

        return cacheRoot;
    }

    private string StartLocalServer(string webRoot)
    {
        int port = FindFreePort();
        string prefix = $"http://127.0.0.1:{port}/";
        _listener = new HttpListener();
        _listener.Prefixes.Add(prefix);
        _listener.Start();
        _serverTask = Task.Run(() => ServeLoopAsync(_listener, webRoot, _serverCts.Token));
        return prefix;
    }

    private static int FindFreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static async Task ServeLoopAsync(HttpListener listener, string webRoot, CancellationToken ct)
    {
        string fullRoot = Path.GetFullPath(webRoot);
        while (!ct.IsCancellationRequested && listener.IsListening)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await listener.GetContextAsync();
            }
            catch
            {
                break;
            }

            _ = Task.Run(() => HandleRequestAsync(ctx, fullRoot), ct);
        }
    }

    private static async Task HandleRequestAsync(HttpListenerContext ctx, string fullRoot)
    {
        try
        {
            string rawPath = Uri.UnescapeDataString(ctx.Request.Url?.AbsolutePath ?? "/");
            if (rawPath == "/") rawPath = "/index.html";
            string rel = rawPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string candidate = Path.GetFullPath(Path.Combine(fullRoot, rel));

            // Strict path traversal guard.
            if (!candidate.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase) || !File.Exists(candidate))
            {
                candidate = Path.Combine(fullRoot, "index.html");
            }

            byte[] content = await File.ReadAllBytesAsync(candidate);
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = GetMimeType(Path.GetExtension(candidate));
            ctx.Response.ContentLength64 = content.LongLength;
            await ctx.Response.OutputStream.WriteAsync(content);
        }
        catch
        {
            ctx.Response.StatusCode = 500;
        }
        finally
        {
            ctx.Response.OutputStream.Close();
        }
    }

    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "application/javascript; charset=utf-8",
        [".mjs"] = "application/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".wasm"] = "application/wasm",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".svg"] = "image/svg+xml",
        [".ico"] = "image/x-icon",
        [".ttf"] = "font/ttf",
        [".woff"] = "font/woff",
        [".woff2"] = "font/woff2",
        [".map"] = "application/json",
    };

    private static string GetMimeType(string ext) =>
        MimeTypes.TryGetValue(ext, out string? mime) ? mime : "application/octet-stream";

    private void OnFormClosed(object? sender, FormClosedEventArgs e)
    {
        try
        {
            _serverCts.Cancel();
            if (_listener?.IsListening == true) _listener.Stop();
            _listener?.Close();
            _serverTask?.Wait(TimeSpan.FromSeconds(2));
        }
        catch
        {
            // Ignore shutdown races.
        }
    }
}
