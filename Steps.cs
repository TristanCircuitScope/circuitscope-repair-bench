using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed record Step(string Id, string Name, string Like, string Badge, string Show, bool Off, JsonObject? Do = null)
{
    public bool Own => Id != Like;
    public JsonObject Json() => new() { ["id"] = Id, ["name"] = Name, ["like"] = Like, ["badge"] = Badge, ["show"] = Show, ["off"] = Off, ["do"] = Do?.DeepClone() };
}

public sealed partial class Store
{
    public static readonly string[] Views = ["bar", "headline", "ticket", "diagnosis", "update", "complete"];
    [GeneratedRegex("^s[0-9a-f]{8}$")] private static partial Regex StepShape();

    static string Line(JsonNode? n, int max) => Regex.Replace(Cut(n is JsonValue ? n.ToString() : "", 200), @"\s+", " ").Trim() is var s && s.Length > max ? s[..max].Trim() : s;

    static List<Step> CleanSteps(JsonArray? list)
    {
        var all = new List<Step>();
        foreach (var x in (list ?? []).OfType<JsonObject>().Take(60))
        {
            var id = x["id"]?.ToString() ?? "";
            var fixedOne = Statuses.Contains(id);
            var name = Line(x["name"], 40);
            if (!fixedOne && name == "") continue;
            if (!fixedOne && !StepShape().IsMatch(id)) id = "s" + Guid.NewGuid().ToString("N")[..8];
            if (all.Any(s => s.Id == id)) continue;
            var like = fixedOne ? id : x["like"]?.ToString() is { } l && Statuses.Contains(l) ? l : "repairing";
            var show = x["show"]?.ToString() ?? "";
            all.Add(new(id, name, like, Line(x["badge"], 30), Views.Contains(show) ? show : "", x["off"] is JsonValue v && v.TryGetValue<bool>(out var off) && off, CleanDo(x["do"])));
        }
        foreach (var s in Statuses) if (all.All(a => a.Id != s)) all.Add(new(s, "", s, "", "", false));
        return all;
    }

    public static JsonObject? CleanDo(JsonNode? n)
    {
        if (n is not JsonObject d) return null;
        bool On(string k) => d[k] is JsonValue v && v.TryGetValue<bool>(out var on) && on;
        var o = new JsonObject { ["on"] = On("on"), ["scene"] = Cut(d["scene"]?.ToString(), 200), ["bench"] = Cut(d["bench"]?.ToString(), 60), ["timer"] = d["timer"]?.ToString() is "start" or "stop" ? d["timer"]!.ToString() : "", ["shot"] = On("shot"), ["clip"] = On("clip"), ["chapter"] = On("chapter"), ["say"] = Line(d["say"], 200) };
        return o.Any(x => x.Value is JsonValue v && (v.TryGetValue<bool>(out var b) ? b : v.ToString() != "")) ? o : null;
    }

    public List<Step> Steps() => CleanSteps(Setting("steps") as JsonArray);
    public Step StepOf(string id) => Steps().FirstOrDefault(s => s.Id == id) ?? new(id, "", Statuses.Contains(id) ? id : "repairing", "", "", false);
    public string Like(string id) => Statuses.Contains(id) ? id : StepOf(id).Like;
    public static bool Done(string like) => like is "complete" or "collected" or "unrepairable";
    public JsonArray StepsJson() => new([.. Steps().Select(s => (JsonNode)s.Json())]);

    public JsonArray StepsToEdit()
    {
        var lines = (Setting("overlay") as JsonObject)?["lines"] as JsonObject;
        var used = Query("SELECT status,COUNT(*) FROM repairs WHERE deleted=0 GROUP BY status", r => (r.GetString(0), r.GetInt64(1))).ToDictionary(x => x.Item1, x => x.Item2);
        return new([.. Steps().Select(s => { var o = s.Json(); o["line"] = lines?[s.Id]?.ToString() ?? ""; o["used"] = used.GetValueOrDefault(s.Id); return (JsonNode)o; })]);
    }

