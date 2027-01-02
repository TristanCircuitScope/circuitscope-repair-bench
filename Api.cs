using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

[ApiController, Route("api")]
public sealed class ApiController(Store store, Obs obs, Emmc emmc, Live live, Social social, IHostApplicationLifetime life, Hotkeys keys, ObsLink link, Marks marks) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };
    static IActionResult Ok2(object? extra = null) => new JsonResult(new { ok = true, value = extra });
    static IActionResult No(string error, int code = 400) => new JsonResult(new { ok = false, error }) { StatusCode = code };

    [HttpGet("ping")] public string Ping() => "repair-bench";

    static readonly HttpClient Lan = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(3), AllowAutoRedirect = false, UseProxy = false }) { Timeout = TimeSpan.FromSeconds(6) };
    [HttpGet("lan")]
    public async Task<IActionResult> LanGet(string? u)
    {
        if (!Uri.TryCreate(u ?? "", UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttp || uri.UserInfo.Length > 0) return No("Only plain http addresses of devices on your network.");
        System.Net.IPAddress[] ips;
        try { ips = System.Net.IPAddress.TryParse(uri.Host.Trim('[', ']'), out var one) ? [one] : await System.Net.Dns.GetHostAddressesAsync(uri.DnsSafeHost); }
        catch { return No("That address wasn't found on your network.", 502); }
        var ip = ips.Select(a => a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a).FirstOrDefault(LanAddress);
        if (ip == null || ips.Any(a => !LanAddress(a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a))) return No("Only devices on your own network.", 403);
        var target = new UriBuilder(uri) { Host = ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6 ? "[" + ip + "]" : ip.ToString() }.Uri;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, target);
            req.Headers.Host = uri.IsDefaultPort ? uri.Host : uri.Host + ":" + uri.Port;
            using var r = await Lan.SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
            if ((int)r.StatusCode == 401) return No("The device wants a password.", 401);
            if (r.Content.Headers.ContentLength > 256_000) return No("The device sent too much.", 502);
            var body = await r.Content.ReadAsStringAsync();
            if (body.Length > 256_000) return No("The device sent too much.", 502);
            return new ContentResult { Content = body, ContentType = "application/json", StatusCode = r.IsSuccessStatusCode ? 200 : 502 };
        }
        catch { return No("No answer from the device.", 502); }
    }
    static bool LanAddress(System.Net.IPAddress a)
    {
        if (System.Net.IPAddress.IsLoopback(a) || a.Equals(System.Net.IPAddress.Any) || a.Equals(System.Net.IPAddress.IPv6Any)) return false;
        var b = a.GetAddressBytes();
        if (a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
            return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
        return a.IsIPv6LinkLocal || (b[0] & 0xFE) == 0xFC;
    }

    public static JsonObject State(Store store)
    {
        var id = store.ActiveId;
        return new JsonObject { ["build"] = typeof(Store).Module.ModuleVersionId.ToString("N"), ["active"] = id is long i ? store.Repair(i) : null, ["shop"] = store.Setting("shop")?.DeepClone() ?? new JsonObject(), ["overlay"] = store.Setting("overlay")?.DeepClone() ?? new JsonObject(), ["steps"] = store.StepsJson(), ["queue"] = store.Queue(), ["summary"] = Marks.Wanted(store) ? Marks.Summary(store) : null };
    }

    void Push() => live.Send("state", State(store));

    [HttpGet("state")] public IActionResult GetState() => J(State(store));

    [HttpGet("about")]
    public IActionResult About() => J(new JsonObject { ["version"] = typeof(Store).Assembly.GetName().Version!.ToString(3), ["root"] = store.Root, ["browser"] = Browser.Find(), ["next"] = store.NextNumber() });

    [HttpGet("events")]
    public async Task Events(CancellationToken ct)
    {
        if (!HttpContext.WebSockets.IsWebSocketRequest) { Response.StatusCode = 400; return; }
        using var ws = await HttpContext.WebSockets.AcceptWebSocketAsync();
        using var end = CancellationTokenSource.CreateLinkedTokenSource(ct, life.ApplicationStopping);
        var c = live.Join();
        Task Send(string text) => ws.SendAsync(System.Text.Encoding.UTF8.GetBytes(text), System.Net.WebSockets.WebSocketMessageType.Text, true, end.Token);
        var gone = Task.Run(async () =>
        {
            var b = new byte[256];
            try { while ((await ws.ReceiveAsync(b, end.Token)).MessageType != System.Net.WebSockets.WebSocketMessageType.Close) { } }
            catch (Exception e) when (e is System.Net.WebSockets.WebSocketException or OperationCanceledException) { }
            end.Cancel();
        }, CancellationToken.None);
        try
        {
            await Send(new JsonObject { ["type"] = "state", ["data"] = State(store) }.ToJsonString());
            await foreach (var text in c.Reader.ReadAllAsync(end.Token)) await Send(text);
        }
        catch (Exception e) when (e is System.Net.WebSockets.WebSocketException or OperationCanceledException) { }
        finally { live.Leave(c); }
        await gone;
    }

    [HttpGet("repairs")] public IActionResult Repairs(string? q, string? status, bool deleted) => J(store.List(q, status, deleted));

    [HttpPost("repairs")]
    public IActionResult Create([FromBody] JsonObject body)
    {
        var (id, error) = store.Create(body);
        if (error != null) return No(error);
        if ((bool?)body["open"] != false) { store.SaveSetting("active", id); marks.Opened(id); Push(); }
        return Ok2(id);
    }

    [HttpGet("repairs/{id:long}")] public IActionResult Repair(long id) => store.Repair(id) is { } r ? J(r) : No("That repair does not exist.", 404);

    [HttpPut("repairs/{id:long}")]
    public IActionResult Update(long id, [FromBody] JsonObject body)
    {
        var was = store.RepairRow(id)?.Status;
        if (store.Update(id, body) is string e) return No(e);
        if (store.RepairRow(id) is { } r && store.Like(r.Status) != store.Like(was ?? "")) marks.Status(r);
        if (store.ActiveId == id || store.InQueue(id)) Push();
        return Ok2();
    }

    [HttpDelete("repairs/{id:long}")] public IActionResult Delete(long id) { store.SetDeleted(id, true); Push(); return Ok2(); }
    [HttpPost("repairs/{id:long}/restore")] public IActionResult Restore(long id) { store.SetDeleted(id, false); return Ok2(); }

    [HttpPost("active")]
    public IActionResult Active([FromBody] JsonObject body)
    {
        var id = (long?)body["id"];
        if (id != null && store.RepairRow(id.Value) is not { Deleted: false }) return No("That repair does not exist.", 404);
        store.SaveSetting("active", id);
        if (id is long now) marks.Opened(now);
        Push();
        return Ok2();
    }

    [HttpGet("customers")] public IActionResult Customers() => J(store.Customers());
    [HttpPost("customers")] public IActionResult AddCustomer([FromBody] JsonObject body) => Store.Cut((string?)body["name"], 200) == "" ? No("A customer needs a name.") : Ok2(store.SaveCustomer(null, body));
    [HttpPut("customers/{id:long}")] public IActionResult SaveCustomer(long id, [FromBody] JsonObject body) => store.Customer(id) == null ? No("That customer does not exist.", 404) : Ok2(store.SaveCustomer(id, body));

    [HttpPost("repairs/{id:long}/entries")]
    public IActionResult AddEntry(long id, [FromBody] JsonObject e)
    {
        if (store.RepairRow(id) == null) return No("That repair does not exist.", 404);
        var r = Ok2(store.AddEntry(id, null, (string?)e["at"], (string?)e["tool"], (string?)e["title"], (string?)e["summary"], e["data"], null));
        live.Send("entries", id);
        return r;
    }

    [HttpGet("unfiled")] public IActionResult Unfiled() => J(new JsonObject { ["entries"] = store.Entries(null), ["files"] = store.Files(null) });
    [HttpPut("entries/{id:long}")] public IActionResult EditEntry(long id, [FromBody] JsonObject body) => store.UpdateEntry(id, body) ? Ok2() : No("That result no longer exists.", 404);
    [HttpDelete("entries/{id:long}")] public IActionResult DeleteEntry(long id) { store.DeleteEntry(id); return Ok2(); }

    [HttpPost("repairs/{id:long}/files")]
    public async Task<IActionResult> AddFile(long id, [FromForm] IFormFile file, [FromForm] string? kind, [FromForm] string? note)
    {
        if (store.RepairRow(id) == null) return No("That repair does not exist.", 404);
        kind = kind is "photo" or "dump" or "screenshot" or "file" ? kind : Image(file.FileName) ? "photo" : "file";
        await using var s = file.OpenReadStream();
        var f = await store.SaveFile(id, kind, file.FileName, s, note, kind == "photo");
        if (kind == "dump") store.AddEntry(id, null, null, "flash", "Saved " + (string)f["name"]!, (note is { Length: > 0 } ? note + ". " : "") + $"{(long)f["size"]!:N0} bytes. SHA-256 {(string)f["sha256"]!}", null, (long)f["id"]!);
        live.Send("entries", id);
        return J(new JsonObject { ["ok"] = true, ["value"] = f });
    }

    static bool Image(string name) => Path.GetExtension(name).ToLowerInvariant() is ".png" or ".jpg" or ".jpeg" or ".webp" or ".gif" or ".bmp";

    [HttpPut("files/{id:long}")] public IActionResult EditFile(long id, [FromBody] JsonObject body) { store.UpdateFile(id, body); return Ok2(); }
    [HttpDelete("files/{id:long}")] public IActionResult DeleteFile(long id) { store.DeleteFile(id); return Ok2(); }

    [HttpGet("/files/{id:long}")]
    public IActionResult Serve(long id, bool download)
    {
        var path = store.FilePath(id);
        if (path == null) return NotFound();
        var type = Path.GetExtension(path).ToLowerInvariant() switch { ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".webp" => "image/webp", ".gif" => "image/gif", ".bmp" => "image/bmp", ".pdf" => "application/pdf", _ => "application/octet-stream" };
        return download || type == "application/octet-stream" ? PhysicalFile(path, type, Path.GetFileName(path)) : PhysicalFile(path, type, true);
    }

    [HttpPost("reveal")]
    public IActionResult Reveal([FromBody] JsonObject body)
    {
        var path = (long?)body["file"] is long f ? store.FilePath(f) : (long?)body["repair"] is long r && store.RepairRow(r) is { } row ? Path.Combine(store.Root, "Repairs", row.Folder) : store.Root;
        if (path == null) return No("That file is no longer there.", 404);
        if (OperatingSystem.IsWindows()) Process.Start("explorer.exe", System.IO.File.Exists(path) ? $"/select,\"{path}\"" : $"\"{path}\"");
        return Ok2(path);
    }

    public static readonly string Build = File_();
    static string File_() => System.IO.File.GetLastWriteTimeUtc(typeof(ApiController).Assembly.Location is { Length: > 0 } p ? p : Environment.ProcessPath!).Ticks.ToString("x")[^8..];
    static readonly string[] Keys = ["shop", "overlay", "reports", "looks", "ui", "types", "label", "keys", "scenes", "updates", "benches", "menu", "papers", "layouts", "checklists", "sitehint", "attention", "simple", "welcome"];
    [HttpGet("settings/{key}")] public IActionResult Setting(string key) => !Keys.Contains(key) ? NotFound() : J(key == "benches" ? Benches.List(store) : store.Setting(key));

    [HttpPut("settings/{key}")]
    public async Task<IActionResult> SaveSetting(string key)
    {
        if (!Keys.Contains(key)) return NotFound();
        using var r = new StreamReader(Request.Body);
        var text = await r.ReadToEndAsync();
        if (text.Length > 12 << 20) return No("That is too big to save. Use a smaller logo.");
        store.SaveSetting(key, JsonNode.Parse(text));
        if (key is "shop" or "overlay") Push();
        if (key is "benches" or "menu" or "simple") live.Send(key, store.Setting(key)?.DeepClone());
        if (key == "keys") keys.Reload();
        if (key == "scenes") link.Reload();
        if (key == "ui") live.Send("ui", store.Setting("ui")?.DeepClone());
        return Ok2();
    }

    string LangDir => Path.Combine(store.Root, "Languages");
    static string BuiltIn => Path.Combine(AppContext.BaseDirectory, "wwwroot", "lang");
    static JsonObject? ReadLang(string path)
    {
        try { return System.IO.File.Exists(path) ? JsonNode.Parse(System.IO.File.ReadAllText(path)) as JsonObject : null; }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException) { return null; }
    }
    static bool IsCode(string c) => System.Text.RegularExpressions.Regex.IsMatch(c, "^[a-z]{2,3}(-[a-z0-9]{2,8})?$");
    static string? Text(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    JsonObject? Language(string code)
    {
        var a = ReadLang(Path.Combine(BuiltIn, code + ".json"));
        var b = ReadLang(Path.Combine(LangDir, code + ".json"));
        if (a == null && b == null) return null;
        var all = new JsonObject();
        foreach (var part in new[] { a, b }) if (part != null) foreach (var (k, v) in part) if (Text(v) is { Length: > 0 } t) all[k] = t;
        return all;
    }

    [HttpGet("~/ui/prefs.js")]
    public IActionResult UiPrefs()
    {
        var codes = new[] { BuiltIn, LangDir }.Where(Directory.Exists).SelectMany(d => Directory.GetFiles(d, "*.json")).Select(f => Path.GetFileNameWithoutExtension(f).ToLowerInvariant())
            .Where(c => c != "en" && IsCode(c)).Distinct().Order();
        var langs = new JsonArray([.. codes.Select(c => Language(c) is { } l ? new JsonObject { ["code"] = c, ["name"] = Text(l["_name"]) ?? c } : null).Where(x => x != null)]);
        return Content("window.UIP=" + new JsonObject { ["prefs"] = store.Setting("ui")?.DeepClone(), ["langs"] = langs, ["steps"] = store.StepsJson(), ["simple"] = store.Setting("simple")?.DeepClone() }.ToJsonString() + ";", "text/javascript; charset=utf-8");
    }

    [HttpGet("~/ui/lang/{code}.js")]
    public IActionResult UiLang(string code) => Content("window.DICT=" + ((IsCode(code) ? Language(code) : null)?.ToJsonString() ?? "null") + ";", "text/javascript; charset=utf-8");

    [HttpPost("languages")]
    public IActionResult Languages()
    {
        Directory.CreateDirectory(LangDir);
        foreach (var f in Directory.GetFiles(BuiltIn, "*.txt")) System.IO.File.Copy(f, Path.Combine(LangDir, Path.GetFileName(f)), true);
        if (OperatingSystem.IsWindows()) Process.Start("explorer.exe", $"\"{LangDir}\"");
        return Ok2(LangDir);
    }

    [HttpPost("live")] public IActionResult Reading([FromBody] JsonObject body) { live.Send("live", body); return Ok2(); }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte[]> _pictures = new();
    static long _pictureAt;

    [HttpPost("live/picture")]
    public async Task<IActionResult> LivePicture([FromQuery] string? k)
    {
        using var ms = new MemoryStream();
        var buf = new byte[1 << 16];
        for (int n; (n = await Request.Body.ReadAsync(buf)) > 0;) { ms.Write(buf, 0, n); if (ms.Length > 4 << 20) return No("That picture is too big."); }
        var b = ms.ToArray();
        if (b.Length < 4 || b[0] != 0xFF || b[1] != 0xD8) return No("That is not a JPEG.");
        k = k == "thermal" ? k : "micro";
        _pictures[k] = b;
        live.Send("picture", new JsonObject { ["n"] = Interlocked.Increment(ref _pictureAt), ["k"] = k });
        return Ok2();
    }

    [HttpGet("live/picture")] public IActionResult Picture_([FromQuery] string? k) => _pictures.TryGetValue(k ?? "micro", out var b) ? File(b, "image/jpeg") : NotFound();

    [HttpPost("backup")]
    public IActionResult Backup()
    {
        var path = store.BackupTo(Path.Combine(store.Root, "Backups", $"bench {DateTime.Now:yyyy-MM-dd HHmmss} manual.db"));
        return Ok2(path);
    }

    [HttpPost("quit")] public IActionResult Quit() { _ = Task.Delay(300).ContinueWith(_ => life.StopApplication()); return Ok2(); }

    [HttpGet("obs")] public IActionResult ObsConfig() => J(obs.Config());
    [HttpPut("obs")] public IActionResult ObsSave([FromBody] JsonObject body) { obs.Save(body); link.Reload(); return Ok2(); }
    [HttpGet("obs/status")] public async Task<IActionResult> ObsStatus() => J(await obs.Status());
    [HttpPost("obs/overlay")] public async Task<IActionResult> ObsOverlay([FromBody] JsonObject body) { var scene = await obs.AddOverlay($"http://localhost:{HttpContext.Connection.LocalPort}/overlay", (bool?)body["fresh"] == true); link.Reload(); return Ok2(scene); }

    static readonly Dictionary<string, string> PicTypes = new() { [".png"] = "image/png", [".jpg"] = "image/jpeg", [".gif"] = "image/gif", [".webp"] = "image/webp" };
    string PicDir => Path.Combine(store.Root, "Overlay pictures");

    [HttpGet("overlay/pictures")]
    public IActionResult Pictures() => J(new JsonArray(Directory.Exists(PicDir) ? [.. new DirectoryInfo(PicDir).GetFiles().Where(f => PicTypes.ContainsKey(f.Extension)).OrderByDescending(f => f.LastWriteTimeUtc).Select(f => JsonValue.Create("/overlay-pictures/" + f.Name))] : []));

    [HttpPost("overlay/pictures")]
    public async Task<IActionResult> AddPicture([FromForm] IFormFile file)
    {
        if (file.Length > 25 << 20) return No("That picture is over 25 MB. Use a smaller one.");
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var b = ms.ToArray();
        var ext = b.AsSpan().StartsWith<byte>([0x89, 0x50, 0x4E, 0x47]) ? ".png" : b.AsSpan().StartsWith<byte>([0xFF, 0xD8, 0xFF]) ? ".jpg" : b.AsSpan().StartsWith("GIF8"u8) ? ".gif" : b.Length > 12 && b.AsSpan(0, 4).SequenceEqual("RIFF"u8) && b.AsSpan(8, 4).SequenceEqual("WEBP"u8) ? ".webp" : "";
        if (ext == "") return No("Use a PNG, JPG, GIF or WebP picture.");
        Directory.CreateDirectory(PicDir);
        var name = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(b))[..20] + ext;
        await System.IO.File.WriteAllBytesAsync(Path.Combine(PicDir, name), b);
        return Ok2("/overlay-pictures/" + name);
    }

    [HttpDelete("overlay/pictures/{name}")]
    public IActionResult RemovePicture(string name)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"^[0-9a-f]{20}\.(png|jpg|gif|webp)$")) return NotFound();
        System.IO.File.Delete(Path.Combine(PicDir, name));
        return Ok2();
    }

    [HttpGet("/overlay-pictures/{name}")]
    public IActionResult Picture(string name)
    {
        var path = Path.Combine(PicDir, name);
        return System.Text.RegularExpressions.Regex.IsMatch(name, @"^[0-9a-f]{20}\.(png|jpg|gif|webp)$") && System.IO.File.Exists(path) ? PhysicalFile(path, PicTypes[Path.GetExtension(name)]) : NotFound();
    }

    [HttpGet("obs/camera")] public async Task<IActionResult> Camera() => File((await obs.Shot(false)).Png, "image/png");

    [HttpPost("obs/shot")]
    public async Task<IActionResult> Shot([FromBody] JsonObject body)
    {
        var over = (bool?)body["overlays"] == true;
        if (store.ActiveId is not long id) return No("Open a repair first, so the picture has somewhere to go.");
        var (png, from) = await obs.Shot(over);
        var name = $"{DateTime.Now:yyyy-MM-dd HHmmss} {(over ? "with overlays" : "clean")}.png";
        using var ms = new MemoryStream(png);
        var f = await store.SaveFile(id, "screenshot", name, ms, Store.Cut((string?)body["note"], 1000), false);
        live.Send("entries", id);
        return J(new JsonObject { ["ok"] = true, ["value"] = f, ["from"] = from });
    }

    [HttpGet("social")] public IActionResult SocialConfig() => J(social.Config());
    [HttpPut("social")] public IActionResult SocialSave([FromBody] JsonObject body) { social.Save(body); return Ok2(); }
    [HttpGet("social/state")] public IActionResult SocialState() => J(social.State());

    [HttpPost("social/count")]
    public IActionResult SocialCount([FromBody] JsonObject body)
    {
        if ((string?)body["id"] is not { Length: > 0 and < 40 } id) return No("Which counter?");
        social.SetCount(id, (long?)body["add"], (long?)body["set"]);
        return Ok2();
    }

    [HttpPost("social/alert")] public IActionResult SocialAlert([FromBody] JsonObject body) { social.Alert(Store.Cut((string?)body["kind"], 20), (string?)body["user"] ?? "", (string?)body["text"] ?? "", ""); return Ok2(); }

    [HttpGet("emmc/disks")] public IActionResult Disks() => new JsonResult(Emmc.Disks());
    [HttpGet("emmc/job")] public IActionResult EmmcJob() => J(emmc.Status());
    [HttpPost("emmc/stop")] public IActionResult EmmcStop() { emmc.Cancel(); return Ok2(); }

    [HttpPost("emmc/read")]
    public IActionResult EmmcRead([FromBody] JsonObject body)
    {
        if (store.ActiveId is not long id) return No("Open a repair first, so the backup has somewhere to go.");
        return emmc.Start((int?)body["disk"] ?? -1, id, Store.Cut((string?)body["label"], 60), (bool?)body["verify"] != false) is string e ? No(e) : Ok2();
    }

    [HttpGet("emmc/images")]
    public IActionResult EmmcImages() => J(new JsonArray(store.ActiveId is long id ? [.. ((JsonArray)store.Repair(id)!["files"]!).OfType<JsonObject>().Where(f => (string?)f["kind"] is "dump" or "file").Select(f => new JsonObject { ["id"] = (long)f["id"]!, ["name"] = (string?)f["name"], ["size"] = (long)f["size"]! })] : []));

    [HttpPost("emmc/write")]
    public IActionResult EmmcWrite([FromBody] JsonObject body)
    {
        if (store.ActiveId is not long id) return No("Open a repair first, so the result has somewhere to go.");
        if ((string?)body["confirm"] != "WRITE") return No("Type WRITE to confirm.");
        var path = body["file"] is JsonValue v && v.TryGetValue<long>(out var file) ? store.FilePath(file) : ((string?)body["path"] ?? "").Trim().Trim('"');
        return emmc.StartWrite((int?)body["disk"] ?? -1, id, path ?? "", (bool?)body["noBackup"] == true) is string e ? No(e) : Ok2();
    }

    [HttpPost("repairs/{id:long}/pdf")]
    public async Task<IActionResult> Pdf(long id, [FromBody] JsonObject body)
    {
        var r = store.RepairRow(id);
        if (r == null) return No("That repair does not exist.", 404);
        var quote = (bool?)body["quote"] == true;
        var rel = store.NewPath(id, "report", $"{r.Number} {(quote ? "quote" : "report")}.pdf");
        await Browser.Pdf($"http://localhost:{HttpContext.Connection.LocalPort}/report/print/{id}?t={Uri.EscapeDataString((string?)body["template"] ?? "")}{(quote ? "&quote=1" : "")}", Path.Combine(store.Root, rel));
        var f = await store.Register(id, "report", rel, null, false);
        live.Send("entries", id);
        return J(new JsonObject { ["ok"] = true, ["value"] = f });
    }
}
