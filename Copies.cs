using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed partial class Copies(Store store, Live live, ILogger<Copies> log) : BackgroundService
{
    const string Top = "Repair Bench backup";
    static readonly string[] Folders = ["Repairs", "Unfiled", "Overlay pictures", "Fault library", "Languages"];
    static readonly double Every = double.TryParse(Environment.GetEnvironmentVariable("BENCH_COPY_MINUTES"), System.Globalization.CultureInfo.InvariantCulture, out var m) ? m : 240;
    readonly SemaphoreSlim _turn = new(1, 1);
    readonly Lock _lock = new();
    string _busy = "";

    static string Here => Regex.Replace(Environment.MachineName, "[^A-Za-z0-9_-]", "-") is { Length: > 0 } n ? n : "This PC";

    JsonObject Read() => store.Setting("copies") as JsonObject ?? new JsonObject { ["list"] = new JsonArray() };
    static List<JsonObject> Places(JsonObject c) => [.. (c["list"] as JsonArray ?? []).OfType<JsonObject>()];

    void Change(string id, Action<JsonObject> go)
    {
        lock (_lock) { var c = Read(); if (Places(c).FirstOrDefault(x => (string?)x["id"] == id) is not { } p) return; go(p); store.SaveSetting("copies", c); }
        Tell();
    }

    public JsonObject State() { var c = Read(); c["busy"] = _busy; c["pc"] = Here; return c; }
    void Tell() => live.Send("copies", State());

    public string? Save(JsonArray list)
    {
        lock (_lock)
        {
            var was = Places(Read());
            var now = new JsonArray();
            foreach (var x in list.OfType<JsonObject>().Take(6))
            {
                var path = Store.Cut(x["path"]?.ToString(), 400).Trim('"').Trim();
                if (path == "") return "Choose a folder first.";
                if (!Path.IsPathFullyQualified(path)) return "Type the whole address of the folder, such as D:\\Backups or \\\\server\\share.";
                path = Path.GetFullPath(path);
                var old = was.FirstOrDefault(w => (string?)w["id"] == x["id"]?.ToString());
                if ((string?)old?["path"] != path)
                {
                    if (!Directory.Exists(path)) return "That folder is not there. Check the drive is connected and the address is right.";
                    if (Inside(path, store.Root)) return "That folder is inside the one being copied. Choose a folder on another drive or in a cloud folder.";
                }
                if (now.OfType<JsonObject>().Any(n => string.Equals((string?)n["path"], path, StringComparison.OrdinalIgnoreCase))) return "That folder is already in the list.";
                var o = old != null && (string?)old["path"] == path ? (JsonObject)old.DeepClone() : new JsonObject { ["id"] = old == null ? Guid.NewGuid().ToString("N")[..10] : (string?)old["id"], ["path"] = path };
                o["on"] = (bool?)x["on"] != false;
                o["files"] = (bool?)x["files"] != false;
                now.Add(o);
            }
            store.SaveSetting("copies", new JsonObject { ["list"] = now });
        }
        Tell();
        return null;
    }

    static bool Inside(string path, string root)
    {
        static string End(string p) => Path.TrimEndingDirectorySeparator(Path.GetFullPath(p)) + Path.DirectorySeparatorChar;
        return End(path).StartsWith(End(root), OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
    }

    public async Task<string?> Copy(string id, CancellationToken ct)
    {
        await _turn.WaitAsync(ct);
        try
        {
            if (Places(Read()).FirstOrDefault(x => (string?)x["id"] == id) is not { } p) return "That place is no longer in the list.";
            _busy = id;
            Tell();
            var mark = store.Mark();
            string? bad = null;
            var (made, left) = (0, 0);
            try { (made, left) = await Task.Run(() => Make((string)p["path"]!, (bool?)p["files"] != false, ct), ct); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException or Microsoft.Data.Sqlite.SqliteException) { bad = Plain(e); log.LogWarning("Copy to another place failed: {Text}", e.Message); }
            var first = bad != null && p["error"] == null;
            _busy = "";
            Change(id, x =>
            {
                x["tried"] = DateTime.UtcNow.ToString("o");
                if (bad != null) { x["error"] = bad; if (x["since"] == null) x["since"] = DateTime.UtcNow.ToString("o"); return; }
                x.Remove("error"); x.Remove("since");
                x["last"] = DateTime.UtcNow.ToString("o"); x["mark"] = mark; x["made"] = made; x["left"] = left;
            });
            if (first) live.Send("say", new JsonObject { ["text"] = "The extra backup did not work. " + bad, ["bad"] = true });
            return bad;
        }
        finally { _busy = ""; _turn.Release(); }
    }

    static string Plain(Exception e) => e switch
    {
        DirectoryNotFoundException => "The folder is not there. Check the drive is connected.",
        UnauthorizedAccessException => "Windows did not allow writing to that folder.",
        IOException io when (io.HResult & 0xFFFF) is 112 or 39 or 28 => "There is not enough space left there.",
        _ => "The copy could not be finished. " + e.Message,
    };

    static string Hash(string path) { using var f = File.OpenRead(path); return Convert.ToHexString(SHA256.HashData(f)); }

    (int Made, int Left) Make(string place, bool files, CancellationToken ct)
    {
        if (!Directory.Exists(place)) throw new DirectoryNotFoundException();
        var dir = Path.Combine(place, Top, Here);
        var data = Path.Combine(dir, "Database");
        Directory.CreateDirectory(data);
        var temp = Path.Combine(Path.GetTempPath(), "repair-bench-" + Guid.NewGuid().ToString("N") + ".db");
        var to = Path.Combine(data, $"bench {DateTime.Now:yyyy-MM-dd}.db");
        try
        {
            store.BackupTo(temp);
            File.Copy(temp, to + ".part", true);
            if (Hash(temp) != Hash(to + ".part")) throw new IOException("The copy did not match the original.");
            File.Move(to + ".part", to, true);
        }
        finally { File.Delete(temp); }
        foreach (var old in Directory.GetFiles(data, "bench ????-??-??.db").OrderByDescending(x => x).Skip(30)) File.Delete(old);
        var (made, left) = (1, 0);
        if (!files) return (made, left);
        foreach (var name in Folders)
        {
            var from = Path.Combine(store.Root, name);
            if (!Directory.Exists(from)) continue;
            foreach (var path in Directory.EnumerateFiles(from, "*", SearchOption.AllDirectories))
            {
                ct.ThrowIfCancellationRequested();
                if (path.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase)) continue;
                var target = Path.Combine(dir, Path.GetRelativePath(store.Root, path));
                try
                {
                    if (Same(path, target)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                    File.Copy(path, target + ".part", true);
                    File.Move(target + ".part", target, true);
                    made++;
                }
                catch (FileNotFoundException) { }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    if (!Directory.Exists(dir) || e is IOException && (e.HResult & 0xFFFF) is 112 or 39 or 28) throw;
                    left++;
                }
            }
        }
        return (made, left);
    }

    static bool Same(string a, string b) { var (x, y) = (new FileInfo(a), new FileInfo(b)); return y.Exists && x.Length == y.Length && Math.Abs((x.LastWriteTimeUtc - y.LastWriteTimeUtc).TotalSeconds) < 3; }

    public async Task<JsonArray> Found()
    {
        var list = new JsonArray();
        foreach (var p in Places(Read()))
        {
            var place = (string)p["path"]!;
            var got = Task.Run(() =>
            {
                var top = Path.Combine(place, Top);
                if (!Directory.Exists(top)) return [];
                return Directory.GetDirectories(top).SelectMany(d => Directory.Exists(Path.Combine(d, "Database")) ? new DirectoryInfo(Path.Combine(d, "Database")).GetFiles("bench ????-??-??.db") : []).OrderByDescending(f => f.LastWriteTimeUtc).Take(60)
                    .Select(f => new JsonObject { ["place"] = (string?)p["id"], ["path"] = place, ["pc"] = f.Directory!.Parent!.Name, ["name"] = f.Name, ["at"] = f.LastWriteTimeUtc.ToString("o"), ["size"] = f.Length, ["files"] = Directory.Exists(Path.Combine(f.Directory.Parent.FullName, "Repairs")) }).ToArray();
            });
            try { foreach (var x in await got.WaitAsync(TimeSpan.FromSeconds(6))) list.Add(x); }
            catch (Exception e) when (e is TimeoutException or IOException or UnauthorizedAccessException) { }
        }
        return list;
    }

    public async Task<(string? Error, int Files)> Bring(string id, string pc, string name)
    {
        if (Places(Read()).FirstOrDefault(x => (string?)x["id"] == id) is not { } p) return ("That place is no longer in the list.", 0);
        if (!Regex.IsMatch(pc, "^[A-Za-z0-9 _-]{1,80}$") || !Regex.IsMatch(name, @"^bench \d{4}-\d\d-\d\d\.db$")) return ("That backup is no longer there.", 0);
        var dir = Path.Combine((string)p["path"]!, Top, pc);
        var db = Path.Combine(dir, "Database", name);
        if (!File.Exists(db)) return ("That backup is no longer there.", 0);
        await _turn.WaitAsync();
        try
        {
            return await Task.Run(() =>
            {
                var temp = Path.GetTempFileName();
                try
                {
                    File.Copy(db, temp, true);
                    if (store.AddBackup(temp, out var added) is string bad || store.Restore(added) is { } worse && (bad = worse) != null) return (bad, 0);
                }
                finally { File.Delete(temp); }
                var n = 0;
                foreach (var f in Folders.Select(x => Path.Combine(dir, x)).Where(Directory.Exists).SelectMany(x => Directory.EnumerateFiles(x, "*", SearchOption.AllDirectories)))
                {
                    var target = Path.Combine(store.Root, Path.GetRelativePath(dir, f));
                    if (File.Exists(target) || f.EndsWith(".part")) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                    File.Copy(f, target);
                    n++;
                }
                return ((string?)null, n);
            });
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return (Plain(e), 0); }
        finally { _turn.Release(); }
    }

    public static async Task<JsonObject> Look(string? path)
    {
        var o = new JsonObject { ["path"] = "", ["up"] = null, ["places"] = new JsonArray(), ["folders"] = new JsonArray(), ["error"] = null };
        try
        {
            await Task.Run(() =>
            {
                if (string.IsNullOrWhiteSpace(path)) { foreach (var x in Suggest()) ((JsonArray)o["places"]!).Add(x); return; }
                path = Path.GetFullPath(path.Trim().Trim('"'));
                o["path"] = path;
                o["up"] = Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(path)) ?? "";
                foreach (var d in new DirectoryInfo(path).EnumerateDirectories("*", new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System }).OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase).Take(500)) ((JsonArray)o["folders"]!).Add(new JsonObject { ["name"] = d.Name, ["path"] = d.FullName });
            }).WaitAsync(TimeSpan.FromSeconds(8));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or TimeoutException or ArgumentException or NotSupportedException) { return new JsonObject { ["path"] = path, ["up"] = "", ["places"] = new JsonArray(), ["folders"] = new JsonArray(), ["error"] = "That folder did not open." }; }
        return o;
    }

    static IEnumerable<JsonObject> Suggest()
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        JsonObject? One(string kind, string name, string? p) => !string.IsNullOrEmpty(p) && Directory.Exists(p) && seen.Add(Path.TrimEndingDirectorySeparator(p)) ? new JsonObject { ["kind"] = kind, ["name"] = name, ["path"] = p } : null;
        foreach (var v in new[] { "OneDriveCommercial", "OneDriveConsumer", "OneDrive" }) if (One("cloud", "OneDrive", Environment.GetEnvironmentVariable(v)) is { } x) yield return x;
        foreach (var (n, f) in new[] { ("Google Drive", "Google Drive"), ("Google Drive", "My Drive"), ("Dropbox", "Dropbox"), ("iCloud Drive", "iCloudDrive"), ("Box", "Box"), ("Nextcloud", "Nextcloud") }) if (One("cloud", n, Path.Combine(home, f)) is { } x) yield return x;
        foreach (var d in DriveInfo.GetDrives())
        {
            string label = "", root = d.RootDirectory.FullName;
            var type = d.DriveType;
            if (type is not (DriveType.Fixed or DriveType.Removable or DriveType.Network)) continue;
            try { if (!d.IsReady) continue; label = d.VolumeLabel; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            if (!OperatingSystem.IsWindows() && root != "/") continue;
            if (label.Contains("Google Drive", StringComparison.OrdinalIgnoreCase)) { if (One("cloud", "Google Drive", Directory.Exists(Path.Combine(root, "My Drive")) ? Path.Combine(root, "My Drive") : root) is { } g) yield return g; continue; }
            if (One(type == DriveType.Removable ? "usb" : type == DriveType.Network ? "network" : "drive", label, root) is { } x) yield return x;
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(Every < 1 ? 1 : 40), stop);
            while (true)
            {
                try { foreach (var p in Places(Read())) if (Due(p)) await Copy((string)p["id"]!, stop); }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Copies failed"); }
                await Task.Delay(TimeSpan.FromSeconds(Every < 1 ? 2 : 600), stop);
            }
        }
        catch (OperationCanceledException) { }
    }

    bool Due(JsonObject p)
    {
        if ((bool?)p["on"] == false) return false;
        if (p["error"] != null || !DateTime.TryParse((string?)p["last"], null, System.Globalization.DateTimeStyles.RoundtripKind, out var last)) return true;
        if (last.ToLocalTime().Date != DateTime.Now.Date) return true;
        return DateTime.UtcNow - last > TimeSpan.FromMinutes(Every) && (string?)p["mark"] != store.Mark();
    }
}

