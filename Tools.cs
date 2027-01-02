using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public record BoardPick(int Id, string Name)
{
    public string Label => Name;
}

public sealed class ToolsController(Store store, Live live, IWebHostEnvironment env) : Controller
{
    static readonly BoardPick[] Ps5 = [new(1, "PlayStation 5"), new(11, "PlayStation 5 Pro")];
    static readonly BoardPick[] Ps4 = [new(2, "PlayStation 4"), new(12, "PlayStation 4 Pro")];
    static readonly BoardPick[] Ps3 = [new(3, "PlayStation 3")];
    static readonly BoardPick[] Xb = [new(4, "Xbox One"), new(14, "Xbox One S"), new(15, "Xbox One X"), new(5, "Xbox Series X"), new(16, "Xbox Series S")];
    static readonly BoardPick[] X3 = [new(6, "Xbox 360")];
    static BoardPick? Pick(int id) => Ps5.Concat(Ps4).Concat(Ps3).Concat(Xb).Concat(X3).FirstOrDefault(b => b.Id == id);

    public static readonly string[] Pages = ["home", "repairs", "customers", "faults", "tools/scope", "tools/meter", "tools/power", "tools/usb", "tools/plug", "tools/uart", "tools/uart/ps5", "tools/uart/ps4", "tools/uart/ps3", "tools/uart/xbox", "tools/uart/x360", "tools/controller", "tools/flash", "tools/nor-checker", "tools/microscope", "tools/thermal", "tools/iron", "tools/board", "tools/emmc", "stream", "report", "setup", "help", "circuitscope", "tools"];

    static readonly bool Bare = Environment.GetEnvironmentVariable("BENCH_BARE") == "1";
    IActionResult Page(string view) => Bare || Request.Headers["Sec-Fetch-Dest"].ToString() is "iframe" or "frame" ? View(view) : View("~/Views/Pages/Shell.cshtml");

    IActionResult Tool(string view, string key, BoardPick[]? boards = null, string? console = null)
    {
        ViewBag.Boards = boards?.ToList();
        ViewBag.Selected = boards?[0].Id;
        ViewBag.Console = console;
        ViewData["Tool"] = key;
        return Page("~/Views/Tools/" + view + ".cshtml");
    }

    [HttpGet("tools/controller")] public IActionResult Controller_() => Tool("Controller", "controller");
    [HttpGet("tools/meter")] public IActionResult Meter() => Tool("Meter", "meter");
    [HttpGet("tools/power")] public IActionResult Power() => PowerPage("power");
    [HttpGet("tools/usb")] public IActionResult Usb() => PowerPage("usb");
    [HttpGet("tools/plug")] public IActionResult Plug() => PowerPage("plug");
    IActionResult PowerPage(string group) { ViewBag.Group = group; return Tool("Power", "power"); }
    [HttpGet("tools/flash")] public IActionResult Flash() => Tool("Flash", "flash");
    [HttpGet("tools/nor-checker")] public IActionResult Nor() => Tool("NorChecker", "nor");
    [HttpGet("tools/microscope")] public IActionResult Microscope() => Tool("Microscope", "microscope");
    [HttpGet("tools/thermal")] public IActionResult Thermal() => Tool("Thermal", "thermal");
    [HttpGet("tools/iron")] public IActionResult Iron() => Tool("Iron", "iron");
    [HttpGet("tools/board")] public IActionResult BoardPage() => Tool("Board", "board");
    [HttpGet("tools/scope")] public IActionResult Scope() => Tool("Scope", "scope");
    [HttpGet("tools/emmc")] public IActionResult EmmcPage() => Tool("Emmc", "emmc");
    [HttpGet("tools/uart")] public IActionResult Monitor() => Tool("UartMonitor", "monitor");
    [HttpGet("tools/uart/ps5")] public IActionResult UPs5() => Tool("UartPs5", "ps5", Ps5, "ps5");
    [HttpGet("tools/uart/ps4")] public IActionResult UPs4() => Tool("UartPs5", "ps4", Ps4, "ps4");
    [HttpGet("tools/uart/ps3")] public IActionResult UPs3() => Tool("UartPs3", "ps3", Ps3);
    [HttpGet("tools/uart/xbox")] public IActionResult UXbox() => Tool("UartXbox", "xbox", Xb);
    [HttpGet("tools/uart/x360")] public IActionResult UX360() => Tool("UartX360", "x360", X3);

