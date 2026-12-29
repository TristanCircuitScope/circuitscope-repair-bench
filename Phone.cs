using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace RepairBench;

public sealed class Phone(Store store, Live live, ILogger<Phone> log) : BackgroundService
{
    public static readonly int Port = int.TryParse(Environment.GetEnvironmentVariable("BENCH_PHONE_PORT"), out var n) ? n : 47801;
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(30);
    readonly Lock _lock = new();
    WebApplication? _app;
    string _key = "";
    long _repair;
    string _lang = "en";
    DateTime _until;
    int _wrong;

    public static string[] Addresses()
    {
        var list = new List<(int Rank, string Ip)>();
        NetworkInterface[] all;
        try { all = NetworkInterface.GetAllNetworkInterfaces(); }
        catch (NetworkInformationException)
        {
            try { return [.. Dns.GetHostAddresses(Dns.GetHostName(), AddressFamily.InterNetwork).Where(a => !IPAddress.IsLoopback(a)).Select(a => a.ToString()).Distinct()]; }
            catch (SocketException) { return []; }
        }
        foreach (var n in all)
        {
            if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
            var p = n.GetIPProperties();
            var gate = p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any));
            var made = $"{n.Name} {n.Description}".ToLowerInvariant();
            var fake = new[] { "virtual", "vmware", "hyper-v", "vethernet", "vpn", "docker", "wsl", "tap-" }.Any(made.Contains);
            foreach (var a in p.UnicastAddresses.Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork))
            {
                var b = a.Address.GetAddressBytes();
                if (b[0] == 169 && b[1] == 254) continue;
                list.Add(((gate ? 0 : 4) + (fake ? 2 : 0) + (n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ? 0 : 1), a.Address.ToString()));
            }
        }
        return [.. list.OrderBy(x => x.Rank).Select(x => x.Ip).Distinct()];
    }

    public async Task<JsonObject> Start(long repair, string lang)
    {
        lock (_lock) { if (_key == "" || _repair != repair || DateTime.UtcNow > _until) _key = Convert.ToHexString(RandomNumberGenerator.GetBytes(8)).ToLowerInvariant(); _repair = repair; _lang = lang; _until = DateTime.UtcNow + Keep; _wrong = 0; }
        if (_app == null)
        {
            var b = WebApplication.CreateSlimBuilder();
            b.Logging.ClearProviders();
            b.WebHost.ConfigureKestrel(k => { k.Listen(IPAddress.Any, Port); k.Limits.MaxRequestBodySize = 30 << 20; k.AddServerHeader = false; });
            var app = b.Build();
            app.Run(Serve);
            try { await app.StartAsync(); _app = app; }
            catch (Exception e) when (e is IOException or SocketException) { await app.DisposeAsync(); log.LogWarning("Phone link: {Text}", e.Message); throw new InvalidOperationException($"Another program is using port {Port}, so the phone link cannot start."); }
        }
        return new JsonObject { ["key"] = _key, ["port"] = Port, ["ips"] = new JsonArray([.. Addresses().Select(a => JsonValue.Create(a))]), ["until"] = _until.ToString("o") };
    }

    public async Task Stop()
    {
        WebApplication? a;
        lock (_lock) { a = _app; _app = null; _key = ""; }
        if (a == null) return;
        using var soon = new CancellationTokenSource(1500);
        try { await a.StopAsync(soon.Token); } catch (OperationCanceledException) { }
        await a.DisposeAsync();
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try { while (true) { await Task.Delay(20000, stop); if (_app != null && DateTime.UtcNow > _until) await Stop(); } }
        catch (OperationCanceledException) { await Stop(); }
    }

    static async Task Text(HttpContext x, int code, string text, string type = "text/plain; charset=utf-8") { x.Response.StatusCode = code; x.Response.ContentType = type; await x.Response.WriteAsync(text); }

    async Task Serve(HttpContext x)
    {
        x.Response.Headers["X-Content-Type-Options"] = "nosniff";
        x.Response.Headers["Referrer-Policy"] = "no-referrer";
        x.Response.Headers.CacheControl = "no-store";
        x.Response.Headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'";
        var p = (x.Request.Path.Value ?? "").Trim('/').Split('/');
        string key; long repair; string lang;
        lock (_lock) { key = _key; repair = _repair; lang = _lang; }
        var ok = key != "" && p[0].Length == key.Length && CryptographicOperations.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(p[0]), System.Text.Encoding.ASCII.GetBytes(key));
        if (!ok)
        {
            if (p[0] is not ("" or "favicon.ico") && Interlocked.Increment(ref _wrong) > 30) { _ = Stop(); }
            await Text(x, 404, "This link has ended. Show a new code on the PC.");
            return;
        }
        _until = DateTime.UtcNow + Keep;
        if (store.RepairRow(repair) is not { Deleted: false } row) { await Text(x, 410, "That repair is no longer there."); return; }
        var d = (JsonObject)JsonNode.Parse(row.Data)!;
        if (HttpMethods.IsGet(x.Request.Method) && p.Length == 1) { await Text(x, 200, Page(row.Number, (string?)d["device"] ?? "", lang), "text/html; charset=utf-8"); return; }
        if (!HttpMethods.IsPost(x.Request.Method) || p.Length != 2 || p[1] != "photo") { await Text(x, 404, "Not found"); return; }
        try
        {
            using var ms = new MemoryStream();
            await x.Request.Body.CopyToAsync(ms);
            var b = ms.ToArray();
            var jpg = b.Length > 100 && b[0] == 0xFF && b[1] == 0xD8;
            var png = b.Length > 100 && b.AsSpan().StartsWith<byte>([0x89, 0x50, 0x4E, 0x47]);
            if (!jpg && !png) { await Text(x, 400, "That is not a photo."); return; }
            using var src = new MemoryStream(b);
            await store.SaveFile(repair, "photo", $"Phone {DateTime.Now:yyyy-MM-dd HHmmss}{(jpg ? ".jpg" : ".png")}", src, null, true);
            live.Send("entries", repair);
            await Text(x, 200, "ok");
        }
        catch (Exception e) when (e is IOException or BadHttpRequestException) { log.LogWarning("Phone upload: {Text}", e.Message); await Text(x, 400, "That did not arrive. Try again."); }
    }

    static string Page(string number, string device, string lang)
    {
        JsonObject? words = null;
        if (System.Text.RegularExpressions.Regex.IsMatch(lang, "^[a-z]{2,3}$"))
            try { var f = Path.Combine(AppContext.BaseDirectory, "wwwroot", "lang", lang + ".json"); if (File.Exists(f)) words = JsonNode.Parse(File.ReadAllText(f)) as JsonObject; } catch (Exception e) when (e is IOException or JsonException) { }
        string T(string s) => (string?)words?[s] is { Length: > 0 } v ? v : s;
        string H(string s) => WebUtility.HtmlEncode(T(s));
        var says = JsonSerializer.Serialize(new { sending = T("Sending..."), sent = T("Sent"), failed = T("That did not send. Check the phone is on the same Wi-Fi.") });
        return $$$$"""
            <!DOCTYPE html><html lang="{{{{WebUtility.HtmlEncode(lang)}}}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Repair Bench</title>
            <style>*{box-sizing:border-box}body{margin:0;font:17px/1.45 system-ui,sans-serif;background:#0f172a;color:#f1f5f9;padding:18px;max-width:560px;margin:auto}h1{font-size:1.35rem;margin:0}p{margin:.2rem 0 1rem;color:#cbd5e1}.b{display:block;width:100%;border:0;border-radius:12px;padding:16px;font:600 1.05rem system-ui;background:#2563eb;color:#fff;text-align:center;margin:.5rem 0}.b.two{background:#334155}input[type=file]{position:absolute;opacity:0;width:1px;height:1px}input:focus-visible+label,button:focus-visible{outline:3px solid #93c5fd}#list{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}#list div{position:relative}#list img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;display:block}#list span{position:absolute;left:4px;bottom:4px;background:#000c;border-radius:6px;padding:1px 7px;font-size:.78rem}#say{min-height:1.5em}</style></head>
            <body><h1>{{{{WebUtility.HtmlEncode(number)}}}}</h1><p>{{{{WebUtility.HtmlEncode(device)}}}}</p>
            <input type="file" id="cam" accept="image/*" capture="environment"><label class="b" for="cam">{{{{H("Take a photo")}}}}</label>
            <input type="file" id="pick" accept="image/*" multiple><label class="b two" for="pick">{{{{H("Choose photos")}}}}</label><div id="list"></div>
            <p id="say" role="status"></p>
            <script>const W={{{{says}}}},say=document.getElementById('say'),list=document.getElementById('list'),base=location.pathname.replace(/\/$/,'');
            const small=async f=>{try{const b=await createImageBitmap(f,{imageOrientation:'from-image'}),k=Math.min(1,2600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.88))}catch{return f}};
            const send=async files=>{for(const f of files){const b=await small(f),d=document.createElement('div'),i=new Image,s=document.createElement('span');i.src=URL.createObjectURL(b);i.alt='';s.textContent=W.sending;d.append(i,s);list.prepend(d);try{const r=await fetch(base+'/photo',{method:'POST',body:b});if(!r.ok)throw 0;s.textContent=W.sent}catch{s.textContent='✕';say.textContent=W.failed}}};
            for(const id of ['cam','pick']){const e=document.getElementById(id);e.onchange=()=>{const l=[...e.files];e.value='';send(l)}}</script></body></html>
            """;
    }
}