    public string? SaveSteps(JsonArray list)
    {
        lock (_lock)
        {
            var was = Steps();
            foreach (var x in list.OfType<JsonObject>()) if (!Statuses.Contains(x["id"]?.ToString() ?? "") && !StepShape().IsMatch(x["id"]?.ToString() ?? "")) x["id"] = "s" + Guid.NewGuid().ToString("N")[..8];
            var now = CleanSteps(list);
            if (now.All(s => s.Off)) return "Keep at least one step in use.";
            foreach (var s in was.Where(s => s.Own && now.All(n => n.Id != s.Id)))
                Run("UPDATE repairs SET status=$n,updated=$t WHERE status=$o", ("$n", s.Like), ("$o", s.Id), ("$t", Now()));
            SaveSetting("steps", new JsonArray([.. now.Select(s => (JsonNode)s.Json())]));
            var overlay = Setting("overlay") as JsonObject ?? new JsonObject();
            var lines = overlay["lines"] as JsonObject ?? new JsonObject();
            foreach (var gone in lines.Select(l => l.Key).Where(k => now.All(n => n.Id != k)).ToList()) lines.Remove(gone);
            foreach (var x in list.OfType<JsonObject>())
            {
                if (x["line"] is not JsonValue v || now.All(n => n.Id != x["id"]!.ToString())) continue;
                if (Line(v, 40) is { Length: > 0 } text) lines[x["id"]!.ToString()] = text; else lines.Remove(x["id"]!.ToString());
            }
            overlay["lines"] = lines.DeepClone();
            SaveSetting("overlay", overlay);
            return null;
        }
    }

    public string? StepBeside(long id, int by)
    {
        if (RepairRow(id) is not { } r) return null;
        var list = Steps().Where(s => !s.Off || s.Id == r.Status).ToList();
        var at = list.FindIndex(s => s.Id == r.Status) + by;
        return at >= 0 && at < list.Count ? list[at].Id : null;
    }

    public string? PickStep(long id, string status)
    {
        lock (_lock)
        {
            if (Steps().All(s => s.Id != status)) return "That step no longer exists.";
            if (Update(id, new JsonObject { ["status"] = status }) is { } bad) return bad;
            var o = Setting("overlay") as JsonObject ?? new JsonObject();
            var now = (string?)o["banner"] ?? "";
            if (now == "brb" || ActiveId != id) return null;
            if (now == "" && StepOf(status).Show == "" && (o["stepcard"] is not JsonValue v || !v.TryGetValue<bool>(out var on) || on)) o["banner"] = "ticket";
            o["seq"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            SaveSetting("overlay", o);
            return null;
        }
    }

    void ShowStep(long id, string status)
    {
        if (ActiveId != id) return;
        var step = StepOf(status);
        var o = Setting("overlay") as JsonObject ?? new JsonObject();
        var show = step.Show != "" ? step.Show : (string?)o["banner"] == "complete" && step.Like is not ("complete" or "collected") ? "ticket" : "";
        if (show == "" || (string?)o["banner"] == "brb") return;
        o["banner"] = show == "bar" ? "" : show;
        o["seq"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        SaveSetting("overlay", o);
    }
}

[ApiController]
public sealed class StepsController(Store store, Live live) : ControllerBase
{
    static IActionResult J(JsonNode n) => new ContentResult { Content = n.ToJsonString(), ContentType = "application/json" };

    [HttpGet("api/steps")] public IActionResult Get() => J(store.StepsToEdit());

    [HttpPut("api/steps")]
    public IActionResult Put([FromBody] JsonArray list)
    {
        if (store.SaveSteps(list) is { } bad) return new ContentResult { StatusCode = 400, ContentType = "application/json", Content = new JsonObject { ["ok"] = false, ["error"] = bad }.ToJsonString() };
        live.Send("state", ApiController.State(store));
        return J(store.StepsToEdit());
    }
}