    [HttpGet("/"), HttpGet("home")] public IActionResult Home() => Page("~/Views/Pages/Home.cshtml");
    [HttpGet("repairs")] public IActionResult Repairs() => Page("~/Views/Pages/Repairs.cshtml");
    [HttpGet("customers")] public IActionResult Customers() => Page("~/Views/Pages/Customers.cshtml");
    [HttpGet("faults")] public IActionResult Faults() => Page("~/Views/Pages/Faults.cshtml");
    [HttpGet("welcome")] public IActionResult Welcome() => Page("~/Views/Pages/Welcome.cshtml");
    [HttpGet("help")] public IActionResult Help() => Page("~/Views/Pages/Help.cshtml");
    [HttpGet("repair/{id:long}")] public IActionResult Repair(long id) { ViewBag.Id = id; return Page("~/Views/Pages/Repair.cshtml"); }
    [HttpGet("tools")] public IActionResult All() => Page("~/Views/Pages/Tools.cshtml");
    [HttpGet("tools/log")] public IActionResult Log() => store.ActiveId is long id ? Redirect("/repair/" + id) : Redirect("/tools#unfiled");
    [HttpGet("stream")] public IActionResult Stream_() => Page("~/Views/Pages/Stream.cshtml");
    [HttpGet("report")] public IActionResult Report() => Page("~/Views/Pages/Report.cshtml");
    [HttpGet("circuitscope")] public IActionResult Site() => Page("~/Views/Pages/CircuitScope.cshtml");
    [HttpGet("setup")] public IActionResult Setup() => Page("~/Views/Pages/Setup.cshtml");
    [HttpGet("overlay")] public IActionResult Overlay() => PhysicalFile(Path.Combine(env.WebRootPath, "overlay.html"), "text/html");
    [HttpGet("dock/style")] public IActionResult DockStyle() { ViewBag.Dock = true; return View("~/Views/Pages/Stream.cshtml"); }
    [HttpGet("dock")] public IActionResult Dock() => PhysicalFile(Path.Combine(env.WebRootPath, "dock.html"), "text/html");
    [HttpGet("report/print/{id:long}")] public IActionResult Print(long id) => PhysicalFile(Path.Combine(env.WebRootPath, "print.html"), "text/html");

    public sealed class SaveReq { public string? Tool { get; set; } public string? DeviceName { get; set; } public string? Serial { get; set; } public string? Summary { get; set; } public string? Data { get; set; } public string? Notes { get; set; } }

    static readonly Dictionary<string, string> Names = new() { ["controller"] = "Controller test", ["meter"] = "Meter readings", ["power"] = "Current draw", ["scope"] = "Oscilloscope", ["flash"] = "Flash chip", ["ps5"] = "PS5 error log", ["ps4"] = "PS4 error log", ["ps3"] = "PS3 error log", ["xbox"] = "Xbox POST codes", ["x360"] = "Xbox 360 POST codes", ["board"] = "Board viewer", ["uart"] = "UART log" };

    static JsonNode? Parse(string? s) { try { return string.IsNullOrEmpty(s) ? null : JsonNode.Parse(s); } catch (JsonException) { return null; } }

    static (string Title, string Summary) Describe(SaveReq q)
    {
        var name = Names.GetValueOrDefault(q.Tool ?? "", "Result");
        var bits = new[] { q.Summary, q.Serial is { Length: > 0 } s ? "Serial " + s : null, q.Notes }.Where(x => !string.IsNullOrWhiteSpace(x));
        return (name + (string.IsNullOrWhiteSpace(q.DeviceName) ? "" : ": " + q.DeviceName.Trim()), string.Join(". ", bits));
    }

