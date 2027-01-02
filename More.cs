using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed partial class Updates(Store store, Live live) : BackgroundService
{
    [LibraryImport("kernel32.dll")] private static partial int GetCurrentPackageFullName(ref int length, IntPtr name);

    static bool Packaged()
    {
        if (Environment.GetEnvironmentVariable("BENCH_STORE") == "1") return true;
        if (!OperatingSystem.IsWindows()) return false;
        var n = 0;
        try { return GetCurrentPackageFullName(ref n, IntPtr.Zero) == 122; }
        catch (EntryPointNotFoundException) { return false; }
    }

    public static readonly bool FromStore = Packaged();

    static readonly string Pointer = Environment.GetEnvironmentVariable("BENCH_UPDATE_POINTER") ?? "https://circuitscope.co.uk/repair-bench.json";
    static readonly string GitHub = Environment.GetEnvironmentVariable("BENCH_UPDATE_API") ?? "https://api.github.com/";
    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15), MaxResponseContentBufferSize = 1 << 20 };

    public static Version Current => typeof(Store).Assembly.GetName().Version!;
    public string? Repo { get; private set; }
    public string? Newest { get; private set; }
    public DateTime? Checked { get; private set; }
    public string? TwitchClient { get; private set; }

    bool On => (bool?)(store.Setting("updates") as JsonObject)?["on"] != false;
    static Version Three(Version v) => new(v.Major, v.Minor, Math.Max(0, v.Build));

    public JsonObject State()
    {
        var newer = Version.TryParse(Newest, out var v) && Three(v) > Three(Current);
        return new JsonObject
        {
            ["store"] = FromStore, ["on"] = On, ["current"] = Current.ToString(3), ["newest"] = newer ? Newest : null, ["checked"] = Checked?.ToString("o"), ["known"] = Repo != null,
            ["page"] = Repo == null ? null : $"https://github.com/{Repo}/releases/latest", ["problems"] = Repo == null ? "https://circuitscope.co.uk/contact" : $"https://github.com/{Repo}/issues",
        };
    }

    public async Task<string?> Check(CancellationToken ct)
    {
        try
        {
            async Task<JsonObject?> Get(string url)
            {
                using var q = new HttpRequestMessage(HttpMethod.Get, url);
                q.Headers.UserAgent.ParseAdd("CircuitScope-Repair-Bench/" + Current.ToString(3));
                q.Headers.Accept.ParseAdd("application/json");
                using var r = await _http.SendAsync(q, ct);
                return r.IsSuccessStatusCode ? JsonNode.Parse(await r.Content.ReadAsStringAsync(ct)) as JsonObject : null;
            }
            var pointer = await Get(Pointer);
            if (pointer?["twitch"]?.ToString() is { } tw && Regex.IsMatch(tw, "^[a-z0-9]{20,40}$")) TwitchClient = tw;
            var repo = pointer?["repo"]?.ToString() ?? "";
            if (!Regex.IsMatch(repo, "^[A-Za-z0-9-]{1,39}/circuitscope-repair-bench$")) return "There is no update address yet.";
            Repo = repo;
            if (FromStore) return null;
            var tag = (await Get(GitHub + "repos/" + repo + "/releases/latest"))?["tag_name"]?.ToString().TrimStart('v') ?? "";
            if (!Version.TryParse(tag, out _)) return "The update check did not get an answer. Try again later.";
            Newest = tag;
            Checked = DateTime.UtcNow;
            live.Send("update", State());
            return null;
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested) { return "The update check did not get an answer. Try again later."; }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(8), stop);
            while (true)
            {
                if (On) await Check(stop);
                await Task.Delay(TimeSpan.FromHours(24), stop);
            }
        }
        catch (OperationCanceledException) { }
    }
}

