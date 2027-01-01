using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed partial class Store
{
    public record LinkRow(long RepairId, string App, string Ref, string? Url, JsonObject Sent);
    public record Received(long Id, bool Created, bool StatusChanged, List<string> Kept);

    static LinkRow MapLink(Microsoft.Data.Sqlite.SqliteDataReader r) => new((long)r["repair_id"], (string)r["app"], (string)r["ref"], Str(r, "url"), (JsonObject)JsonNode.Parse((string)r["sent"])!);

    public LinkRow? LinkFor(string app, string at) => Query("SELECT * FROM links WHERE app=$a AND ref=$r", MapLink, ("$a", app), ("$r", at)).FirstOrDefault();
    public LinkRow? LinkOf(long repair) => Query("SELECT * FROM links WHERE repair_id=$i ORDER BY rowid DESC", MapLink, ("$i", repair)).FirstOrDefault();
    public List<LinkRow> LinksSince(string app, string since) => Query("SELECT l.* FROM links l JOIN repairs r ON r.id=l.repair_id WHERE l.app=$a AND r.updated>$s ORDER BY r.updated,r.id LIMIT 200", MapLink, ("$a", app), ("$s", since));
    public void KeepSentFile(LinkRow l, long file)
    {
        lock (_lock)
        {
            if (LinkFor(l.App, l.Ref) is not { } now) return;
            if (now.Sent["files"] is not JsonArray list) now.Sent["files"] = list = [];
            list.Add(file);
            Run("UPDATE links SET sent=$s WHERE app=$a AND ref=$r", ("$s", now.Sent.ToJsonString()), ("$a", l.App), ("$r", l.Ref));
        }
    }

    public void DropLinks(string app) => Run("DELETE FROM links WHERE app=$a", ("$a", app));

    static readonly string[] TakenText = ["device", "model", "serial", "accessories", "issue"];
    static readonly string[] TakenPerson = ["name", "phone", "email", "address"];

    static void Merge(JsonObject now, JsonObject sent, JsonObject body, string[] fields, string prefix, JsonObject change, List<string> kept, int max)
    {
        foreach (var f in fields)
        {
            if (body[f] is not JsonValue v) continue;
            var fresh = Cut(v.ToString(), max);
            var last = (string?)sent[prefix + f];
            if (fresh == last) continue;
            var here = (string?)now[f] ?? "";
            sent[prefix + f] = fresh;
            if (here == fresh) continue;
            if (here == "" || here == last) change[f] = fresh; else kept.Add(prefix + f);
        }
    }

    long? Person(JsonObject who)
    {
        var name = Cut((string?)who["name"], 500);
        if (name == "") return null;
        string Digits(string? s) => new([.. (s ?? "").Where(char.IsDigit)]);
        var phone = Digits((string?)who["phone"]);
        var email = Cut((string?)who["email"], 500);
        foreach (var c in Customers().OfType<JsonObject>())
            if (string.Equals((string?)c["name"], name, StringComparison.OrdinalIgnoreCase) && (phone.Length > 5 && Digits((string?)c["phone"]) == phone || email != "" && string.Equals((string?)c["email"], email, StringComparison.OrdinalIgnoreCase)))
                return (long)c["id"]!;
        return SaveCustomer(null, new JsonObject { ["name"] = name, ["phone"] = who["phone"]?.DeepClone(), ["email"] = who["email"]?.DeepClone(), ["address"] = who["address"]?.DeepClone() });
    }

    public Received Receive(string app, string at, JsonObject body, bool again)
    {
        lock (_lock)
        {
            var link = LinkFor(app, at);
            var row = link == null ? null : RepairRow(link.RepairId);
            if (link != null && (row == null || row.Deleted))
            {
                if (!again) return new(0, false, false, []);
                Run("DELETE FROM links WHERE app=$a AND ref=$r", ("$a", app), ("$r", at));
                link = null;
            }
            var url = (string?)body["url"];
            var who = body["customer"] as JsonObject;
            var charges = body["charges"] is JsonArray ? CleanRows(body["charges"], ["name"], ["qty", "price"]) : null;
            var status = (string?)body["status"];
            var sent = link?.Sent ?? new JsonObject();
            var kept = new List<string>();
            if (link == null)
            {
                foreach (var f in TakenText) if (body[f] is JsonValue v) sent[f] = Cut(v.ToString(), 8000);
                if (who != null) foreach (var f in TakenPerson) if (who[f] is JsonValue v) sent["customer." + f] = Cut(v.ToString(), 500);
                if (charges != null) sent["charges"] = charges.ToJsonString();
                if (status != null) sent["status"] = status;
                var o = new JsonObject { ["status"] = status, ["customerId"] = who == null ? null : Person(who), ["charges"] = charges?.DeepClone() };
                foreach (var f in TakenText) if (sent[f] != null) o[f] = sent[f]!.DeepClone();
                var (id, error) = Create(o);
                if (error != null) throw new InvalidOperationException(error);
                Run("INSERT INTO links(repair_id,app,ref,url,sent) VALUES($i,$a,$r,$u,$s)", ("$i", id), ("$a", app), ("$r", at), ("$u", url), ("$s", sent.ToJsonString()));
                return new(id, true, false, kept);
            }
            var d = (JsonObject)JsonNode.Parse(row!.Data)!;
            var change = new JsonObject();
            Merge(d, sent, body, TakenText, "", change, kept, 8000);
            if (charges != null && charges.ToJsonString() is var rows && rows != (string?)sent["charges"])
            {
                var here = CleanRows(d["charges"], ["name"], ["qty", "price"]);
                if (here.Count == 0 || here.ToJsonString() == (string?)sent["charges"]) change["charges"] = charges.DeepClone(); else if (here.ToJsonString() != rows) kept.Add("charges");
                sent["charges"] = rows;
            }
            if (status != null && status != (string?)sent["status"]) { sent["status"] = status; if (status != Like(row.Status)) change["status"] = status; }
            if (who != null)
            {
                if (Customer(row.CustomerId) is { } person)
                {
                    var same = (string?)person["name"] is var known && (known == (string?)sent["customer.name"] || known == Cut((string?)who["name"], 500));
                    var edit = new JsonObject();
                    Merge(person, sent, who, TakenPerson, "customer.", edit, kept, 500);
                    if (!same) { kept.AddRange(edit.Select(e => "customer." + e.Key)); edit.Clear(); }
                    if (edit.Count > 0 && !(edit.ContainsKey("name") && (string?)edit["name"] == "")) { foreach (var kv in edit) person[kv.Key] = kv.Value?.DeepClone(); SaveCustomer(row.CustomerId, person); Touch(row.Id); }
                }
                else if (Person(who) is long made) { foreach (var f in TakenPerson) if (who[f] is JsonValue v) sent["customer." + f] = Cut(v.ToString(), 500); change["customerId"] = made; }
            }
            if (change.Count > 0 && Update(row.Id, change) is string e) throw new InvalidOperationException(e);
            Run("UPDATE links SET sent=$s,url=COALESCE($u,url) WHERE app=$a AND ref=$r", ("$s", sent.ToJsonString()), ("$u", url), ("$a", app), ("$r", at));
            return new(row.Id, false, change.ContainsKey("status"), kept);
        }
    }
}