    [HttpPost("tools/log")]
    public IActionResult Save([FromBody] SaveReq q)
    {
        var (t, s) = Describe(q);
        var active = store.ActiveId;
        var id = store.AddEntry(active, null, null, q.Tool, t, s, Parse(q.Data), null);
        live.Send("entries", active);
        return Json(new { ok = true, id, url = active is long a ? "/repair/" + a : "/tools#unfiled" });
    }

    [HttpPost("tools/log/{id:long}/update")]
    public IActionResult Update(long id, [FromBody] SaveReq q)
    {
        var (t, s) = Describe(q);
        if (!store.UpdateEntry(id, new JsonObject { ["title"] = t, ["summary"] = s, ["data"] = Parse(q.Data) })) return Json(new { ok = false, gone = true });
        live.Send("entries", store.ActiveId);
        return Json(new { ok = true, id, url = store.ActiveId is long a ? "/repair/" + a : "/tools#unfiled" });
    }

    [HttpPost("tools/log/{id:long}/delete")] public IActionResult Delete(long id) { store.DeleteEntry(id); live.Send("entries", store.ActiveId); return Json(new { ok = true }); }

    [HttpPost("tools/log/{id:long}/attach")]
    public IActionResult Attach(long id, [FromBody] JsonObject e)
    {
        if (store.RepairRow(id) is not { Deleted: false }) return Json(new { ok = false, gone = true, error = "That repair is no longer open." });
        long? file = ((string?)e["image"] ?? "").StartsWith("/files/") && long.TryParse(((string)e["image"]!)[7..], out var f) ? f : null;
        store.AddEntry(id, Store.Cut((string?)e["id"], 40), (string?)e["t"], (string?)e["tool"], (string?)e["title"], (string?)e["summary"], e["data"], file);
        live.Send("entries", id);
        return Content(new JsonObject { ["ok"] = true, ["entry"] = e.DeepClone() }.ToJsonString(), "application/json");
    }

    [HttpPost("media/upload")]
    public async Task<IActionResult> Upload([FromForm] IFormFile file)
    {
        await using var s = file.OpenReadStream();
        var o = await store.SaveFile(store.ActiveId, "photo", file.FileName, s, null, true);
        return Json(new { url = (string)o["url"]! });
    }

    public const long BoardMax = 120_000_000;
    public static readonly string[] BoardTypes = [".brd", ".bdv", ".bvr", ".obv", ".txt", ".csv", ".tsv", ".pcb", ".pcbdoc", ".kicad_pcb", ".asc", ".cad", ".gcd", ".pos", ".xy", ".ipc", ".356", ".d356", ".xml", ".cvg", ".json", ".epro", ".zip", ".tgz", ".tar", ".gz", ".gbr", ".fz"];
    static readonly SemaphoreSlim BoardTurn = new(1, 1);

