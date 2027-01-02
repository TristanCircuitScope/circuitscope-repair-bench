using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace RepairBench;

public sealed partial class Store
{
    public string Root { get; }
    readonly string _cs;
    readonly Lock _lock = new();
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public Store(string root)
    {
        Root = root;
        Directory.CreateDirectory(Path.Combine(root, "Repairs"));
        Directory.CreateDirectory(Path.Combine(root, "Unfiled"));
        Directory.CreateDirectory(Path.Combine(root, "Backups"));
        _cs = new SqliteConnectionStringBuilder { DataSource = Path.Combine(root, "bench.db"), Pooling = false }.ToString();
        Schema();
        DailyBackup();
    }

    void Schema()
    {
        Run("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, data TEXT NOT NULL, created TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS repairs(id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE COLLATE NOCASE, status TEXT NOT NULL, customer_id INTEGER, folder TEXT NOT NULL, data TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY, uid TEXT, repair_id INTEGER, at TEXT NOT NULL, tool TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, data TEXT, file_id INTEGER, in_report INTEGER NOT NULL DEFAULT 1);
            CREATE INDEX IF NOT EXISTS ix_entries ON entries(repair_id);
            CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, repair_id INTEGER, at TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, note TEXT, in_report INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS ix_files ON files(repair_id);
            CREATE TABLE IF NOT EXISTS links(repair_id INTEGER NOT NULL, app TEXT NOT NULL, ref TEXT NOT NULL, url TEXT, sent TEXT NOT NULL, PRIMARY KEY(app, ref));
            CREATE INDEX IF NOT EXISTS ix_links ON links(repair_id);
            CREATE TABLE IF NOT EXISTS faults(id INTEGER PRIMARY KEY, repair_id INTEGER, data TEXT NOT NULL, updated TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """);
    }

    static string Now() => DateTime.UtcNow.ToString("o");

    SqliteConnection Open()
    {
        var c = new SqliteConnection(_cs);
        c.Open();
        return c;
    }

    static SqliteCommand Cmd(SqliteConnection c, string sql, (string, object?)[] args)
    {
        var q = c.CreateCommand();
        q.CommandText = sql;
        foreach (var (k, v) in args) q.Parameters.AddWithValue(k, v ?? DBNull.Value);
        return q;
    }

    int Run(string sql, params (string, object?)[] args)
    {
        lock (_lock) { using var c = Open(); using var q = Cmd(c, sql, args); return q.ExecuteNonQuery(); }
    }

    long Insert(string sql, params (string, object?)[] args)
    {
        lock (_lock)
        {
            using var c = Open();
            using var q = Cmd(c, sql + " RETURNING id", args);
            return (long)q.ExecuteScalar()!;
        }
    }

    List<T> Query<T>(string sql, Func<SqliteDataReader, T> map, params (string, object?)[] args)
    {
        lock (_lock)
        {
            using var c = Open();
            using var q = Cmd(c, sql, args);
            using var r = q.ExecuteReader();
            var list = new List<T>();
            while (r.Read()) list.Add(map(r));
            return list;
        }
    }

    static string? Str(SqliteDataReader r, string col) => r[col] is string s ? s : null;

    public JsonNode? Setting(string key)
    {
        var v = Query("SELECT value FROM settings WHERE key=$k", r => r.GetString(0), ("$k", key)).FirstOrDefault();
        return v == null ? null : JsonNode.Parse(v);
    }

    public void SaveSetting(string key, JsonNode? value) =>
        Run("INSERT INTO settings(key,value) VALUES($k,$v) ON CONFLICT(key) DO UPDATE SET value=excluded.value", ("$k", key), ("$v", value?.ToJsonString() ?? "null"));

    public long? ActiveId => Setting("active") is JsonValue v && v.TryGetValue<long>(out var id) && RepairRow(id) != null ? id : null;

    public record RepairInfo(long Id, string Number, string Status, long? CustomerId, string Folder, string Data, string Created, string Updated, bool Deleted);

    static RepairInfo MapRepair(SqliteDataReader r) => new((long)r["id"], (string)r["number"], (string)r["status"], r["customer_id"] as long?, (string)r["folder"], (string)r["data"], (string)r["created"], (string)r["updated"], (long)r["deleted"] == 1);

    public RepairInfo? RepairRow(long id) => Query("SELECT * FROM repairs WHERE id=$i", MapRepair, ("$i", id)).FirstOrDefault();

    public JsonObject? Customer(long? id)
    {
        if (id == null) return null;
        return Query("SELECT id,data FROM customers WHERE id=$i", r => { var o = (JsonObject)JsonNode.Parse(r.GetString(1))!; o["id"] = r.GetInt64(0); return o; }, ("$i", id)).FirstOrDefault();
    }

    public JsonArray Customers() => new(Query("SELECT id,data FROM customers ORDER BY id DESC", r => { var o = (JsonObject)JsonNode.Parse(r.GetString(1))!; o["id"] = r.GetInt64(0); return (JsonNode)o; }).ToArray());

    static readonly string[] CustomerFields = ["name", "phone", "email", "address", "notes"];

    public long SaveCustomer(long? id, JsonObject body)
    {
        var o = new JsonObject();
        foreach (var f in CustomerFields) o[f] = Cut((string?)body[f], 500);
        if (id == null) return Insert("INSERT INTO customers(data,created) VALUES($d,$t)", ("$d", o.ToJsonString()), ("$t", Now()));
        Run("UPDATE customers SET data=$d WHERE id=$i", ("$d", o.ToJsonString()), ("$i", id));
        foreach (var r in Query("SELECT * FROM repairs WHERE customer_id=$i", MapRepair, ("$i", id))) WriteRepairFile(r.Id);
        return id.Value;
    }

    public static string Cut(string? s, int max) { s = (s ?? "").Trim(); return s.Length > max ? s[..max] : s; }

    public JsonObject? Repair(long id)
    {
        var r = RepairRow(id);
        if (r == null) return null;
        var o = (JsonObject)JsonNode.Parse(r.Data)!;
        o["id"] = r.Id; o["number"] = r.Number; o["status"] = r.Status; o["customerId"] = r.CustomerId;
        o["customer"] = Customer(r.CustomerId);
        o["folder"] = Path.Combine(Root, "Repairs", r.Folder);
        o["created"] = r.Created; o["updated"] = r.Updated; o["deleted"] = r.Deleted;
        o["entries"] = Entries(id);
        o["files"] = Files(id);
        return o;
    }

    public JsonArray Entries(long? repair) => new(Query($"SELECT * FROM entries WHERE repair_id {(repair == null ? "IS NULL" : "=$r")} ORDER BY at, id", MapEntry, repair == null ? [] : [("$r", repair)]).ToArray());

    static JsonNode MapEntry(SqliteDataReader r) => new JsonObject
    {
        ["id"] = (long)r["id"], ["at"] = (string)r["at"], ["tool"] = (string)r["tool"], ["title"] = (string)r["title"], ["summary"] = Str(r, "summary"),
        ["data"] = Str(r, "data") is string d ? JsonNode.Parse(d) : null, ["fileId"] = r["file_id"] as long?, ["inReport"] = (long)r["in_report"] == 1,
    };

    public JsonArray Files(long? repair) => new(Query($"SELECT * FROM files WHERE repair_id {(repair == null ? "IS NULL" : "=$r")} ORDER BY at, id", MapFile, repair == null ? [] : [("$r", repair)]).ToArray());

    static JsonNode MapFile(SqliteDataReader r) => new JsonObject
    {
        ["id"] = (long)r["id"], ["at"] = (string)r["at"], ["kind"] = (string)r["kind"], ["name"] = (string)r["name"], ["size"] = (long)r["size"],
        ["sha256"] = (string)r["sha256"], ["note"] = Str(r, "note"), ["inReport"] = (long)r["in_report"] == 1, ["url"] = "/files/" + (long)r["id"],
    };

    public JsonArray List(string? q, string? status, bool deleted)
    {
        var shop = Setting("shop") as JsonObject;
        var since = Setting("paystart")?.ToString();
        var likes = Steps().ToDictionary(s => s.Id, s => s.Like);
        var want = status?.StartsWith('@') == true ? status[1..] : null;
        if (want != null) status = null;
        var queue = QueueIds().ToHashSet();
        var rows = Query("SELECT * FROM repairs WHERE deleted=$d ORDER BY id DESC", MapRepair, ("$d", deleted ? 1 : 0));
        var people = Customers().OfType<JsonObject>().ToDictionary(c => (long)c["id"]!);
        var counts = Query("SELECT repair_id, COUNT(*) FROM entries WHERE repair_id IS NOT NULL GROUP BY repair_id", r => (r.GetInt64(0), r.GetInt64(1))).ToDictionary(x => x.Item1, x => x.Item2);
        var words = (q ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var list = new JsonArray();
        foreach (var r in rows)
        {
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            var who = r.CustomerId is long c && people.TryGetValue(c, out var p) ? (string?)p["name"] : "";
            if (!string.IsNullOrEmpty(status) && r.Status != status) continue;
            var hay = string.Join(' ', r.Number, who, (string?)d["device"], (string?)d["model"], (string?)d["serial"], (string?)d["issue"], (string?)d["diagnosis"], (string?)d["work"]);
            if (!words.All(w => hay.Contains(w, StringComparison.OrdinalIgnoreCase))) continue;
            var like = likes.GetValueOrDefault(r.Status, "repairing");
            var (total, paid) = Bill(d, shop);
            var why = Why(r, d, like, total - paid, since);
            if (want != null && (want == "owed" ? total <= paid || like == "unrepairable" : want == "due" ? Done(like) || (string?)d["due"] is null or "" : why != want)) continue;
            list.Add(new JsonObject
            {
                ["due"] = (string?)d["due"] ?? "", ["why"] = why, ["owed"] = since != null || want == "owed" ? Math.Max(0, total - paid) : null, ["today"] = queue.Contains(r.Id),
                ["id"] = r.Id, ["number"] = r.Number, ["status"] = r.Status, ["customer"] = who, ["device"] = (string?)d["device"], ["model"] = (string?)d["model"],
                ["issue"] = (string?)d["issue"], ["created"] = r.Created, ["updated"] = r.Updated, ["results"] = counts.GetValueOrDefault(r.Id),
            });
        }
        return list;
    }

    static string Safe(string s)
    {
        s = Regex.Replace(s, "[^\\p{L}\\p{N} ._-]", " ");
        s = Regex.Replace(s, "\\s+", " ").Trim(' ', '.');
        return s.Length > 60 ? s[..60].Trim(' ', '.') : s;
    }

    public string NextNumber()
    {
        var shop = Setting("shop") as JsonObject;
        var prefix = (string?)shop?["prefix"] ?? "RB-";
        var max = Query("SELECT number FROM repairs", r => r.GetString(0)).Where(n => n.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            .Select(n => long.TryParse(n[prefix.Length..], out var v) ? v : 0).DefaultIfEmpty(0).Max();
        return prefix + (max + 1).ToString("0000");
    }

    public static readonly string[] Statuses = ["booked", "diagnosing", "approval", "waiting", "repairing", "testing", "complete", "collected", "unrepairable"];
    static readonly string[] TextFields = ["device", "model", "serial", "accessories", "issue", "diagnosis", "update", "work", "result", "warranty", "notes"];

    static JsonObject CleanRepair(JsonObject body)
    {
        var o = new JsonObject();
        foreach (var f in TextFields) o[f] = Cut((string?)body[f], 8000);
        o["parts"] = CleanRows(body["parts"], ["name", "number", "ref"], []);
        o["charges"] = CleanRows(body["charges"], ["name"], ["qty", "price"]);
        foreach (var f in new[] { "before", "after" }) if (body[f] is JsonValue p && p.TryGetValue<long>(out var file)) o[f] = file;
        if (body["finished"] is JsonValue when && when.TryGetValue<string>(out var at)) o["finished"] = Cut(at, 40);
        if (body["timer"] is JsonObject t) o["timer"] = new JsonObject { ["secs"] = Whole(t["secs"]), ["since"] = (string?)t["since"] };
        if (body["quote"] is JsonObject q) o["quote"] = new JsonObject
        {
            ["status"] = (string?)q["status"] is "approved" or "declined" ? (string)q["status"]! : "sent", ["at"] = Cut((string?)q["at"], 40), ["decided"] = Cut((string?)q["decided"], 40),
            ["by"] = Cut((string?)q["by"], 200), ["how"] = Cut((string?)q["how"], 40), ["note"] = Cut((string?)q["note"], 1000), ["total"] = Cut((string?)q["total"], 40),
            ["charges"] = CleanRows(q["charges"], ["name"], ["qty", "price"]),
        };
        CleanMore(body, o);
        return o;
    }

    static long Whole(JsonNode? n) => n is JsonValue v && double.TryParse(v.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var d) && d is > 0 and < 1e9 ? (long)d : 0;

    static JsonArray CleanRows(JsonNode? n, string[] text, string[] nums)
    {
        var arr = new JsonArray();
        foreach (var x in (n as JsonArray ?? []).OfType<JsonObject>().Take(200))
        {
            var o = new JsonObject();
            foreach (var t in text) o[t] = Cut((string?)x[t], 300);
            foreach (var t in nums) o[t] = x[t] is JsonValue v && decimal.TryParse(v.ToString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d) ? d : 0m;
            if (text.Any(t => ((string?)o[t]) != "") || nums.Contains("price") && (decimal)o["price"]! != 0) arr.Add(o);
        }
        return arr;
    }

    public (long Id, string? Error) Create(JsonObject body)
    {
        lock (_lock)
        {
            var number = Cut((string?)body["number"], 40);
            if (number == "") number = NextNumber();
            if (NumberTaken(number, 0)) return (0, $"{number} is already used by another repair.");
            body["stepAt"] = Now();
            var d = CleanRepair(body);
            var folder = Safe(number + " " + (string?)d["device"]);
            if (folder == "") folder = "Repair";
            var pick = folder;
            for (var i = 2; Directory.Exists(Path.Combine(Root, "Repairs", pick)); i++) pick = folder + " " + i;
            Directory.CreateDirectory(Path.Combine(Root, "Repairs", pick));
            var steps = Steps();
            var status = steps.Any(s => s.Id == (string?)body["status"]) ? (string)body["status"]! : steps.First(s => !s.Off).Id;
            var id = Insert("INSERT INTO repairs(number,status,customer_id,folder,data,created,updated) VALUES($n,$s,$c,$f,$d,$t,$t)",
                ("$n", number), ("$s", status), ("$c", Customer((long?)body["customerId"]) == null ? null : (long?)body["customerId"]), ("$f", pick), ("$d", d.ToJsonString()), ("$t", Now()));
            WriteRepairFile(id);
            return (id, null);
        }
    }

    bool NumberTaken(string number, long except) => Query("SELECT id FROM repairs WHERE number=$n AND id<>$i", r => r.GetInt64(0), ("$n", number), ("$i", except)).Count > 0;

    public string? Update(long id, JsonObject body)
    {
        lock (_lock)
        {
            var r = RepairRow(id);
            if (r == null) return "That repair no longer exists.";
            var merged = (JsonObject)JsonNode.Parse(r.Data)!;
            foreach (var kv in body) if (kv.Key is not ("timer" or "finished" or "stepAt")) merged[kv.Key] = kv.Value?.DeepClone();
            var number = body.ContainsKey("number") ? Cut((string?)body["number"], 40) : r.Number;
            if (number == "") return "A repair needs a number.";
            if (NumberTaken(number, id)) return $"{number} is already used by another repair.";
            var status = Steps().Any(s => s.Id == (string?)body["status"]) ? (string)body["status"]! : r.Status;
            if (status != r.Status) merged["stepAt"] = Now();
            var done = Done(Like(status));
            if (done && !Done(Like(r.Status))) { merged["finished"] = Now(); StopTimer(merged); }
            else if (!done) merged.Remove("finished");
            var cust = body.ContainsKey("customerId") ? (long?)body["customerId"] : r.CustomerId;
            Run("UPDATE repairs SET number=$n,status=$s,customer_id=$c,data=$d,updated=$t WHERE id=$i",
                ("$n", number), ("$s", status), ("$c", Customer(cust) == null ? null : cust), ("$d", CleanRepair(merged).ToJsonString()), ("$t", Now()), ("$i", id));
            WriteRepairFile(id);
            if ((merged["payments"] as JsonArray)?.Count > 0 && Setting("paystart") == null) SaveSetting("paystart", Now());
            if (status != r.Status) { ShowStep(id, status); Moved?.Invoke(id, r.Status, status); }
            return null;
        }
    }

    static void StopTimer(JsonObject d)
    {
        if (d["timer"] is not JsonObject t || (string?)t["since"] is not { } since) return;
        t["secs"] = Whole(t["secs"]) + Math.Max(0, (long)(DateTime.UtcNow - DateTime.Parse(since, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime()).TotalSeconds);
        t["since"] = null;
    }

    public bool Timer(long id, string what, long secs)
    {
        lock (_lock)
        {
            var r = RepairRow(id);
            if (r == null) return false;
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            var t = d["timer"] as JsonObject;
            if (t == null) d["timer"] = t = new JsonObject { ["secs"] = 0, ["since"] = null };
            var running = (string?)t["since"] != null;
            if (what == "toggle") what = running ? "stop" : "start";
            if (what == "start" && !running) t["since"] = Now();
            else if (what == "stop") StopTimer(d);
            else if (what == "reset") { t["secs"] = 0; t["since"] = null; }
            else if (what == "set") { t["secs"] = Math.Clamp(secs, 0, 99999999); if (running) t["since"] = Now(); }
            Run("UPDATE repairs SET data=$d,updated=$t WHERE id=$i", ("$d", d.ToJsonString()), ("$t", Now()), ("$i", id));
            WriteRepairFile(id);
            return true;
        }
    }

    public long? FindNumber(string number) => Query("SELECT id FROM repairs WHERE number=$n AND deleted=0", r => r.GetInt64(0), ("$n", number)) is [var id, ..] ? id : null;

    public JsonArray Export()
    {
        var people = Customers().OfType<JsonObject>().ToDictionary(c => (long)c["id"]!);
        return new([.. Query("SELECT * FROM repairs WHERE deleted=0 ORDER BY id", MapRepair).Select(r =>
        {
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            var c = r.CustomerId is long k ? people.GetValueOrDefault(k) : null;
            var o = new JsonObject { ["number"] = r.Number, ["status"] = r.Status, ["created"] = r.Created, ["finished"] = (string?)d["finished"], ["secs"] = d["timer"] is JsonObject t ? Whole(t["secs"]) : 0 };
            foreach (var f in new[] { "name", "phone", "email" }) o[f] = (string?)c?[f] ?? "";
            foreach (var f in new[] { "device", "model", "serial", "issue", "work" }) o[f] = (string?)d[f] ?? "";
            o["charges"] = d["charges"]?.DeepClone() ?? new JsonArray();
            o["payments"] = d["payments"]?.DeepClone() ?? new JsonArray();
            o["due"] = (string?)d["due"] ?? "";
            o["quote"] = (string?)d["quote"]?["status"] ?? "";
            return (JsonNode)o;
        })]);
    }

    public IEnumerable<string> PrivateWords()
    {
        foreach (var c in Customers().OfType<JsonObject>()) foreach (var f in CustomerFields) foreach (var line in ((string?)c[f] ?? "").Split('\n')) yield return line.Trim();
        foreach (var r in Query("SELECT * FROM repairs", MapRepair))
        {
            yield return r.Number;
            yield return r.Folder;
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            foreach (var f in TextFields) foreach (var line in ((string?)d[f] ?? "").Split('\n')) yield return line.Trim();
        }
        foreach (var f in Faults()) foreach (var line in FaultFields.SelectMany(k => ((string?)f[k] ?? "").Split('\n'))) yield return line.Trim();
        foreach (var p in (Setting("copies")?["list"] as JsonArray ?? []).OfType<JsonObject>()) yield return (string?)p["path"] ?? "";
        foreach (var f in Query("SELECT name FROM files", r => r.GetString(0))) yield return f;
        if (Setting("shop") is JsonObject s) foreach (var f in new[] { "name", "phone", "email", "web", "address", "taxno" }) foreach (var line in (s[f]?.ToString() ?? "").Split('\n')) yield return line.Trim();
    }

    public (long Repairs, long Customers, long Entries, long Files) Counts() => Query("SELECT (SELECT COUNT(*) FROM repairs),(SELECT COUNT(*) FROM customers),(SELECT COUNT(*) FROM entries),(SELECT COUNT(*) FROM files)", r => (r.GetInt64(0), r.GetInt64(1), r.GetInt64(2), r.GetInt64(3)))[0];

    string BackupDir => Path.Combine(Root, "Backups");

    static (long Repairs, string? Last)? Peek(string path)
    {
        try
        {
            using var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
            c.Open();
            using var ok = Cmd(c, "PRAGMA quick_check(1)", []);
            if ((string?)ok.ExecuteScalar() != "ok") return null;
            using var tables = Cmd(c, "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('repairs','customers','entries','files','settings')", []);
            if ((long)tables.ExecuteScalar()! != 5) return null;
            using var q = Cmd(c, "SELECT COUNT(*),MAX(updated) FROM repairs WHERE deleted=0", []);
            using var r = q.ExecuteReader();
            r.Read();
            return (r.GetInt64(0), r.IsDBNull(1) ? null : r.GetString(1));
        }
        catch (SqliteException) { return null; }
    }

    public JsonArray Backups() => new([.. new DirectoryInfo(BackupDir).GetFiles("*.db").OrderByDescending(f => f.LastWriteTimeUtc).Select(f =>
    {
        var p = Peek(f.FullName);
        return (JsonNode)new JsonObject { ["name"] = f.Name, ["at"] = f.LastWriteTimeUtc.ToString("o"), ["size"] = f.Length, ["repairs"] = p?.Repairs, ["last"] = p?.Last };
    })]);

    public string? AddBackup(string temp) => AddBackup(temp, out _);

    public string? AddBackup(string temp, out string name)
    {
        name = $"bench {DateTime.Now:yyyy-MM-dd HHmmss} added.db";
        if (Peek(temp) == null) return "That file is not a Repair Bench database, or it is damaged.";
        File.Copy(temp, Path.Combine(BackupDir, name), true);
        return null;
    }

    public string? Restore(string name)
    {
        lock (_lock)
        {
            var path = Path.Combine(BackupDir, name);
            if (name != Path.GetFileName(name) || !name.EndsWith(".db", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return "That backup is no longer there.";
            if (Peek(path) == null) return "That backup is damaged, so nothing was changed.";
            BackupTo(Path.Combine(BackupDir, $"bench {DateTime.Now:yyyy-MM-dd HHmmss} before restore.db"));
            var copies = Setting("copies");
            using (var from = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
            using (var to = Open()) { from.Open(); from.BackupDatabase(to); }
            Schema();
            if (copies != null) SaveSetting("copies", copies);
            return null;
        }
    }

    public void SetDeleted(long id, bool on)
    {
        Run("UPDATE repairs SET deleted=$d,updated=$t WHERE id=$i", ("$d", on ? 1 : 0), ("$t", Now()), ("$i", id));
        if (on && Setting("active") is JsonValue v && v.TryGetValue<long>(out var a) && a == id) SaveSetting("active", null);
    }

    public long AddEntry(long? repair, string? uid, string? at, string? tool, string? title, string? summary, JsonNode? data, long? file)
    {
        var when = DateTime.TryParse(at, null, System.Globalization.DateTimeStyles.RoundtripKind, out var t) ? t.ToUniversalTime().ToString("o") : Now();
        tool = Regex.IsMatch(tool ?? "", "^[a-z0-9-]{2,20}$") ? tool! : "note";
        if (uid != null && Query("SELECT id FROM entries WHERE uid=$u", r => r.GetInt64(0), ("$u", uid)) is [var have, ..]) return have;
        var id = Insert("INSERT INTO entries(uid,repair_id,at,tool,title,summary,data,file_id,in_report) VALUES($u,$r,$a,$o,$t,$s,$d,$f,$p)",
            ("$u", uid), ("$r", repair), ("$a", when), ("$o", tool), ("$t", Cut(title, 300) is { Length: > 0 } x ? x : "Result"), ("$s", Cut(summary, 8000)), ("$d", data?.ToJsonString()), ("$f", file), ("$p", tool is "flash" or "emmc" or "note" or "microscope" ? 0 : 1));
        if (repair is long i) Touch(i);
        return id;
    }

    public bool UpdateEntry(long id, JsonObject body)
    {
        var cur = Query("SELECT * FROM entries WHERE id=$i", r => (Obj: (JsonObject)MapEntry(r), Repair: r["repair_id"] as long?), ("$i", id)).FirstOrDefault();
        if (cur.Obj == null) return false;
        foreach (var kv in body) cur.Obj[kv.Key] = kv.Value?.DeepClone();
        var repair = body.ContainsKey("repairId") ? (long?)body["repairId"] : cur.Repair;
        Run("UPDATE entries SET repair_id=$r,title=$t,summary=$s,data=$d,in_report=$p WHERE id=$i", ("$r", repair), ("$t", Cut((string?)cur.Obj["title"], 300)), ("$s", Cut((string?)cur.Obj["summary"], 8000)),
            ("$d", cur.Obj["data"]?.ToJsonString()), ("$p", (bool?)cur.Obj["inReport"] == false ? 0 : 1), ("$i", id));
        if (repair != cur.Repair && cur.Obj["fileId"] is JsonNode f && repair is long to) MoveFile((long)f, to);
        if (cur.Repair is long a) Touch(a);
        if (repair is long b && b != cur.Repair) Touch(b);
        return true;
    }

    public void DeleteEntry(long id)
    {
        var repair = Query("SELECT repair_id FROM entries WHERE id=$i", r => r[0] as long?, ("$i", id)).FirstOrDefault();
        Run("DELETE FROM entries WHERE id=$i", ("$i", id));
        if (repair is long i) Touch(i);
    }

    void Touch(long id) { Run("UPDATE repairs SET updated=$t WHERE id=$i", ("$t", Now()), ("$i", id)); WriteRepairFile(id); }

    public static string KindFolder(string kind) => kind switch { "photo" => "Photos", "screenshot" => "Screenshots", "dump" => "Dumps", "report" => "Reports", _ => "Files" };

    public string NewPath(long? repair, string kind, string name)
    {
        lock (_lock)
        {
            var dir = repair is long id && RepairRow(id) is { } r ? Path.Combine("Repairs", r.Folder, KindFolder(kind)) : "Unfiled";
            Directory.CreateDirectory(Path.Combine(Root, dir));
            var ext = Safe(Path.GetExtension(name));
            var stem = Safe(Path.GetFileNameWithoutExtension(name));
            if (stem == "") stem = kind;
            var suffix = ext == "" ? "" : "." + ext.TrimStart('.');
            var pick = stem + suffix;
            for (var i = 2; File.Exists(Path.Combine(Root, dir, pick)); i++) pick = $"{stem} ({i}){suffix}";
            return Path.Combine(dir, pick);
        }
    }

    public async Task<JsonObject> SaveFile(long? repair, string kind, string name, Stream src, string? note, bool inReport)
    {
        var rel = NewPath(repair, kind, name);
        var full = Path.Combine(Root, rel);
        try
        {
            await using (var f = new FileStream(full, FileMode.CreateNew, FileAccess.Write)) await src.CopyToAsync(f);
        }
        catch { if (File.Exists(full)) File.Delete(full); throw; }
        return await Register(repair, kind, rel, note, inReport);
    }

    public async Task<JsonObject> Register(long? repair, string kind, string rel, string? note, bool inReport, string? sha = null)
    {
        var full = Path.Combine(Root, rel);
        if (sha == null) { await using var f = File.OpenRead(full); sha = Convert.ToHexStringLower(await SHA256.HashDataAsync(f)); }
        var id = Insert("INSERT INTO files(repair_id,at,kind,path,name,size,sha256,note,in_report) VALUES($r,$a,$k,$p,$n,$z,$h,$o,$q)", ("$r", repair), ("$a", Now()), ("$k", kind), ("$p", rel.Replace('\\', '/')),
            ("$n", Path.GetFileName(rel)), ("$z", new FileInfo(full).Length), ("$h", sha), ("$o", Cut(note, 1000)), ("$q", inReport ? 1 : 0));
        if (repair is long i) Touch(i);
        return FileRow(id)!;
    }

    public JsonObject? FileRow(long id) => Query("SELECT * FROM files WHERE id=$i", r => (JsonObject)MapFile(r), ("$i", id)).FirstOrDefault();

    public string? FilePath(long id)
    {
        var rel = Query("SELECT path FROM files WHERE id=$i", r => r.GetString(0), ("$i", id)).FirstOrDefault();
        if (rel == null) return null;
        var full = Path.GetFullPath(Path.Combine(Root, rel));
        return full.StartsWith(Path.GetFullPath(Root) + Path.DirectorySeparatorChar) && File.Exists(full) ? full : null;
    }

    void MoveFile(long file, long repair)
    {
        var from = FilePath(file);
        var row = FileRow(file);
        if (row == null) return;
        if (from != null)
        {
            var rel = NewPath(repair, (string)row["kind"]!, (string)row["name"]!);
            File.Move(from, Path.Combine(Root, rel));
            Run("UPDATE files SET path=$p,name=$n WHERE id=$i", ("$p", rel.Replace('\\', '/')), ("$n", Path.GetFileName(rel)), ("$i", file));
        }
        Run("UPDATE files SET repair_id=$r WHERE id=$i", ("$r", repair), ("$i", file));
    }

    public void UpdateFile(long id, JsonObject body)
    {
        if (body.ContainsKey("note")) Run("UPDATE files SET note=$n WHERE id=$i", ("$n", Cut((string?)body["note"], 1000)), ("$i", id));
        if (body.ContainsKey("inReport")) Run("UPDATE files SET in_report=$n WHERE id=$i", ("$n", (bool?)body["inReport"] == true ? 1 : 0), ("$i", id));
        FileTouch(id);
    }

    void FileTouch(long id) { if (Query("SELECT repair_id FROM files WHERE id=$i", r => r[0] as long?, ("$i", id)).FirstOrDefault() is long r) Touch(r); }

    public void DeleteFile(long id)
    {
        var path = FilePath(id);
        var repair = Query("SELECT repair_id FROM files WHERE id=$i", r => r[0] as long?, ("$i", id)).FirstOrDefault();
        Run("DELETE FROM files WHERE id=$i", ("$i", id));
        Run("UPDATE entries SET file_id=NULL WHERE file_id=$i", ("$i", id));
        if (path != null) File.Delete(path);
        if (repair is long r) Touch(r);
    }

    public void WriteRepairFile(long id)
    {
        lock (_lock)
        {
            var r = RepairRow(id);
            var o = Repair(id);
            if (r == null || o == null) return;
            o.Remove("folder");
            var dir = Path.Combine(Root, "Repairs", r.Folder);
            Directory.CreateDirectory(dir);
            var path = Path.Combine(dir, "repair.json");
            File.WriteAllText(path + ".tmp", o.ToJsonString(Pretty));
            File.Move(path + ".tmp", path, true);
        }
    }

    public string BackupTo(string path)
    {
        if (File.Exists(path)) File.Delete(path);
        Run("VACUUM INTO $p", ("$p", path));
        return path;
    }

    public string Mark() => Query("SELECT (SELECT COUNT(*)||'-'||COALESCE(MAX(updated),'') FROM repairs)||'/'||(SELECT COUNT(*) FROM customers)||'/'||(SELECT COUNT(*) FROM files)||'/'||(SELECT COUNT(*)||'-'||COALESCE(MAX(updated),'') FROM faults)||'/'||(SELECT COALESCE(SUM(LENGTH(value)),0) FROM settings WHERE key NOT IN ('copies','queue'))", r => r.GetString(0))[0];

    void DailyBackup()
    {
        var dir = Path.Combine(Root, "Backups");
        var today = Path.Combine(dir, $"bench {DateTime.Now:yyyy-MM-dd}.db");
        if (!File.Exists(today)) BackupTo(today);
        foreach (var old in Directory.GetFiles(dir, "bench ????-??-??.db").OrderByDescending(x => x).Skip(14)) File.Delete(old);
    }
}
