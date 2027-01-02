using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed partial class Store
{
    public event Action<long, string, string>? Moved;

    static string Day(JsonNode? n) => DateTime.TryParseExact(n is JsonValue ? n.ToString() : "", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && d.Year is > 1999 and < 2200 ? d.ToString("yyyy-MM-dd") : "";
    static string Today() => DateTime.Now.ToString("yyyy-MM-dd");
    static decimal Dec(JsonNode? n) => n is JsonValue v && decimal.TryParse(v.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && Math.Abs(d) < 1e9m ? d : 0;
    static decimal Cents(decimal d) => Math.Round(d, 2, MidpointRounding.AwayFromZero);

    static JsonArray CleanPayments(JsonNode? n)
    {
        var a = new JsonArray();
        foreach (var x in (n as JsonArray ?? []).OfType<JsonObject>().Take(100))
        {
            var sum = Cents(Math.Abs(Dec(x["amount"])));
            if (sum == 0) continue;
            a.Add(new JsonObject { ["at"] = Day(x["at"]) is { Length: > 0 } d ? d : Today(), ["kind"] = x["kind"]?.ToString() is "deposit" or "refund" ? x["kind"]!.ToString() : "payment", ["how"] = Cut(x["how"]?.ToString(), 60), ["amount"] = sum });
        }
        return a;
    }

    public (decimal Total, decimal Paid) Bill(JsonObject d, JsonObject? shop)
    {
        var sum = (d["charges"] as JsonArray ?? []).OfType<JsonObject>().Sum(c => Dec(c["qty"]) * Dec(c["price"]));
        var rate = Dec(shop?["taxrate"]);
        var taxIn = (bool?)shop?["taxin"] == true;
        var total = rate != 0 && !taxIn ? sum + Cents(sum * rate / 100) : sum;
        var paid = (d["payments"] as JsonArray ?? []).OfType<JsonObject>().Sum(p => (string?)p["kind"] == "refund" ? -Dec(p["amount"]) : Dec(p["amount"]));
        return (Cents(total), Cents(paid));
    }

    bool Owing(RepairInfo r, JsonObject d, decimal owed, string? since) => owed > 0 && Like(r.Status) != "unrepairable" && since != null
        && ((d["payments"] as JsonArray)?.Count > 0 || string.CompareOrdinal((string?)d["finished"] ?? "", since) >= 0 && d["finished"] != null);

    static string Kind(JsonObject d) => string.Join(' ', new[] { (string?)d["device"], (string?)d["model"] }.Where(x => !string.IsNullOrWhiteSpace(x)));

    static int Ago(string? at) => DateTime.TryParse(at, null, DateTimeStyles.RoundtripKind, out var t) ? Math.Max(0, (int)(DateTime.Now.Date - t.ToLocalTime().Date).TotalDays) : 0;

    public string Why(RepairInfo r, JsonObject d, string like, decimal owed, string? since)
    {
        var due = (string?)d["due"] ?? "";
        var today = Today();
        if (!Done(like))
        {
            if (due != "" && string.CompareOrdinal(due, today) < 0) return "late";
            if (due == today) return "today";
            if (like is "approval" or "waiting") return like;
            return due != "" && string.CompareOrdinal(due, DateTime.Now.AddDays(2).ToString("yyyy-MM-dd")) <= 0 ? "soon" : "";
        }
        if (like == "complete") return "ready";
        return Owing(r, d, owed, since) ? "owed" : "";
    }

    static readonly string[] Order = ["late", "today", "ready", "waiting", "approval", "soon", "owed"];

    public JsonArray Attention()
    {
        var shop = Setting("shop") as JsonObject;
        var since = Setting("paystart")?.ToString();
        var people = Customers().OfType<JsonObject>().ToDictionary(c => (long)c["id"]!);
        var likes = Steps().ToDictionary(s => s.Id, s => s.Like);
        var all = new List<(string Why, string Due, int Days, JsonObject O)>();
        foreach (var r in Query("SELECT * FROM repairs WHERE deleted=0 ORDER BY id DESC", MapRepair))
        {
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            var (total, paid) = Bill(d, shop);
            var why = Why(r, d, likes.GetValueOrDefault(r.Status, "repairing"), total - paid, since);
            if (why == "") continue;
            var days = Ago(why is "ready" or "owed" ? (string?)d["finished"] ?? (string?)d["stepAt"] ?? r.Updated : (string?)d["stepAt"] ?? r.Created);
            var due = (string?)d["due"] ?? "";
            all.Add((why, due, days, new JsonObject
            {
                ["id"] = r.Id, ["why"] = why, ["number"] = r.Number, ["device"] = Kind(d), ["customer"] = r.CustomerId is long c && people.TryGetValue(c, out var p) ? (string?)p["name"] : "", ["status"] = r.Status,
                ["due"] = due, ["days"] = why == "late" ? (DateTime.Now.Date - DateTime.ParseExact(due, "yyyy-MM-dd", CultureInfo.InvariantCulture)).Days : days, ["owed"] = since != null && total > paid ? total - paid : null,
            }));
        }
        return new([.. all.OrderBy(x => Array.IndexOf(Order, x.Why)).ThenBy(x => x.Why is "late" or "soon" ? x.Due : "").ThenByDescending(x => x.Days).Select(x => (JsonNode)x.O)]);
    }

    static string QueueDay() => DateTime.Now.AddHours(-5).ToString("yyyy-MM-dd");

    List<long> QueueIds()
    {
        if (Setting("queue") is not JsonObject q) return [];
        var ids = (q["ids"] as JsonArray ?? []).Select(x => x is JsonValue v && v.TryGetValue<long>(out var n) ? n : 0).Where(n => n > 0).Distinct().ToList();
        if (ids.Count > 0 && (string?)q["day"] != QueueDay())
        {
            ids = [.. ids.Where(i => RepairRow(i) is { Deleted: false } r && !Done(Like(r.Status)))];
            SaveQueue(ids);
        }
        return ids;
    }

    public void SaveQueue(IEnumerable<long> ids) => SaveSetting("queue", new JsonObject { ["day"] = QueueDay(), ["ids"] = new JsonArray([.. ids.Distinct().Take(60).Select(i => JsonValue.Create(i))]) });

    public bool InQueue(long id) => QueueIds().Contains(id);

    public JsonArray Queue()
    {
        lock (_lock)
        {
            var list = new JsonArray();
            foreach (var id in QueueIds())
            {
                if (RepairRow(id) is not { Deleted: false } r) continue;
                var d = (JsonObject)JsonNode.Parse(r.Data)!;
                var step = StepOf(r.Status);
                list.Add(new JsonObject { ["id"] = id, ["number"] = r.Number, ["device"] = Kind(d), ["issue"] = (string?)d["issue"], ["status"] = r.Status, ["like"] = step.Like, ["step"] = step.Name, ["due"] = (string?)d["due"] ?? "", ["done"] = Done(step.Like) });
            }
            return list;
        }
    }

    public void QueueSet(IEnumerable<long> ids) { lock (_lock) SaveQueue(ids.Where(i => RepairRow(i) is { Deleted: false })); }

    public bool QueueFlip(long id, bool on)
    {
        lock (_lock)
        {
            if (RepairRow(id) is not { Deleted: false }) return false;
            var ids = QueueIds();
            ids.Remove(id);
            if (on) ids.Add(id);
            SaveQueue(ids);
            return true;
        }
    }

    public long? QueueNext()
    {
        var q = Queue().OfType<JsonObject>().ToList();
        var at = q.FindIndex(x => (long)x["id"]! == ActiveId);
        return q.Skip(at + 1).Concat(q.Take(Math.Max(0, at))).FirstOrDefault(x => (bool)x["done"]! == false) is { } n ? (long)n["id"]! : null;
    }

    public JsonArray People()
    {
        var shop = Setting("shop") as JsonObject;
        var by = Query("SELECT * FROM repairs WHERE deleted=0 AND customer_id IS NOT NULL", MapRepair).ToLookup(r => r.CustomerId!.Value);
        var since = Setting("paystart") != null;
        var list = Customers();
        foreach (var c in list.OfType<JsonObject>())
        {
            var mine = by[(long)c["id"]!].ToList();
            c["count"] = mine.Count;
            c["open"] = mine.Count(r => !Done(Like(r.Status)));
            c["last"] = mine.Count > 0 ? mine.Max(r => r.Created) : null;
            c["owed"] = since ? mine.Sum(r => { var (t, p) = Bill((JsonObject)JsonNode.Parse(r.Data)!, shop); return Like(r.Status) == "unrepairable" ? 0 : Math.Max(0, t - p); }) : null;
        }
        return list;
    }

    public JsonObject? Person(long id)
    {
        if (Customer(id) is not { } c) return null;
        var shop = Setting("shop") as JsonObject;
        return new JsonObject
        {
            ["customer"] = c, ["money"] = Setting("paystart") != null,
            ["repairs"] = new JsonArray([.. Query("SELECT * FROM repairs WHERE deleted=0 AND customer_id=$c ORDER BY id DESC", MapRepair, ("$c", id)).Select(r =>
            {
                var d = (JsonObject)JsonNode.Parse(r.Data)!;
                var (t, p) = Bill(d, shop);
                return (JsonNode)new JsonObject { ["id"] = r.Id, ["number"] = r.Number, ["status"] = r.Status, ["device"] = Kind(d), ["serial"] = (string?)d["serial"], ["issue"] = (string?)d["issue"], ["warranty"] = (string?)d["warranty"], ["created"] = r.Created, ["finished"] = (string?)d["finished"], ["due"] = (string?)d["due"] ?? "", ["total"] = t, ["owed"] = Like(r.Status) == "unrepairable" ? 0 : Math.Max(0, t - p) };
            })]),
        };
    }

    public string? DeleteCustomer(long id)
    {
        lock (_lock)
        {
            if (Query("SELECT id FROM repairs WHERE customer_id=$c AND deleted=0", r => r.GetInt64(0), ("$c", id)).Count > 0) return "This customer still has repairs. Delete those first, or move them to another customer.";
            var old = Query("SELECT id FROM repairs WHERE customer_id=$c", r => r.GetInt64(0), ("$c", id));
            Run("UPDATE repairs SET customer_id=NULL WHERE customer_id=$c", ("$c", id));
            Run("DELETE FROM customers WHERE id=$c", ("$c", id));
            foreach (var r in old) WriteRepairFile(r);
            return null;
        }
    }

    public string? MergeCustomer(long from, long into)
    {
        lock (_lock)
        {
            if (from == into || Customer(from) is not { } a || Customer(into) is not { } b) return "Choose another customer.";
            foreach (var f in CustomerFields.Where(f => f != "name"))
            {
                string x = (string?)b[f] ?? "", y = (string?)a[f] ?? "";
                if (x == "") b[f] = y; else if (f == "notes" && y != "" && !x.Contains(y)) b[f] = x + "\n" + y;
            }
            Run("UPDATE repairs SET customer_id=$n WHERE customer_id=$o", ("$n", into), ("$o", from));
            SaveCustomer(into, b);
            Run("DELETE FROM customers WHERE id=$c", ("$c", from));
            return null;
        }
    }

    static readonly string[] FaultFields = ["title", "device", "model", "issue", "diagnosis", "work", "notes"];
    public string FaultDir => Path.Combine(Root, "Fault library");

    static JsonObject CleanFault(JsonObject b)
    {
        var o = new JsonObject();
        foreach (var f in FaultFields) o[f] = Cut(b[f]?.ToString(), f == "title" ? 120 : 8000);
        o["readings"] = CleanRows(b["readings"], ["where", "reading", "expected"], []);
        o["parts"] = CleanRows(b["parts"], ["name", "number", "ref"], []);
        o["pictures"] = new JsonArray([.. (b["pictures"] as JsonArray ?? []).OfType<JsonObject>().Where(p => PictureName().IsMatch(p["file"]?.ToString() ?? "")).Take(24).Select(p => (JsonNode)new JsonObject { ["file"] = p["file"]!.ToString(), ["note"] = Cut(p["note"]?.ToString(), 300) })]);
        CleanSite(b, o);
        return o;
    }

    [GeneratedRegex(@"^[0-9a-f]{20}\.(png|jpg|jpeg|webp|gif|bmp)$")] public static partial Regex PictureName();

    static JsonObject MapFault(Microsoft.Data.Sqlite.SqliteDataReader r) { var o = (JsonObject)JsonNode.Parse((string)r["data"])!; o["id"] = (long)r["id"]; o["repair"] = r["repair_id"] as long?; o["updated"] = (string)r["updated"]; return o; }

    JsonObject Linked(JsonObject f)
    {
        if ((long?)f["repair"] is not long id) return f;
        if (RepairRow(id) is not { } r) { f["repair"] = null; return f; }
        var d = (JsonObject)JsonNode.Parse(r.Data)!;
        f["shared"] = d["shared"]?.DeepClone();
        if (d["board"] is { } b) f["board"] = b.DeepClone();
        return f;
    }

    public List<JsonObject> Faults() => [.. Query("SELECT * FROM faults ORDER BY updated DESC", MapFault).Select(Linked)];
    public JsonObject? Fault(long id) => Query("SELECT * FROM faults WHERE id=$i", MapFault, ("$i", id)).FirstOrDefault() is { } f ? Linked(f) : null;

    public void FaultLink(long id, JsonObject? shared)
    {
        lock (_lock)
        {
            if (Fault(id) is not { } f) return;
            if ((long?)f["repair"] is long r) { Update(r, new JsonObject { ["shared"] = shared }); return; }
            f["shared"] = shared;
            Run("UPDATE faults SET data=$d WHERE id=$i", ("$d", CleanFault(f).ToJsonString()), ("$i", id));
        }
    }

    public void FaultBoard(long id, JsonObject board)
    {
        lock (_lock)
        {
            if (Fault(id) is not { } f) return;
            if ((long?)f["repair"] is long r) { Update(r, new JsonObject { ["board"] = board }); return; }
            f["board"] = board;
            Run("UPDATE faults SET data=$d WHERE id=$i", ("$d", CleanFault(f).ToJsonString()), ("$i", id));
        }
    }

    static bool Hit(string hay, string[] words) => words.All(w => hay.Contains(w, StringComparison.OrdinalIgnoreCase));
    static string[] Words(string? q) => (q ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
    static string FaultText(JsonObject f) => string.Join(' ', FaultFields.Select(k => (string?)f[k]).Concat((f["parts"] as JsonArray ?? []).OfType<JsonObject>().SelectMany(p => new[] { (string?)p["name"], (string?)p["number"], (string?)p["ref"] })).Concat((f["readings"] as JsonArray ?? []).OfType<JsonObject>().Select(x => (string?)x["where"])));

    public JsonArray FindFaults(string? q, int max = 500) { var w = Words(q); return new([.. Faults().Where(f => Hit(FaultText(f), w)).Take(max)]); }

    public long SaveFault(long? id, JsonObject b)
    {
        lock (_lock)
        {
            var was = id is long i ? Fault(i) : null;
            b["shared"] = was?["shared"]?.DeepClone();
            b["board"] = (was?["board"] ?? b["board"])?.DeepClone();
            var o = CleanFault(b);
            if ((string)o["title"]! == "") o["title"] = Cut((string?)o["issue"] is { Length: > 0 } s ? s.Split('\n')[0] : "Fault", 120);
            if (was == null) return Insert("INSERT INTO faults(repair_id,data,updated) VALUES($r,$d,$t)", ("$r", Whole(b["repair"]) is > 0 and var r ? r : null), ("$d", o.ToJsonString()), ("$t", Now()));
            Run("UPDATE faults SET data=$d,updated=$t WHERE id=$i", ("$d", o.ToJsonString()), ("$t", Now()), ("$i", id));
            Tidy(was);
            return id!.Value;
        }
    }

    public void DeleteFault(long id) { lock (_lock) { if (Fault(id) is not { } f) return; Run("DELETE FROM faults WHERE id=$i", ("$i", id)); Tidy(f); } }

    void Tidy(JsonObject was)
    {
        var used = Faults().SelectMany(f => (f["pictures"] as JsonArray ?? []).Select(p => (string?)p?["file"])).ToHashSet();
        foreach (var p in (was["pictures"] as JsonArray ?? []).Select(p => (string?)p?["file"]).Where(p => p != null && !used.Contains(p) && PictureName().IsMatch(p))) try { File.Delete(Path.Combine(FaultDir, p!)); } catch (IOException) { }
    }

    public string? KeepPicture(string path)
    {
        var ext = Path.GetExtension(path).ToLowerInvariant();
        using var f = File.OpenRead(path);
        var name = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(f))[..20] + ext;
        if (!PictureName().IsMatch(name)) return null;
        Directory.CreateDirectory(FaultDir);
        var to = Path.Combine(FaultDir, name);
        if (!File.Exists(to)) File.Copy(path, to);
        return name;
    }

    static readonly HashSet<string> Dull = ["the", "and", "not", "no", "with", "for", "but", "has", "was", "its", "does", "doesn", "won", "will", "when", "from", "after", "mit", "und", "der", "die", "les", "des", "pas", "con", "los", "las", "che", "non", "nie", "jest"];
    static HashSet<string> Big(string? s) => [.. Regex.Matches((s ?? "").ToLowerInvariant(), @"[\p{L}\p{N}]{3,}").Select(m => m.Value).Where(w => !Dull.Contains(w))];

    public JsonArray MatchFaults(string? device, string? model, string? issue, long repair)
    {
        string m = Key(model), dv = Key(device);
        if (m == "" && dv == "") return [];
        var words = Big(issue);
        return new([.. Faults().Where(f => (long?)f["repair"] != repair).Select(f =>
        {
            string fm = Key((string?)f["model"]), fd = Key((string?)f["device"]);
            var same = m != "" && m == fm ? 10 : dv != "" && dv == fd ? m != "" && fm != "" ? 4 : 6 : dv.Length > 3 && fd.Length > 3 && (dv.Contains(fd) || fd.Contains(dv)) ? 3 : 0;
            return (f, same, hits: words.Count == 0 ? 0 : Big((string?)f["issue"] + " " + (string?)f["title"]).Count(words.Contains));
        }).Where(x => x.same > 0).OrderByDescending(x => x.hits > 0).ThenByDescending(x => x.same + x.hits * 3).Take(6).Select(x => { x.f["likely"] = x.hits > 0; return (JsonNode)x.f; })]);
    }

    public JsonObject Search(string q)
    {
        var w = Words(q);
        var people = Customers().OfType<JsonObject>().Where(c => Hit(string.Join(' ', (string?)c["name"], (string?)c["phone"], ((string?)c["phone"] ?? "").Replace(" ", ""), (string?)c["email"], (string?)c["address"]), w)).Take(6);
        return new JsonObject
        {
            ["repairs"] = w.Length == 0 ? new JsonArray() : new JsonArray([.. List(q, null, false).Take(8).Select(x => x!.DeepClone())]),
            ["customers"] = w.Length == 0 ? new JsonArray() : new JsonArray([.. people.Select(c => c.DeepClone())]),
            ["faults"] = w.Length == 0 ? new JsonArray() : FindFaults(q, 5),
        };
    }
}

[ApiController, Route("api")]
public sealed class DayController(Store store, Actions actions) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };
    static IActionResult Ok2(object? extra = null) => new JsonResult(new { ok = true, value = extra });
    static IActionResult No(string error, int code = 400) => new JsonResult(new { ok = false, error }) { StatusCode = code };

    [HttpGet("attention")] public IActionResult Attention() => J(store.Attention());

    [HttpGet("queue")] public IActionResult Queue() => J(store.Queue());
    [HttpPut("queue")] public IActionResult SetQueue([FromBody] JsonArray ids) { store.QueueSet(ids.Select(x => x is JsonValue v && v.TryGetValue<long>(out var n) ? n : 0)); actions.Push(); return J(store.Queue()); }
    [HttpPost("queue/{id:long}")] public IActionResult Join(long id) { if (!store.QueueFlip(id, true)) return No("That repair does not exist.", 404); actions.Push(); return J(store.Queue()); }
    [HttpDelete("queue/{id:long}")] public IActionResult Leave(long id) { if (!store.QueueFlip(id, false)) return No("That repair does not exist.", 404); actions.Push(); return J(store.Queue()); }

    [HttpGet("people")] public IActionResult People() => J(store.People());
    [HttpGet("people/{id:long}")] public IActionResult Person(long id) => store.Person(id) is { } p ? J(p) : No("That customer does not exist.", 404);
    [HttpDelete("people/{id:long}")] public IActionResult Drop(long id) => store.DeleteCustomer(id) is string e ? No(e) : Ok2();
    [HttpPost("people/{id:long}/merge")] public IActionResult Merge(long id, [FromBody] JsonObject b) { if (store.MergeCustomer(id, b["into"] is JsonValue v && v.TryGetValue<long>(out var n) ? n : 0) is string e) return No(e); actions.Push(); return Ok2(); }

    [HttpGet("faults")] public IActionResult Faults(string? q) => J(store.FindFaults(q));
    [HttpGet("faults/{id:long}")] public IActionResult Fault(long id) => store.Fault(id) is { } f ? J(f) : No("That fault is no longer in the library.", 404);
    [HttpGet("faults/match")] public IActionResult Match(string? device, string? model, string? issue, long repair) => J(store.MatchFaults(device, model, issue, repair));
    [HttpPost("faults")] public IActionResult Add([FromBody] JsonObject b) { Pictures(b); return Ok2(store.SaveFault(null, b)); }
    [HttpPut("faults/{id:long}")] public IActionResult Edit(long id, [FromBody] JsonObject b) { if (store.Fault(id) == null) return No("That fault is no longer in the library.", 404); Pictures(b); return Ok2(store.SaveFault(id, b)); }
    [HttpPut("faults/{id:long}/board")] public IActionResult Board(long id, [FromBody] JsonObject b) { store.FaultBoard(id, b); return store.Fault(id) is { } f ? J(f) : No("That fault is no longer in the library.", 404); }
    [HttpDelete("faults/{id:long}")] public IActionResult Remove(long id) { store.DeleteFault(id); return Ok2(); }

    void Pictures(JsonObject b)
    {
        var all = b["pictures"] as JsonArray is { } l ? (JsonArray)l.DeepClone() : [];
        foreach (var x in (b["take"] as JsonArray ?? []).OfType<JsonObject>().Take(24))
            if (x["id"] is JsonValue v && v.TryGetValue<long>(out var id) && store.FilePath(id) is { } path && store.KeepPicture(path) is { } name) all.Add(new JsonObject { ["file"] = name, ["note"] = x["note"]?.ToString() });
        b["pictures"] = all;
    }

    [HttpPost("faults/picture")]
    public async Task<IActionResult> AddPicture([FromForm] IFormFile file)
    {
        var temp = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + Path.GetExtension(file.FileName).ToLowerInvariant());
        try
        {
            await using (var f = System.IO.File.Create(temp)) await file.CopyToAsync(f);
            return store.KeepPicture(temp) is { } name ? Ok2(name) : No("Use a PNG, JPG, GIF or WebP picture.");
        }
        finally { System.IO.File.Delete(temp); }
    }

    [HttpGet("/fault-pictures/{name}")]
    public IActionResult Picture(string name)
    {
        var path = Path.Combine(store.FaultDir, name);
        var type = Path.GetExtension(name) switch { ".png" => "image/png", ".webp" => "image/webp", ".gif" => "image/gif", ".bmp" => "image/bmp", _ => "image/jpeg" };
        return Store.PictureName().IsMatch(name) && System.IO.File.Exists(path) ? PhysicalFile(path, type) : NotFound();
    }

    [HttpGet("search")] public IActionResult Search(string? q) => J(store.Search(Store.Cut(q, 100)));
}
