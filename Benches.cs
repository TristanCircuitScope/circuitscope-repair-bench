using System.Text.Json.Nodes;

namespace RepairBench;

public static class Benches
{
    public static readonly string[] ToolBoxes = ["meter", "power", "scope", "uart", "micro", "thermal"];

    static JsonObject Box(string type, string title, int[] wide, int[] tall) => new()
    {
        ["id"] = "tool-" + type, ["type"] = type, ["on"] = true, ["title"] = title, ["size"] = 100, ["idle"] = true, ["hide"] = type == "uart" ? "serial" : "", ["lines"] = 12, ["stats"] = true, ["fit"] = "cover",
        ["wide"] = new JsonArray([.. wide.Select(n => JsonValue.Create(n))]), ["tall"] = new JsonArray([.. tall.Select(n => JsonValue.Create(n))]), ["own"] = new JsonObject { ["on"] = false },
    };

    public static JsonObject Meter() => Box("meter", "MULTIMETER", [1400, 60, 460, 190], [560, 330, 480, 190]);
    static JsonObject Power() => Box("power", "CURRENT DRAW", [1400, 270, 460, 190], [560, 540, 480, 190]);
    static JsonObject Scope(bool big) => Box("scope", "OSCILLOSCOPE", big ? [1000, 60, 860, 520] : [1160, 480, 700, 430], [40, 760, 1000, 480]);

    static JsonObject Bench(string id, string name, string[] tools, params JsonObject[] boxes) => new() { ["id"] = id, ["name"] = name, ["builtin"] = true, ["tools"] = new JsonArray([.. tools.Select(t => JsonValue.Create("/tools/" + t))]), ["widgets"] = new JsonArray([.. boxes]) };

    static JsonArray Defaults()
    {
        var beside = Box("meter", "MULTIMETER", [1400, 600, 460, 190], [560, 330, 480, 190]);
        return
        [
            Bench("power-fault", "Power fault", ["meter", "power"], Meter(), Power()),
            Bench("signals", "Signals", ["scope", "meter"], Scope(true), beside),
            Bench("soldering", "Soldering", ["microscope"], Box("micro", "", [800, 60, 1060, 850], [40, 330, 1000, 900])),
            Bench("console-log", "Console log", ["uart"], Box("uart", "CONSOLE LOG", [1100, 60, 760, 600], [40, 760, 1000, 600])),
        ];
    }

    public static JsonArray List(Store store) => store.Setting("benches") as JsonArray is { } l ? (JsonArray)l.DeepClone() : Defaults();

    static JsonArray? Rect(JsonNode? n) => n is JsonArray { Count: 4 } a ? (JsonArray)a.DeepClone() : null;

    public static JsonObject? Apply(JsonObject overlay, JsonArray list, string id)
    {
        if (list.OfType<JsonObject>().FirstOrDefault(x => (string?)x["id"] == id) is not { } bench) return null;
        var now = overlay["widgets"] as JsonArray is { } w ? (JsonArray)w.DeepClone() : [];
        var used = new HashSet<JsonObject>();
        foreach (var n in now.OfType<JsonObject>()) if (ToolBoxes.Contains((string?)n["type"])) n["on"] = false;
        foreach (var want in (bench["widgets"] as JsonArray ?? []).OfType<JsonObject>())
        {
            var type = (string?)want["type"];
            var tool = ToolBoxes.Contains(type);
            var hit = now.OfType<JsonObject>().FirstOrDefault(n => (string?)n["id"] == (string?)want["id"]) ?? (tool ? now.OfType<JsonObject>().FirstOrDefault(n => (string?)n["type"] == type && !used.Contains(n)) : null);
            if (hit == null)
            {
                if (tool) { var copy = (JsonObject)want.DeepClone(); now.Add(copy); used.Add(copy); }
                continue;
            }
            used.Add(hit);
            hit["on"] = (bool?)want["on"] ?? true;
            foreach (var k in new[] { "wide", "tall" }) if (Rect(want[k]) is { } r) hit[k] = r;
            if (want["size"] is JsonValue size) hit["size"] = size.DeepClone();
        }
        overlay["widgets"] = now;
        if (bench["place"] is JsonObject place) overlay["place"] = place.DeepClone();
        if (bench["banner"] is JsonValue v && v.TryGetValue<string>(out var banner) && Actions.Banners.Contains(banner))
        {
            overlay["banner"] = banner;
            overlay["seq"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        overlay["bench"] = id;
        return bench;
    }

    public static bool ToggleBoxes(JsonObject overlay)
    {
        var boxes = (overlay["widgets"] as JsonArray ?? []).OfType<JsonObject>().Where(w => ToolBoxes.Contains((string?)w["type"])).ToList();
        if (boxes.Count == 0) return false;
        var on = !boxes.Any(b => (bool?)b["on"] == true);
        foreach (var b in boxes) b["on"] = on;
        return true;
    }

    public static void Upgrade(Store store)
    {
        if (store.Setting("overlay") is not JsonObject o || !o.ContainsKey("live") && !o.ContainsKey("livepos") && !o.ContainsKey("livesize")) return;
        if ((bool?)o["live"] == true)
        {
            var list = o["widgets"] as JsonArray is { } l ? (JsonArray)l.DeepClone() : [];
            var box = Meter();
            foreach (var (shape, width, height) in new[] { ("wide", 1920, 1080), ("tall", 1080, 1920) })
            {
                var tall = shape == "tall";
                var p = o["place"]?[shape]?["live"];
                double Num(string k, double d) => p?[k] is JsonValue v && v.TryGetValue<double>(out var n) ? n : d;
                var pos = (string?)o["livepos"] ?? "top-left";
                var size = o["livesize"] is JsonValue s && s.TryGetValue<double>(out var z) ? z : 100;
                var w = Num("w", 470 * (tall ? 1.15 : 1) * size / 100);
                var h = w * 176 / 470;
                var m = tall ? 40 : 60;
                var x = Num("x", pos.EndsWith("left") ? m : width - m - w);
                var y = Num("y", pos.StartsWith("top") ? tall ? 330 : 40 : height - (tall ? 700 : 330) - h);
                box[shape] = new JsonArray(Math.Round(x), Math.Round(y), Math.Round(w), Math.Round(h));
            }
            list.Add(box);
            o["widgets"] = list;
        }
        o.Remove("live"); o.Remove("livepos"); o.Remove("livesize");
        store.SaveSetting("overlay", o);
    }
}