    [HttpPost("tools/board/open")]
    [RequestFormLimits(MultipartBodyLengthLimit = BoardMax + 1_000_000)]
    public async Task<IActionResult> OpenBoard([FromForm] IFormFile? file)
    {
        IActionResult Bad(string why) => Json(new { ok = false, error = why });
        if (file is not { Length: > 0 }) return Bad("Choose a file first.");
        if (file.Length > BoardMax) return Bad("That file is too big. The viewer takes files up to 120 MB.");
        var name = Path.GetFileName(file.FileName);
        if (!BoardTypes.Contains(Path.GetExtension(name).ToLowerInvariant())) return Bad("The viewer does not read that kind of file. It reads boardview files, PCB design files, pick-and-place CSVs, and zips of them.");
        await BoardTurn.WaitAsync(HttpContext.RequestAborted);
        try
        {
            using var ms = new MemoryStream((int)file.Length);
            await file.CopyToAsync(ms, HttpContext.RequestAborted);
            var r = await Task.Run(() => new Boards.BoardViewImportService().Parse(name, ms.ToArray()));
            return !r.Success || r.Components.Count == 0 ? Bad(r.Error ?? "No parts with positions were found in that file.") : Json(Boards.BoardPayload.From(name, r));
        }
        catch (Exception e) when (e is not OperationCanceledException) { return Bad("That file could not be read. It may be damaged, or in a format the viewer does not know."); }
        finally { if (file.Length > 10_000_000) HttpContext.Response.OnCompleted(() => { GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, true, true); return Task.CompletedTask; }); BoardTurn.Release(); }
    }

    [HttpGet("tools/controller/match")] public IActionResult Match() => Json(new { ok = true, boards = Array.Empty<object>() });
    [HttpGet("tools/uart/codes")]
    public IActionResult Codes(int board)
    {
        var p = Pick(board);
        return p == null ? NotFound() : Json(new { board = new { id = p.Id, name = p.Name, model = "", url = "/tools" }, codes = Known(board).Keys.Take(5000) });
    }

    sealed record CodeRow(string Code, string Title, string Fix, string Note);
    sealed record FixRow(string Key, string Title, string What, string[] Steps);
    static T[] Rows<T>(string rel)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "wwwroot", "data", rel);
        return System.IO.File.Exists(path) ? JsonSerializer.Deserialize<T[]>(System.IO.File.ReadAllText(path), JsonSerializerOptions.Web) ?? [] : [];
    }

    static readonly Dictionary<string, (string Title, string Fix, string Note)> Uart = Rows<CodeRow>("ps5nor/codes.json").ToDictionary(x => x.Code, x => (x.Title, x.Fix, x.Note));
    static readonly Dictionary<string, FixRow> Fixes = Rows<FixRow>("fixes/fixes.json").ToDictionary(x => x.Key);
    static Dictionary<string, (string Title, string Fix, string Note)> Known(int board) => Ps5.Any(b => b.Id == board) ? Uart : [];

    public sealed class LookupReq { public int BoardId { get; set; } public List<string>? Codes { get; set; } }

    [HttpPost("tools/uart/lookup")]
    public IActionResult Lookup([FromBody] LookupReq q)
    {
        var p = Pick(q.BoardId);
        if (p == null) return Json(new { ok = false, error = "Choose the console first." });
        var known = Known(q.BoardId);
        var results = (q.Codes ?? []).Select(c => (c ?? "").Trim().ToUpperInvariant()).Where(c => c.Length is > 0 and <= 40).Distinct().Take(60).Select(code =>
        {
            if (!known.TryGetValue(code, out var k)) return (object)new { code, found = false, reportUrl = "https://circuitscope.co.uk/boards" };
            var fixes = Fixes.TryGetValue(k.Fix, out var f) ? new[] { new { title = f.Title, description = f.What, solution = string.Join("\n", f.Steps.Select((s, i) => $"{i + 1}. {s}")), verified = false, confirms = 0 } } : [];
            return new { code, found = true, title = k.Title, description = k.Note, sourceName = "PS5 NOR Modifier (TheCod3r)", sourceUrl = "https://github.com/TheCod3rYouTube/PS5NorModifier", url = "https://circuitscope.co.uk/boards", fixes, guides = Array.Empty<object>(), parts = Array.Empty<object>() };
        });
        return Json(new { ok = true, board = new { id = p.Id, name = p.Name, url = "/tools" }, results });
    }

    [HttpPost("tools/uart/refs")] public IActionResult Refs() => Json(new { ok = false });

    private static readonly byte[] Sc2Tb = Convert.FromHexString("71f03f184c01c5ebc3f6a22a42ba9525");
        private static readonly byte[] Tb2Sc = Convert.FromHexString("907e730f4d4e0a0b7b75f030eb1d9d36");
        private static readonly byte[] AuthValue = Convert.FromHexString("3350BD7820345C29056A223BA220B323");
        private static readonly byte[] Auth1rHeader = Convert.FromHexString("10100000FFFFFFFF0000000000000000");
        private static readonly byte[] Auth2Header = Convert.FromHexString("10010000000000000000000000000000");
        public const string Auth1Request = "10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

        private static byte[] Cbc(byte[] key, byte[] data, bool encrypt)
        {
            using var aes = System.Security.Cryptography.Aes.Create();
            aes.Key = key;
            var iv = new byte[16];
            return encrypt ? aes.EncryptCbc(data, iv, System.Security.Cryptography.PaddingMode.None)
                           : aes.DecryptCbc(data, iv, System.Security.Cryptography.PaddingMode.None);
        }

        public class Ps3AuthReq { public string? Auth1 { get; set; } }
        [HttpPost("tools/uart/ps3/auth")]
        public IActionResult Ps3Auth([FromBody] Ps3AuthReq req)
        {
            var hex = (req?.Auth1 ?? "").Trim();
            if (!System.Text.RegularExpressions.Regex.IsMatch(hex, "^[0-9A-Fa-f]{128}$")) return Json(new { ok = false, error = "The syscon's AUTH1 answer wasn't the expected 64 bytes." });
            var r = Convert.FromHexString(hex);
            if (!r.AsSpan(0, 16).SequenceEqual(Auth1rHeader)) return Json(new { ok = false, error = "The AUTH1 answer's header isn't right." });
            var data = Cbc(Sc2Tb, r[16..64], encrypt: false);
            if (!data.AsSpan(8, 8).SequenceEqual(new byte[8]) || !data.AsSpan(16, 16).SequenceEqual(AuthValue) || !data.AsSpan(32, 16).SequenceEqual(new byte[16]))
                return Json(new { ok = false, error = "The AUTH1 answer didn't check out." });
            var next = data[8..16].Concat(data[0..8]).Concat(new byte[32]).ToArray();
            var body = Cbc(Tb2Sc, next, encrypt: true);
            return Json(new { ok = true, auth2 = Convert.ToHexString(Auth2Header.Concat(body).ToArray()), request = Auth1Request });
        }

    private static List<Dictionary<string, string>> Csv(string text)
        {
            var rows = new List<List<string>>(); var row = new List<string>(); var f = new System.Text.StringBuilder(); bool q = false;
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (q) { if (c == '"') { if (i + 1 < text.Length && text[i + 1] == '"') { f.Append('"'); i++; } else q = false; } else f.Append(c); }
                else if (c == '"') q = true;
                else if (c == ',') { row.Add(f.ToString()); f.Clear(); }
                else if (c == '\n' || c == '\r') { if (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n') i++; row.Add(f.ToString()); f.Clear(); if (row.Any(x => x.Length > 0)) rows.Add(row); row = new(); }
                else f.Append(c);
            }
            row.Add(f.ToString()); if (row.Any(x => x.Length > 0)) rows.Add(row);
            if (rows.Count == 0) return new();
            var head = rows[0].Select(h => h.Trim()).ToList();
            return rows.Skip(1).Select(r => head.Select((h, k) => (h, v: k < r.Count ? r[k].Trim() : "")).ToDictionary(x => x.h, x => x.v)).ToList();
        }

    [HttpGet("tools/uart/xbox/codes")]
    public IActionResult XboxCodes()
    {
        string Read(string f) => System.IO.File.ReadAllText(Path.Combine(env.WebRootPath, "data", "xboxresearch", f));
        object Rows(string t, bool mask) => Csv(t).Select(r => new
        {
            console = r.GetValueOrDefault("Console", ""), type = r.GetValueOrDefault("Type", ""), code = r.GetValueOrDefault("Code", ""), mask = mask ? r.GetValueOrDefault("Bitmask", "") : "",
            error = r.GetValueOrDefault("IsError", "1") != "0", name = r.GetValueOrDefault("Name", ""), description = r.GetValueOrDefault("Description", ""),
        }).Where(x => x.code.StartsWith("0x", StringComparison.OrdinalIgnoreCase)).ToList();
        return Json(new { source = "https://github.com/xboxoneresearch/errorcodes", site = "https://errors.xboxresearch.com", licence = "MIT", live = false, fetched = DateTime.UtcNow, codes = Rows(Read("postcodes.csv"), true), masks = Rows(Read("errormasks.csv"), true), os = Rows(Read("oserrors.csv"), false) });
    }
}