public sealed partial class Connect(Store store, Live live, Marks marks, ILogger<Connect> log) : BackgroundService
{
    public static readonly int Port = int.TryParse(Environment.GetEnvironmentVariable("BENCH_LINK_PORT"), out var n) ? n : 47802;
    const int MaxJson = 1 << 20, MaxPhoto = 30 << 20;
    readonly SemaphoreSlim _gate = new(1, 1), _photo = new(1, 1);
    readonly ConcurrentDictionary<string, (int Count, long Minute)> _wrong = new();
    WebApplication? _app;
    string? _error;

    sealed class Refused(int code, string key, string text) : Exception(text) { public int Code => code; public string Key => key; }

    [GeneratedRegex("^[A-Za-z0-9._~-]{1,80}$")] private static partial Regex RefShape();
    static string Hash(string s) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(s)));

    JsonObject Saved() => store.Setting("connect") as JsonObject ?? new JsonObject { ["on"] = false, ["apps"] = new JsonArray() };
    static IEnumerable<JsonObject> Apps(JsonObject s) => (s["apps"] as JsonArray ?? []).OfType<JsonObject>();

    public string? NameOf(string app) => (string?)Apps(Saved()).FirstOrDefault(a => (string?)a["id"] == app)?["name"];

    public bool Has(string name) { var s = Saved(); return (bool?)s["on"] == true && Apps(s).Any(a => ((string?)a["name"] ?? "").Contains(name, StringComparison.OrdinalIgnoreCase)); }

    public JsonObject State()
    {
        var s = Saved();
        return new JsonObject
        {
            ["on"] = (bool?)s["on"] == true, ["running"] = _app != null, ["error"] = _error, ["port"] = Port, ["ips"] = new JsonArray([.. Phone.Addresses().Select(a => JsonValue.Create(a))]),
            ["apps"] = new JsonArray([.. Apps(s).Select(a => (JsonNode)new JsonObject { ["id"] = (string?)a["id"], ["name"] = (string?)a["name"], ["made"] = (string?)a["made"], ["used"] = (string?)a["used"] })]),
        };
    }

    public async Task Turn(bool on) { lock (_wrong) { var s = Saved(); s["on"] = on; store.SaveSetting("connect", s); } await Apply(); Tell(); }

    string Code(string token) => "RB1." + Convert.ToBase64String(Encoding.UTF8.GetBytes(new JsonObject { ["v"] = 1, ["urls"] = new JsonArray([.. Phone.Addresses().Append(Environment.MachineName).Select(a => JsonValue.Create($"http://{a}:{Port}"))]), ["token"] = token, ["name"] = Environment.MachineName }.ToJsonString())).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public async Task<JsonObject> Add(string? id, string name)
    {
        var token = "rb_" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        lock (_wrong)
        {
            var s = Saved();
            var apps = s["apps"] as JsonArray ?? [];
            s["apps"] = apps = (JsonArray)apps.DeepClone();
            var have = id == null ? null : apps.OfType<JsonObject>().FirstOrDefault(a => (string?)a["id"] == id);
            if (id != null && have == null) throw new InvalidOperationException("That connection is no longer there.");
            if (have != null) have["hash"] = Hash(token);
            else
            {
                if (apps.Count >= 10) throw new InvalidOperationException("Remove a connection you no longer use first.");
                name = Store.Cut(name, 40);
                apps.Add(new JsonObject { ["id"] = Guid.NewGuid().ToString("N")[..12], ["name"] = name == "" ? "Verkly" : name, ["hash"] = Hash(token), ["made"] = DateTime.UtcNow.ToString("o"), ["used"] = null });
            }
            s["on"] = true;
            store.SaveSetting("connect", s);
        }
        await Apply();
        Tell();
        return new JsonObject { ["code"] = Code(token), ["error"] = _error };
    }

    public async Task Remove(string id)
    {
        lock (_wrong)
        {
            var s = Saved();
            s["apps"] = new JsonArray([.. Apps(s).Where(a => (string?)a["id"] != id).Select(a => a.DeepClone())]);
            store.SaveSetting("connect", s);
            store.DropLinks(id);
        }
        await Apply();
        Tell();
    }

    async Task Apply()
    {
        await _gate.WaitAsync();
        try
        {
            var s = Saved();
            var want = (bool?)s["on"] == true && Apps(s).Any();
            if (want && _app == null)
            {
                var b = WebApplication.CreateSlimBuilder();
                b.Logging.ClearProviders();
                b.WebHost.ConfigureKestrel(k => { k.Listen(IPAddress.Any, Port); k.Limits.MaxRequestBodySize = MaxPhoto; k.Limits.MaxConcurrentConnections = 50; k.AddServerHeader = false; });
                var app = b.Build();
                app.Run(Serve);
                try { await app.StartAsync(); _app = app; _error = null; }
                catch (Exception e) when (e is IOException or SocketException) { await app.DisposeAsync(); log.LogWarning("Connections: {Text}", e.Message); _error = $"Another program is using port {Port}, so other apps cannot connect."; }
            }
            else if (!want)
            {
                _error = null;
                if (_app is { } a) { _app = null; using var soon = new CancellationTokenSource(1500); try { await a.StopAsync(soon.Token); } catch (OperationCanceledException) { } await a.DisposeAsync(); }
            }
        }
        finally { _gate.Release(); }
    }

    void Tell() => live.Send("connect", null);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await Apply();
        try { while (true) { await Task.Delay(60000, stop); await Apply(); foreach (var k in _wrong.Where(w => w.Value.Minute < Environment.TickCount64 / 60000 - 1).Select(w => w.Key).ToList()) _wrong.TryRemove(k, out _); } }
        catch (OperationCanceledException) { if (_app is { } a) await a.DisposeAsync(); }
    }

    static bool Near(IPAddress? ip)
    {
        if (ip == null) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = ip.GetAddressBytes();
        return b[0] == 10 || b[0] == 172 && b[1] is >= 16 and < 32 || b[0] == 192 && b[1] == 168 || b[0] == 100 && b[1] is >= 64 and < 128 || b[0] == 169 && b[1] == 254;
    }

    static Task Say(HttpContext x, int code, JsonObject o) { x.Response.StatusCode = code; x.Response.ContentType = "application/json; charset=utf-8"; return x.Response.WriteAsync(o.ToJsonString()); }

    async Task Serve(HttpContext x)
    {
        x.Response.Headers["X-Content-Type-Options"] = "nosniff";
        x.Response.Headers.CacheControl = "no-store";
        try { await Route(x); }
        catch (Refused r) { await Say(x, r.Code, new JsonObject { ["error"] = r.Key, ["message"] = r.Message }); }
        catch (BadHttpRequestException e) { if (!x.Response.HasStarted) await Say(x, e.StatusCode, new JsonObject { ["error"] = e.StatusCode == 413 ? "too_big" : "bad_request", ["message"] = e.StatusCode == 413 ? "That is too big." : "That did not arrive in one piece." }); }
        catch (OperationCanceledException) { }
        catch (Exception e)
        {
            log.LogError(e, "{Method} {Path} failed", x.Request.Method, x.Request.Path.Value);
            if (!x.Response.HasStarted) await Say(x, 500, new JsonObject { ["error"] = "failed", ["message"] = "Something went wrong in Repair Bench. Details are in bench.log on that PC." });
        }
    }

    string Who(HttpContext x)
    {
        if (!Near(x.Connection.RemoteIpAddress) && !Phone.Addresses().Contains(x.Connection.RemoteIpAddress!.MapToIPv4().ToString())) throw new Refused(403, "not_local", "Repair Bench only answers apps on its own network.");
        var from = x.Connection.RemoteIpAddress!.ToString();
        var minute = Environment.TickCount64 / 60000;
        if (_wrong.TryGetValue(from, out var w) && w.Minute == minute && w.Count >= 20) throw new Refused(429, "slow_down", "Too many wrong tokens. Wait a minute.");
        var given = x.Request.Headers.Authorization.ToString();
        var hash = Encoding.ASCII.GetBytes(Hash(given.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? given[7..].Trim() : ""));
        JsonObject? hit = null;
        lock (_wrong)
        {
            var s = Saved();
            foreach (var a in Apps(s)) if (CryptographicOperations.FixedTimeEquals(hash, Encoding.ASCII.GetBytes((string?)a["hash"] ?? ""))) hit = a;
            if (hit != null && (!DateTime.TryParse((string?)hit["used"], null, System.Globalization.DateTimeStyles.RoundtripKind, out var t) || DateTime.UtcNow - t > TimeSpan.FromMinutes(1))) { hit["used"] = DateTime.UtcNow.ToString("o"); store.SaveSetting("connect", s); }
        }
        if (hit != null) return (string)hit["id"]!;
        _wrong.AddOrUpdate(from, (1, minute), (_, o) => o.Minute == minute ? (o.Count + 1, minute) : (1, minute));
        x.Response.Headers.WWWAuthenticate = "Bearer";
        throw new Refused(401, "wrong_token", "This connection has been removed or its code was replaced. Connect again with a new code.");
    }

    async Task Route(HttpContext x)
    {
        var app = Who(x);
        var p = (x.Request.Path.Value ?? "").Trim('/').Split('/');
        var how = x.Request.Method;
        if (p[0] != "v1") throw new Refused(404, "not_found", "There is nothing at that address.");
        if (p.Length == 1 && how == "GET")
        {
            await Say(x, 200, new JsonObject { ["app"] = "CircuitScope OBS Repair Bench", ["version"] = Updates.Current.ToString(3), ["api"] = 1, ["name"] = Environment.MachineName, ["connection"] = NameOf(app), ["statuses"] = new JsonArray([.. Store.Statuses.Select(s => JsonValue.Create(s))]), ["steps"] = new JsonArray([.. store.Steps().Where(s => !s.Off).Select(s => (JsonNode)new JsonObject { ["name"] = Named(s), ["status"] = s.Like })]) });
            return;
        }
        if (p.Length < 2 || p[1] != "repairs") throw new Refused(404, "not_found", "There is nothing at that address.");
        if (p.Length == 2 && how == "GET") { await Changed(x, app); return; }
        if (p.Length < 3 || !RefShape().IsMatch(p[2])) throw new Refused(400, "bad_ref", "The reference can use letters, numbers, dots, dashes and underscores, up to 80 characters.");
        if (p.Length == 3 && how == "PUT") { await Take(x, app, p[2]); return; }
        var link = store.LinkFor(app, p[2]) ?? throw new Refused(404, "unknown_repair", "Repair Bench does not have that repair.");
        if (store.RepairRow(link.RepairId) is not { Deleted: false }) throw new Refused(410, "deleted", "That repair was deleted in Repair Bench.");
        if (p.Length == 3 && how == "GET") { await Say(x, 200, Show(link)!); return; }
        if (p.Length == 4 && p[3] == "photos" && how == "POST") { await Photo(x, link); return; }
        if (p.Length == 5 && p[3] == "files" && how == "GET" && long.TryParse(p[4], out var file)) { await Give(x, link, file); return; }
        throw new Refused(405, "not_allowed", "That is not something Repair Bench can do with a repair.");
    }

    static async Task<byte[]> Body(HttpContext x, int max)
    {
        if (x.Request.ContentLength > max) throw new Refused(413, "too_big", "That is too big.");
        using var ms = new MemoryStream();
        var buf = new byte[81920];
        int n;
        while ((n = await x.Request.Body.ReadAsync(buf, x.RequestAborted)) > 0) { ms.Write(buf, 0, n); if (ms.Length > max) throw new Refused(413, "too_big", "That is too big."); }
        return ms.ToArray();
    }

    static void Check(JsonObject o)
    {
        void Words(JsonObject from, string prefix, params string[] keys) { foreach (var k in keys) if (from[k] is { } v) { if (v.GetValueKind() is JsonValueKind.Number or JsonValueKind.String) from[k] = v.ToString(); else throw new Refused(400, "bad_field", $"{prefix}{k} must be text."); } }
        Words(o, "", "device", "model", "serial", "accessories", "issue", "status", "url");
        if (o["customer"] is { } c) { if (c is not JsonObject who) throw new Refused(400, "bad_field", "customer must be an object."); Words(who, "customer.", "name", "phone", "email", "address"); }
        if (o["charges"] is { } rows)
        {
            if (rows is not JsonArray list) throw new Refused(400, "bad_field", "charges must be a list.");
            foreach (var r in list)
            {
                if (r is not JsonObject line) throw new Refused(400, "bad_field", "Each charge must be an object.");
                Words(line, "charges.", "name");
                foreach (var k in new[] { "qty", "price" }) if (line[k] is { } v && (v is not JsonValue || v.GetValueKind() != JsonValueKind.Number)) throw new Refused(400, "bad_field", $"charges.{k} must be a number.");
            }
        }
        if (o["again"] is { } a && a.GetValueKind() is not (JsonValueKind.True or JsonValueKind.False)) throw new Refused(400, "bad_field", "again must be true or false.");
        if (o["status"] is { } st && !Store.Statuses.Contains(st.ToString())) throw new Refused(400, "bad_status", "Use one of: " + string.Join(", ", Store.Statuses) + ".");
        if (o["url"] is { } u && !(u.ToString().Length <= 500 && Uri.TryCreate(u.ToString(), UriKind.Absolute, out var link) && link.Scheme is "http" or "https")) throw new Refused(400, "bad_url", "url must be a full web address.");
    }

    async Task Take(HttpContext x, string app, string at)
    {
        JsonObject body;
        try { body = JsonNode.Parse(await Body(x, MaxJson), null, new JsonDocumentOptions { AllowDuplicateProperties = false }) as JsonObject ?? throw new Refused(400, "bad_json", "Send a JSON object."); Check(body); }
        catch (Exception e) when (e is JsonException or ArgumentException or InvalidOperationException) { throw new Refused(400, "bad_json", "That is not valid JSON."); }
        if (store.LinkFor(app, at) == null && Store.Cut(body["device"]?.ToString(), 100) == "") throw new Refused(400, "no_device", "A new repair needs a device.");
        var got = store.Receive(app, at, body, body["again"]?.GetValueKind() == JsonValueKind.True);
        if (got.Id == 0) throw new Refused(410, "deleted", "That repair was deleted in Repair Bench. Send again: true to make a new one.");
        var row = store.RepairRow(got.Id)!;
        if (got.StatusChanged) marks.Status(row);
        if (store.ActiveId == got.Id) live.Send("state", ApiController.State(store));
        live.Send("incoming", new JsonObject { ["id"] = got.Id, ["made"] = got.Created, ["from"] = NameOf(app), ["number"] = row.Number, ["device"] = body["device"]?.ToString() ?? "" });
        var o = Show(store.LinkFor(app, at)!)!;
        o["created_now"] = got.Created;
        o["kept"] = new JsonArray([.. got.Kept.Select(k => JsonValue.Create(k))]);
        await Say(x, got.Created ? 201 : 200, o);
    }

    async Task Changed(HttpContext x, string app)
    {
        var since = "";
        if (x.Request.Query["since"].ToString() is { Length: > 0 } s)
        {
            if (!DateTimeOffset.TryParse(s.Replace(' ', '+'), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var t)) throw new Refused(400, "bad_since", "since must be a time such as 2026-12-30T09:00:00Z.");
            since = t.UtcDateTime.ToString("o");
        }
        var now = DateTime.UtcNow.ToString("o");
        var links = store.LinksSince(app, since);
        var list = links.Select(l => Show(l) as JsonNode).ToArray();
        await Say(x, 200, new JsonObject { ["next"] = links.Count > 0 ? (string?)list[^1]!["updated"] : since != "" ? since : now, ["more"] = links.Count == 200, ["repairs"] = new JsonArray(list) });
    }

    JsonObject? Show(Store.LinkRow l)
    {
        if (store.RepairRow(l.RepairId) is not { } row) return null;
        if (row.Deleted) return new JsonObject { ["ref"] = l.Ref, ["number"] = row.Number, ["deleted"] = true, ["updated"] = row.Updated };
        var r = store.Repair(l.RepairId)!;
        var secs = r["timer"] is JsonObject t ? (long?)t["secs"] ?? 0 : 0;
        if ((string?)(r["timer"] as JsonObject)?["since"] is { } start) secs += Math.Max(0, (long)(DateTime.UtcNow - DateTime.Parse(start, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime()).TotalSeconds);
        var mine = (l.Sent["files"] as JsonArray ?? []).Select(f => (long)f!).ToHashSet();
        var o = new JsonObject { ["ref"] = l.Ref, ["number"] = row.Number, ["deleted"] = false, ["status"] = store.Like(row.Status), ["step"] = Named(store.StepOf(row.Status)), ["on_bench"] = store.ActiveId == row.Id, ["created"] = row.Created, ["updated"] = row.Updated, ["finished"] = r["finished"]?.DeepClone(), ["seconds"] = secs };
        foreach (var f in new[] { "device", "model", "serial", "issue", "diagnosis", "work", "result", "warranty" }) o[f] = (string?)r[f] ?? "";
        o["parts"] = r["parts"]?.DeepClone() ?? new JsonArray();
        o["charges"] = r["charges"]?.DeepClone() ?? new JsonArray();
        o["quote"] = r["quote"] is JsonObject q ? new JsonObject { ["status"] = q["status"]?.DeepClone(), ["total"] = q["total"]?.DeepClone(), ["by"] = q["by"]?.DeepClone(), ["at"] = q["at"]?.DeepClone(), ["decided"] = q["decided"]?.DeepClone() } : null;
        o["results"] = new JsonArray([.. r["entries"]!.AsArray().OfType<JsonObject>().Where(e => (bool)e["inReport"]!).Select(e => (JsonNode)new JsonObject { ["id"] = e["id"]!.DeepClone(), ["at"] = e["at"]!.DeepClone(), ["tool"] = e["tool"]!.DeepClone(), ["title"] = e["title"]!.DeepClone(), ["summary"] = (string?)e["summary"] ?? "" })]);
        o["files"] = new JsonArray([.. r["files"]!.AsArray().OfType<JsonObject>().Where(Shared).Select(f => (JsonNode)new JsonObject { ["id"] = f["id"]!.DeepClone(), ["kind"] = (string)f["kind"]! == "screenshot" ? "photo" : f["kind"]!.DeepClone(), ["name"] = f["name"]!.DeepClone(), ["caption"] = (string?)f["note"] ?? "", ["size"] = f["size"]!.DeepClone(), ["sha256"] = f["sha256"]!.DeepClone(), ["from_you"] = mine.Contains((long)f["id"]!), ["path"] = $"/v1/repairs/{l.Ref}/files/{(long)f["id"]!}" })]);
        o["open"] = $"http://localhost:47800/repair/{row.Id}";
        return o;
    }

    static string Named(Step s) => s.Name != "" ? s.Name : s.Like switch { "booked" => "Booked in", "diagnosing" => "Diagnosing", "approval" => "Waiting for approval", "waiting" => "Waiting for parts", "repairing" => "Repairing", "testing" => "Testing", "complete" => "Complete", "collected" => "Collected", _ => "Not repairable" };

    static bool Shared(JsonObject f) => (string)f["kind"]! == "report" || (string)f["kind"]! is "photo" or "screenshot" && (bool)f["inReport"]!;

    async Task Photo(HttpContext x, Store.LinkRow link)
    {
        var b = await Body(x, MaxPhoto);
        var jpg = b.Length > 100 && b[0] == 0xFF && b[1] == 0xD8;
        var png = b.Length > 100 && b.AsSpan().StartsWith<byte>([0x89, 0x50, 0x4E, 0x47]);
        if (!jpg && !png) throw new Refused(415, "not_a_photo", "Send a JPEG or PNG picture as the body.");
        var sha = Convert.ToHexStringLower(SHA256.HashData(b));
        await _photo.WaitAsync(x.RequestAborted);
        try { await Say(x, await AddPhoto(link, b, jpg, sha, x.Request.Query["caption"].ToString()) is var (id, added) && added ? 201 : 200, new JsonObject { ["id"] = id, ["added"] = added }); }
        finally { _photo.Release(); }
    }

    async Task<(long Id, bool Added)> AddPhoto(Store.LinkRow link, byte[] b, bool jpg, string sha, string caption)
    {
        var had = store.Files(link.RepairId).OfType<JsonObject>().FirstOrDefault(f => (string?)f["sha256"] == sha);
        if (had == null)
        {
            using var src = new MemoryStream(b);
            had = await store.SaveFile(link.RepairId, "photo", $"{NameOf(link.App) ?? "Photo"} {DateTime.Now:yyyy-MM-dd HHmmss}{(jpg ? ".jpg" : ".png")}", src, Store.Cut(caption, 300), true);
            store.KeepSentFile(link, (long)had["id"]!);
            live.Send("entries", link.RepairId);
            return ((long)had["id"]!, true);
        }
        return ((long)had["id"]!, false);
    }

    async Task Give(HttpContext x, Store.LinkRow link, long id)
    {
        var f = store.Files(link.RepairId).OfType<JsonObject>().FirstOrDefault(f => (long)f["id"]! == id);
        if (f == null || !Shared(f) || store.FilePath(id) is not { } path) throw new Refused(404, "unknown_file", "That file is no longer there.");
        x.Response.ContentType = Path.GetExtension(path).ToLowerInvariant() switch { ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".webp" => "image/webp", ".pdf" => "application/pdf", _ => "application/octet-stream" };
        x.Response.ContentLength = new FileInfo(path).Length;
        await x.Response.SendFileAsync(path);
    }
}

[ApiController]
public sealed class ConnectController(Store store, Connect link) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };

    [HttpGet("api/connect")] public IActionResult State() => J(link.State());
    [HttpPut("api/connect")] public async Task<IActionResult> Turn([FromBody] JsonObject body) { await link.Turn((bool?)body["on"] == true); return J(link.State()); }
    [HttpPost("api/connect/apps")] public async Task<IActionResult> Add([FromBody] JsonObject body) => J(await link.Add((string?)body["id"], (string?)body["name"] ?? ""));
    [HttpDelete("api/connect/apps/{id}")] public async Task<IActionResult> Remove(string id) { await link.Remove(id); return J(link.State()); }
    [HttpGet("api/repairs/{id:long}/link")] public IActionResult Of(long id) => store.LinkOf(id) is { } l && link.NameOf(l.App) is { } name ? J(new JsonObject { ["name"] = name, ["url"] = l.Url, ["ref"] = l.Ref }) : J(null);
}