[ApiController, Route("api")]
public sealed class MoreController(Store store, Live live, Obs obs, Social social, Updates updates, Actions actions, Hotkeys keys, ObsLink scenes, IWebHostEnvironment env, ILogger<MoreController> log) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };
    static IActionResult Ok2(object? extra = null) => new JsonResult(new { ok = true, value = extra });
    static IActionResult No(string error, int code = 400) => new JsonResult(new { ok = false, error }) { StatusCode = code };

    [HttpGet("update")] public IActionResult Update() => J(updates.State());
    [HttpPost("update")] public async Task<IActionResult> CheckNow(CancellationToken ct) => await updates.Check(ct) is string e ? No(e) : J(updates.State());

    [HttpPost("bench")] public IActionResult Bench([FromBody] JsonObject body) => actions.Bench((string?)body["id"] ?? "") ? Ok2() : No("That bench layout no longer exists.");
    [HttpDelete("bench")] public IActionResult BenchReset() { store.SaveSetting("benches", null); live.Send("benches", null); return Ok2(); }
    [HttpPost("obs/scene")] public async Task<IActionResult> Scene([FromBody] JsonObject body) { await obs.Scene((string?)body["name"] ?? ""); return Ok2(); }

    [HttpGet("backups")] public IActionResult Backups() => J(store.Backups());

    [HttpPost("backups/restore")]
    public IActionResult Restore([FromBody] JsonObject body)
    {
        if (store.Restore((string?)body["name"] ?? "") is string e) return No(e);
        Benches.Upgrade(store);
        actions.Push();
        live.Send("ui", store.Setting("ui")?.DeepClone());
        keys.Reload();
        scenes.Reload();
        return Ok2();
    }

    [HttpPost("backups/add")]
    public async Task<IActionResult> Add([FromForm] IFormFile file)
    {
        var temp = Path.GetTempFileName();
        try
        {
            await using (var f = System.IO.File.Create(temp)) await file.CopyToAsync(f);
            return store.AddBackup(temp) is string e ? No(e) : Ok2();
        }
        finally { System.IO.File.Delete(temp); }
    }

    [HttpPost("page-error")]
    public IActionResult PageError([FromBody] JsonObject body)
    {
        var text = Regex.Replace(Store.Cut((string?)body["text"], 1500), @"\s+", " ");
        if (text != "") log.LogWarning("Page {Page}: {Text}", Store.Cut((string?)body["page"], 60), text);
        return Ok2();
    }

    static string Mask(string text, IEnumerable<string> words, string root)
    {
        text = text.Replace(root, "[data folder]", StringComparison.OrdinalIgnoreCase);
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (home.Length > 3) text = text.Replace(home, "[user folder]", StringComparison.OrdinalIgnoreCase);
        foreach (var w in words.Append(Environment.UserName).Append(Environment.MachineName).Where(w => w.Length > 3).Distinct().OrderByDescending(w => w.Length)) text = text.Replace(w, "[removed]", StringComparison.OrdinalIgnoreCase);
        text = Regex.Replace(text, @"[\w.+-]+@[\w-]+\.[\w.-]+", "[email]");
        return Regex.Replace(text, @"(?<![\w-])\+?\d(?:[ ()]?\d){9,14}(?![\w-])", "[number]");
    }

    [HttpGet("problem")]
    public async Task<IActionResult> Problem()
    {
        var b = new StringBuilder();
        var n = store.Counts();
        var o = store.Setting("overlay") as JsonObject;
        b.AppendLine($"Repair Bench {Updates.Current.ToString(3)}");
        b.AppendLine($"Made {DateTime.Now:yyyy-MM-dd HH:mm}");
        b.AppendLine($"{RuntimeInformation.OSDescription.Trim()}, {RuntimeInformation.OSArchitecture}");
        b.AppendLine($"Browser for PDFs: {Path.GetFileName(Browser.Find() ?? "none")}");
        b.AppendLine($"Repairs {n.Repairs}, customers {n.Customers}, results {n.Entries}, files {n.Files}");
        b.AppendLine($"Free space: {Free()}");
        b.AppendLine($"OBS scenes: {scenes.Status}. Hotkeys: {string.Join(", ", keys.State()["keys"]!.AsObject().Select(x => x.Key + " " + x.Value))}");
        b.AppendLine($"Chat and counters: {string.Join(", ", (social.State()["status"] as JsonObject ?? []).Select(x => x.Key + " " + x.Value))}");
        b.AppendLine($"Stream extras: {string.Join(", ", (o?["widgets"] as JsonArray ?? []).OfType<JsonObject>().Select(w => (string?)w["type"] + ((bool?)w["on"] == true ? "" : " (off)")))}");
        try { var s = await obs.Status(); b.AppendLine($"OBS {(string?)s["version"]}, {s["width"]} x {s["height"]}"); }
        catch (Exception e) when (e is ObsError or System.Net.WebSockets.WebSocketException) { b.AppendLine("OBS: " + e.Message); }
        b.AppendLine().AppendLine("Recent problems in the log");
        var path = Path.Combine(store.Root, "bench.log");
        string[] lines = [];
        try { if (System.IO.File.Exists(path)) { using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite); using var r = new StreamReader(f); lines = (await r.ReadToEndAsync()).Split('\n'); } }
        catch (IOException) { }
        var tail = string.Join('\n', lines.TakeLast(150)).Trim();
        b.AppendLine(tail == "" ? "None" : tail);
        return J(new JsonObject { ["text"] = Mask(b.ToString(), store.PrivateWords(), store.Root), ["page"] = updates.State()["problems"]!.DeepClone() });

        string Free() { try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(store.Root))!).AvailableFreeSpace / (1 << 30) + " GB"; } catch (Exception e) when (e is IOException or ArgumentException or UnauthorizedAccessException) { return "unknown"; } }
    }

    [HttpGet("repairs/export")] public IActionResult Export() => J(store.Export());
    [HttpGet("repairs/find")] public IActionResult Find(string? number) => J(new JsonObject { ["id"] = store.FindNumber((number ?? "").Trim()) });

    [HttpPost("repairs/{id:long}/timer")]
    public IActionResult Timer(long id, [FromBody] JsonObject body)
    {
        if (!store.Timer(id, (string?)body["do"] ?? "", (long?)body["secs"] ?? 0)) return No("That repair does not exist.", 404);
        if (store.ActiveId == id) actions.Push();
        return J(new JsonObject { ["ok"] = true, ["value"] = store.Repair(id)!["timer"]?.DeepClone() });
    }

    [HttpPost("do/{what}")] public async Task<IActionResult> Do(string what) => await actions.Do(what) is string e ? No(e) : Ok2();
    [HttpGet("keys/state")] public IActionResult KeyState() => J(keys.State());
    [HttpGet("scenes/state")] public IActionResult SceneState() => J(new JsonObject { ["status"] = scenes.Status, ["scene"] = scenes.Scene });
    [HttpGet("obs/link")] public IActionResult Link() => J(scenes.State());
    [HttpPost("obs/turn-on")] public async Task<IActionResult> TurnOn() { var e = await scenes.TurnOn(); return e == null ? J(scenes.State()) : No(e); }

    [HttpGet("verkly")]
    public IActionResult Verkly([FromServices] Connect link)
    {
        if (link.Has("verkly")) return J(null);
        var dir = Path.Combine(env.WebRootPath, "img", "verkly");
        return J(new JsonArray(Directory.Exists(dir) ? [.. Directory.GetFiles(dir).Where(f => Path.GetExtension(f).ToLowerInvariant() is ".webp" or ".png" or ".jpg").Order().Select(f => JsonValue.Create("/img/verkly/" + Path.GetFileName(f)))] : []));
    }
}
