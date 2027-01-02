using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed class Site(Store store)
{
    public static readonly string Home = (Environment.GetEnvironmentVariable("BENCH_SITE") ?? "https://circuitscope.co.uk").TrimEnd('/');
    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(60) };
    string _secret = "";

    static string Hash(string s) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(s)));
    string Key => Obs.Unprotect((store.Setting("site") as JsonObject)?["key"]?.ToString() ?? "");
    public bool On => (store.Setting("site") as JsonObject)?["key"]?.ToString() is { Length: > 0 };

    public JsonObject Begin()
    {
        _secret = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        var c = Hash(_secret);
        var code = Hash("code:" + c).ToUpperInvariant();
        return new JsonObject { ["url"] = $"{Home}/account/repair-bench?c={c}", ["code"] = code[..3] + "-" + code[3..6] };
    }

    public async Task<JsonObject> Finish()
    {
        if (_secret == "") return new JsonObject { ["waiting"] = false };
        var r = await Send(HttpMethod.Post, "token", new JsonObject { ["secret"] = _secret }, false);
        if ((string?)r["key"] is not { } key) return new JsonObject { ["waiting"] = true };
        _secret = "";
        store.SaveSetting("site", new JsonObject { ["key"] = Obs.Protect(key) });
        var me = await Me();
        return new JsonObject { ["waiting"] = false, ["name"] = (string?)me["name"] };
    }

    public async Task<JsonObject> Me()
    {
        if (!On) return new JsonObject { ["on"] = false };
        var r = await Send(HttpMethod.Get, "me", null);
        return new JsonObject { ["on"] = true, ["name"] = (string?)r["name"], ["canShare"] = (bool?)r["canShare"] == true };
    }

    public async Task Unlink()
    {
        if (On) try { await Send(HttpMethod.Post, "unlink", new JsonObject()); } catch (InvalidOperationException) { }
        store.SaveSetting("site", null);
    }

    public async Task<JsonObject> Send(HttpMethod how, string path, JsonNode? body, bool key = true) => await Send(how, path, body == null ? null : new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"), key);

    async Task<JsonObject> Send(HttpMethod how, string path, HttpContent? body, bool key)
    {
        if (key && !On) throw new InvalidOperationException("Link your CircuitScope account first.");
        using var q = new HttpRequestMessage(how, $"{Home}/api/bench/{path}") { Content = body };
        q.Headers.UserAgent.ParseAdd("CircuitScope-Repair-Bench/" + Updates.Current.ToString(3));
        q.Headers.Accept.ParseAdd("application/json");
        if (key) q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Key);
        try
        {
            using var r = await _http.SendAsync(q);
            var text = await r.Content.ReadAsStringAsync();
            JsonObject? o = null;
            try { o = JsonNode.Parse(text) as JsonObject; } catch (JsonException) { }
            if (key && (int)r.StatusCode == 401 && o != null) { store.SaveSetting("site", null); throw new InvalidOperationException((string?)o["error"] ?? "Link your CircuitScope account again."); }
            if (o == null) throw new InvalidOperationException((int)r.StatusCode == 404 ? "CircuitScope does not have this feature yet. Try again after the website is updated." : "CircuitScope did not answer properly. Try again later.");
            if (!r.IsSuccessStatusCode || (bool?)o["ok"] == false) throw new InvalidOperationException((string?)o["error"] ?? "CircuitScope did not accept that.");
            return o;
        }
        catch (HttpRequestException) { throw new InvalidOperationException("CircuitScope could not be reached. Check the internet connection."); }
        catch (TaskCanceledException) { throw new InvalidOperationException("CircuitScope took too long to answer."); }
    }

    string Cache(long board) => Path.Combine(store.Root, "CircuitScope", $"board-{board}.json");

    public async Task<JsonObject> Expected(long board, bool fresh)
    {
        var path = Cache(board);
        var have = File.Exists(path);
        if (have && (!fresh && DateTime.UtcNow - File.GetLastWriteTimeUtc(path) < TimeSpan.FromHours(12) || !On)) return (JsonObject)JsonNode.Parse(await File.ReadAllTextAsync(path))!;
        try
        {
            var o = await Send(HttpMethod.Get, $"boards/{board}/expected", null);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            await File.WriteAllTextAsync(path, o.ToJsonString());
            return o;
        }
        catch (InvalidOperationException) when (have) { return (JsonObject)JsonNode.Parse(await File.ReadAllTextAsync(path))!; }
    }

    public async Task<JsonObject> Share(JsonObject b)
    {
        var fault = (long?)b["faultId"] ?? 0;
        var id = (long?)b["repair"] ?? 0;
        var r = fault > 0 ? store.Fault(fault) ?? throw new InvalidOperationException("That fault is no longer in the library.") : store.Repair(id) ?? throw new InvalidOperationException("That repair does not exist.");
        if (r["board"]?["id"] is null) throw new InvalidOperationException("Choose the board first.");
        var board = (long)r["board"]!["id"]!;
        var photos = new JsonArray();
        var pics = fault > 0 ? ((JsonArray)r["pictures"]!).Select(p => (string?)p?["file"] ?? "").ToHashSet() : [];
        var mine = (r["files"] as JsonArray ?? []).OfType<JsonObject>().Where(f => (string?)f["kind"] is "photo" or "screenshot").ToDictionary(f => (long)f["id"]!);
        foreach (var p in (b["photos"] as JsonArray ?? []).OfType<JsonObject>().Take(20))
        {
            string? path;
            if (fault > 0) path = p["file"]?.ToString() is { } n && pics.Contains(n) && Store.PictureName().IsMatch(n) ? Path.Combine(store.FaultDir, n) : null;
            else path = p["id"] is JsonValue v && v.TryGetValue<long>(out var file) && mine.ContainsKey(file) ? store.FilePath(file) : null;
            if (path == null || !File.Exists(path)) continue;
            using var form = new MultipartFormDataContent();
            var part = new ByteArrayContent(await File.ReadAllBytesAsync(path));
            part.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
            form.Add(part, "file", "photo" + Path.GetExtension(path).ToLowerInvariant());
            var sent = await Send(HttpMethod.Post, "photo", form, true);
            photos.Add(new JsonObject { ["url"] = (string?)sent["url"], ["w"] = (int?)p["w"] ?? 0, ["h"] = (int?)p["h"] ?? 0, ["caption"] = p["caption"]?.ToString() });
        }
        var body = new JsonObject { ["log"] = (long?)r["shared"]?["log"], ["board"] = board, ["device"] = b["device"]?.ToString(), ["title"] = b["title"]?.ToString(), ["fault"] = b["fault"]?.ToString(), ["summary"] = b["summary"]?.ToString(), ["outcome"] = b["outcome"]?.ToString(), ["photos"] = photos, ["parts"] = b["parts"]?.DeepClone(), ["readings"] = b["lines"]?.DeepClone() };
        var done = await Send(HttpMethod.Post, "repairs", body);
        Keep(fault, id, new JsonObject { ["log"] = (long?)done["log"], ["url"] = Home + (string?)done["url"], ["status"] = "pending", ["at"] = DateTime.UtcNow.ToString("o") });
        JsonObject? reads = null;
        if (b["readings"] is JsonArray { Count: > 0 } list) reads = await Send(HttpMethod.Post, $"boards/{board}/readings", new JsonObject { ["note"] = "After a repair, from Repair Bench", ["readings"] = list.DeepClone() });
        return new JsonObject { ["ok"] = true, ["url"] = Home + (string?)done["url"], ["readings"] = reads };
    }

    void Keep(long fault, long repair, JsonObject? shared)
    {
        if (fault > 0) store.FaultLink(fault, shared);
        else store.Update(repair, new JsonObject { ["shared"] = shared });
    }

    public async Task<JsonObject> Status(long id, long fault = 0)
    {
        var r = fault > 0 ? store.Fault(fault) : store.Repair(id);
        if (r?["shared"]?["log"] is null) return new JsonObject { ["shared"] = false };
        var s = await Send(HttpMethod.Get, $"repairs/{(long)r["shared"]!["log"]!}", null);
        var status = (bool?)s["shared"] == true ? (string?)s["status"] ?? "" : "removed";
        if (status != (string?)r["shared"]!["status"]) { var sh = (JsonObject)r["shared"]!.DeepClone(); sh["status"] = status; Keep(fault, id, sh); }
        return new JsonObject { ["shared"] = true, ["status"] = status, ["url"] = (string?)r["shared"]!["url"] };
    }

    public async Task TakeDown(long id, long fault = 0)
    {
        if ((fault > 0 ? store.Fault(fault) : store.Repair(id))?["shared"]?["log"] is { } log) await Send(HttpMethod.Post, $"repairs/{(long)log}/remove", new JsonObject());
        Keep(fault, id, null);
    }
}

