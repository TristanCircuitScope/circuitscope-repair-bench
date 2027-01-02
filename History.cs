using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace RepairBench;

public sealed partial class Store
{
    static string Key(string? s) => Regex.Replace((s ?? "").ToLowerInvariant(), @"[^\p{L}\p{N}]", "");

    static IEnumerable<(string Where, string Reading)> Points(JsonObject e)
    {
        var tool = (string?)e["tool"];
        if (tool is not ("reading" or "meter")) yield break;
        var d = e["data"] as JsonObject;
        if (tool == "reading" && d?["where"] != null) { yield return ((string?)d["where"] ?? "", (string?)d["reading"] ?? ""); yield break; }
        if (d?["readings"] is JsonArray list)
        {
            foreach (var x in list.OfType<JsonObject>().Where(x => x["how"]?.ToString() != "rec").Take(300)) yield return (x["what"]?.ToString() ?? "", x["reading"]?.ToString() ?? "");
            yield break;
        }
        var t = (string?)e["title"] ?? "";
        var i = t.LastIndexOf(": ", StringComparison.Ordinal);
        if (i > 0) yield return (t[..i], t[(i + 2)..]);
    }

    public JsonArray Past(string? device, string? model, long except)
    {
        string m = Key(model), dv = Key(device);
        var list = new JsonArray();
        if (m == "" && dv == "") return list;
        foreach (var r in Query("SELECT * FROM repairs WHERE deleted=0 AND id<>$i ORDER BY id DESC", MapRepair, ("$i", except)))
        {
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            string rm = Key((string?)d["model"]), rd = Key((string?)d["device"]);
            if (m != "" && rm != "" ? m != rm : dv == "" || dv != rd) continue;
            foreach (var e in Entries(r.Id).OfType<JsonObject>())
                foreach (var (w, v) in Points(e))
                {
                    if (w.Trim() == "" || v.Trim() == "") continue;
                    list.Add(new JsonObject { ["w"] = w.Trim(), ["r"] = v.Trim(), ["id"] = r.Id, ["n"] = r.Number, ["at"] = (string?)e["at"], ["fixed"] = Like(r.Status) is "complete" or "collected" });
                    if (list.Count >= 1500) return list;
                }
        }
        return list;
    }

    public JsonArray Seen(string? serial, long except)
    {
        var s = Key(serial);
        if (s.Length < 4) return [];
        return new([.. Query("SELECT * FROM repairs WHERE deleted=0 AND id<>$i ORDER BY id DESC", MapRepair, ("$i", except)).Select(r => (r, d: (JsonObject)JsonNode.Parse(r.Data)!)).Where(x => Key((string?)x.d["serial"]) == s).Take(10)
            .Select(x => (JsonNode)new JsonObject { ["id"] = x.r.Id, ["number"] = x.r.Number, ["status"] = x.r.Status, ["issue"] = (string?)x.d["issue"], ["work"] = (string?)x.d["work"], ["warranty"] = (string?)x.d["warranty"], ["created"] = x.r.Created, ["finished"] = (string?)x.d["finished"] })]);
    }

    static JsonArray CleanChecks(JsonNode? n)
    {
        var a = new JsonArray();
        foreach (var x in (n as JsonArray ?? []).OfType<JsonObject>().Take(80))
        {
            var t = Cut(x["t"]?.ToString(), 200);
            if (t != "") a.Add(new JsonObject { ["t"] = t, ["v"] = x["v"]?.ToString() is "yes" or "no" or "na" ? x["v"]!.ToString() : "" });
        }
        return a;
    }

    static void CleanMore(JsonObject body, JsonObject o)
    {
        if (body["checks"] is JsonObject c) o["checks"] = new JsonObject
        {
            ["intake"] = CleanChecks(c["intake"]), ["after"] = CleanChecks(c["after"]), ["list"] = Cut(c["list"]?.ToString(), 60), ["condition"] = Cut(c["condition"]?.ToString(), 2000),
            
        };
        if (Day(body["due"]) is { Length: > 0 } due) o["due"] = due;
        if (CleanPayments(body["payments"]) is { Count: > 0 } paid) o["payments"] = paid;
        if (body["stepAt"] is JsonValue moved) o["stepAt"] = Cut(moved.ToString(), 40);
        CleanSite(body, o);
    }

    static void CleanSite(JsonObject body, JsonObject o)
    {
        if (body["board"] is JsonObject b && Whole(b["id"]) is > 0 and var id) o["board"] = new JsonObject { ["id"] = id, ["name"] = Cut(b["name"]?.ToString(), 200), ["slug"] = Cut(b["slug"]?.ToString(), 200) };
        if (body["shared"] is JsonObject s && Whole(s["log"]) is > 0 and var log) o["shared"] = new JsonObject { ["log"] = log, ["url"] = Cut(s["url"]?.ToString(), 200), ["status"] = Cut(s["status"]?.ToString(), 20), ["at"] = Cut(s["at"]?.ToString(), 40) };
    }
}
