using System.Diagnostics;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using RepairBench;

if (args.Length == 7 && args[0] == "--read-disk") return Emmc.Helper(args);
if (args.Length == 6 && args[0] == "--write-disk") return Emmc.WriteHelper(args);

System.Globalization.CultureInfo.DefaultThreadCurrentCulture = System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture;
var port = int.TryParse(Environment.GetEnvironmentVariable("BENCH_PORT"), out var pn) ? pn : 47800;
var home = $"http://localhost:{port}/";
using (var probe = new HttpClient { Timeout = TimeSpan.FromSeconds(2) })
{
    try { if (await probe.GetStringAsync(home + "api/ping") == "repair-bench") { Browser.Show(home); return 0; } }
    catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { }
}

var root = Environment.GetEnvironmentVariable("BENCH_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "CircuitScope OBS Repair Bench");
var store = new Store(root);

Benches.Upgrade(store);

var b = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory, WebRootPath = "wwwroot" });
b.Logging.ClearProviders();
b.Logging.AddProvider(new FileLog(Path.Combine(root, "bench.log")));
b.Logging.SetMinimumLevel(LogLevel.Warning);
b.Logging.AddFilter("Microsoft.AspNetCore.Antiforgery", LogLevel.Error);
b.Logging.AddFilter("Microsoft.AspNetCore.Diagnostics.ExceptionHandlerMiddleware", LogLevel.None);
b.WebHost.ConfigureKestrel(k => { k.Listen(IPAddress.Loopback, port); if (System.Net.Sockets.Socket.OSSupportsIPv6) k.Listen(IPAddress.IPv6Loopback, port); k.Limits.MaxRequestBodySize = 2L << 30; });
b.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o => { o.MultipartBodyLengthLimit = 2L << 30; });
b.Services.AddSingleton(store);
b.Services.AddSingleton<Obs>();
b.Services.AddSingleton<Emmc>();
b.Services.AddSingleton<Live>();
b.Services.AddSingleton<Social>();
b.Services.AddSingleton<Actions>();
b.Services.AddSingleton<Updates>();
b.Services.AddSingleton<Hotkeys>();
b.Services.AddSingleton<ObsLink>();
b.Services.AddSingleton<Marks>();
b.Services.AddSingleton<Phone>();
b.Services.AddSingleton<Site>();
b.Services.AddSingleton<Connect>();
b.Services.AddSingleton<Bot>();
b.Services.AddSingleton<Copies>();
b.Services.AddSingleton<StepRun>();
b.Services.AddHostedService(p => p.GetRequiredService<Updates>());
b.Services.AddHostedService(p => p.GetRequiredService<Hotkeys>());
b.Services.AddHostedService(p => p.GetRequiredService<ObsLink>());
b.Services.AddHostedService(p => p.GetRequiredService<Social>());
b.Services.AddHostedService(p => p.GetRequiredService<Bot>());
b.Services.AddHostedService(p => p.GetRequiredService<Phone>());
b.Services.AddHostedService(p => p.GetRequiredService<Connect>());
b.Services.AddHostedService(p => p.GetRequiredService<Copies>());
b.Services.AddHostedService(p => p.GetRequiredService<StepRun>());
b.Services.AddControllersWithViews();
var app = b.Build();
var slow = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("slow");
slow.LogWarning("Started version {Version}", Updates.Current.ToString(3));
app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });

app.Use(async (x, next) =>
{
    var host = x.Request.Host.Host;
    var site = x.Request.Headers["Sec-Fetch-Site"].ToString();
    var origin = x.Request.Headers.Origin.ToString();
    var ours = origin == "" || origin == $"http://localhost:{port}" || origin == $"http://127.0.0.1:{port}";
    var read = HttpMethods.IsGet(x.Request.Method) || HttpMethods.IsHead(x.Request.Method);
    var pageLoad = read && x.Request.Headers["Sec-Fetch-Mode"] == "navigate";
    var back = pageLoad && x.Request.Path == "/api/bot/youtube/back";
    if (host is not ("localhost" or "127.0.0.1") || !ours || !back && ( site is "cross-site" or "same-site" && !pageLoad)) { x.Response.StatusCode = 403; return; }
    x.Response.Headers["X-Content-Type-Options"] = "nosniff";
    x.Response.Headers["Cache-Control"] = x.Request.Query.ContainsKey("v") ? "public, max-age=31536000, immutable" : pageLoad ? "no-store" : "no-cache";
    x.Response.Headers["Content-Security-Policy"] = "frame-ancestors 'self'";
    var t = Stopwatch.GetTimestamp();
    await next();
    var took = Stopwatch.GetElapsedTime(t);
    if (took.TotalSeconds > 1.5 && !x.WebSockets.IsWebSocketRequest && !x.Request.Path.StartsWithSegments("/api/obs") && !x.Request.Path.Value!.EndsWith("/pdf")) slow.LogWarning("Slow: {Method} {Path} took {Seconds:0.0} s", x.Request.Method, x.Request.Path.Value, took.TotalSeconds);
});
app.UseExceptionHandler(e => e.Run(async x =>
{
    var err = x.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerFeature>()?.Error;
    var known = err is ObsError or InvalidOperationException or IOException;
    if (!known) slow.LogError(err, "{Method} {Path} failed", x.Request.Method, x.Request.Path.Value);
    x.Response.StatusCode = known ? 400 : 500;
    await x.Response.WriteAsJsonAsync(new { ok = false, error = known ? err!.Message : "Something went wrong. Details are in bench.log." });
}));
var kinds = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
kinds.Mappings[".py"] = "text/x-python";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = kinds });
app.MapControllers();
app.Lifetime.ApplicationStarted.Register(() => { Browser.Show(home); _ = Warm(); });

async Task Warm()
{
    using var c = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
    c.DefaultRequestHeaders.Add("Sec-Fetch-Dest", "iframe");
    try { foreach (var p in ToolsController.Pages) { await Task.Delay(60); using var r = await c.GetAsync(home + p, app.Lifetime.ApplicationStopping); } }
    catch (Exception e) when (e is HttpRequestException or OperationCanceledException) { }
}
try { app.Run(); }
catch (IOException)
{
    Notice.Show($"Another program on this PC is already using port {port}, so Repair Bench cannot start. Close that program and try again.");
    return 1;
}
return 0;

static class Notice
{
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr owner, string text, string title, uint kind);
    public static void Show(string text) { if (OperatingSystem.IsWindows()) MessageBoxW(0, text, "CircuitScope OBS Repair Bench", 0x30); else Console.Error.WriteLine(text); }
}

sealed class FileLog(string path) : ILoggerProvider, ILogger
{
    readonly Lock _lock = new();
    public ILogger CreateLogger(string name) => this;
    public IDisposable? BeginScope<T>(T s) where T : notnull => null;
    public bool IsEnabled(LogLevel l) => l >= LogLevel.Warning;
    public void Dispose() { }
    public void Log<T>(LogLevel l, EventId id, T s, Exception? e, Func<T, Exception?, string> f)
    {
        if (!IsEnabled(l)) return;
        lock (_lock)
        {
            try
            {
                if (File.Exists(path) && new FileInfo(path).Length > 2 << 20) File.Move(path, path + ".old", true);
                File.AppendAllText(path, $"{DateTime.Now:s} {l} {f(s, e)}{(e == null ? "" : "\n" + e)}\n");
            }
            catch (IOException) { }
        }
    }
}