[ApiController, Route("api/site")]
public sealed class SiteController(Site site, ObsLink link) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };

    [HttpGet("")] public async Task<IActionResult> Get() => J(await site.Me());
    [HttpPost("link")] public IActionResult Link() => J(site.Begin());
    [HttpPost("finish")] public async Task<IActionResult> Finish() => J(await site.Finish());
    [HttpDelete("")] public async Task<IActionResult> Unlink() { await site.Unlink(); return J(new JsonObject { ["ok"] = true }); }
    [HttpGet("boards")] public async Task<IActionResult> Boards(string? q) => J(await site.Send(HttpMethod.Get, "boards?q=" + Uri.EscapeDataString(q ?? ""), null));
    [HttpGet("boards/{id:long}")] public async Task<IActionResult> Expected(long id, bool fresh) => J(await site.Expected(id, fresh));
    [HttpPost("share")] public async Task<IActionResult> Share([FromBody] JsonObject b) => J(await site.Share(b));
    [HttpGet("shared/{id:long}")] public async Task<IActionResult> Status(long id) => J(await site.Status(id));
    [HttpDelete("shared/{id:long}")] public async Task<IActionResult> TakeDown(long id) { await site.TakeDown(id); return J(new JsonObject { ["ok"] = true }); }

    [HttpGet("fault/{id:long}")] public async Task<IActionResult> FaultStatus(long id) => J(await site.Status(0, id));
    [HttpDelete("fault/{id:long}")] public async Task<IActionResult> FaultDown(long id) { await site.TakeDown(0, id); return J(new JsonObject { ["ok"] = true }); }

    [HttpPut("/api/obs/dock")] public IActionResult Dock([FromBody] JsonObject b) { link.SetDock((bool?)b["on"] != false, (bool?)b["again"] == true); return J(new JsonObject { ["ok"] = true }); }
}