[ApiController, Route("api/copies")]
public sealed class CopiesController(Copies copies, Store store, Actions actions, Live live, Hotkeys keys, ObsLink scenes) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };
    static IActionResult No(string error) => new JsonResult(new { ok = false, error }) { StatusCode = 400 };

    [HttpGet("")] public IActionResult Get() => J(copies.State());
    [HttpPut("")] public IActionResult Put([FromBody] JsonArray list) => copies.Save(list) is string e ? No(e) : J(copies.State());
    [HttpPost("{id}/now")] public async Task<IActionResult> Now(string id) => await copies.Copy(id, HttpContext.RequestAborted) is string e ? No(e) : J(copies.State());
    [HttpGet("look")] public async Task<IActionResult> Look(string? path) => J(await Copies.Look(path));
    [HttpGet("found")] public async Task<IActionResult> Found() => J(await copies.Found());

    [HttpPost("bring")]
    public async Task<IActionResult> Bring([FromBody] JsonObject b)
    {
        var (bad, n) = await copies.Bring(b["place"]?.ToString() ?? "", b["pc"]?.ToString() ?? "", b["name"]?.ToString() ?? "");
        if (bad != null) return No(bad);
        Benches.Upgrade(store);
        actions.Push();
        live.Send("ui", store.Setting("ui")?.DeepClone());
        keys.Reload();
        scenes.Reload();
        return new JsonResult(new { ok = true, value = n });
    }
}
