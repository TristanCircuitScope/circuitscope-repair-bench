using System.Text.Json.Nodes;

namespace RepairBench;

public sealed class Marks(Store store, Live live, Obs obs)
{
    static readonly Lock Gate = new();

    static JsonObject Read(Store store) => store.Setting("marks") as JsonObject ?? new JsonObject { ["start"] = null, ["list"] = new JsonArray(), ["repairs"] = new JsonArray() };

    static void Change(Store store, Action<JsonObject> go) { lock (Gate) { var m = Read(store); go(m); store.SaveSetting("marks", m); } }

    public static void Begin(Store store)
    {
        Change(store, m =>
        {
            m["start"] = DateTime.UtcNow.ToString("o");
            m["list"] = new JsonArray();
            m["repairs"] = store.ActiveId is long id ? new JsonArray(id) : [];
        });
    }

    public JsonObject State() => Read(store);
    public void Clear() { Change(store, m => { m["list"] = new JsonArray(); }); live.Send("marks", null); }
    public void Edit(string id, string? text) { Change(store, m => { var l = (JsonArray)m["list"]!; if (l.OfType<JsonObject>().FirstOrDefault(x => (string?)x["id"] == id) is { } x) { if (text == null) l.Remove(x); else x["t"] = Store.Cut(text, 120); } }); live.Send("marks", null); }

    async Task<(double? Stream, double? Record)> Clock()
    {
        return await obs.With(async (s, ct) =>
        {
            static double? T(JsonObject o) => (bool?)o["outputActive"] == true && o["outputDuration"] is JsonValue v && double.TryParse(v.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var ms) ? Math.Floor(ms / 1000) : null;
            return (T(await s.Call("GetStreamStatus", null, ct)), T(await s.Call("GetRecordStatus", null, ct)));
        });
    }

    string Name()
    {
        if (store.ActiveId is not long id || store.Repair(id) is not { } r) return "";
        return string.Join(' ', new[] { (string?)r["device"], (string?)r["model"] }.Where(x => !string.IsNullOrWhiteSpace(x)));
    }

    void Save(string text, double? stream, double? record, string? clip)
    {
        Change(store, m => { var l = (JsonArray)m["list"]!; if (l.Count >= 500) l.RemoveAt(0); l.Add(new JsonObject { ["id"] = Guid.NewGuid().ToString("N")[..10], ["at"] = DateTime.UtcNow.ToString("o"), ["s"] = stream, ["r"] = record, ["t"] = Store.Cut(text, 120), ["clip"] = clip }); });
        live.Send("marks", null);
    }

    public async Task<string> Add(string? text)
    {
        var (s, r) = await Clock();
        if (s == null && r == null) return "You are not live or recording, so there is no time to mark.";
        Save(string.IsNullOrWhiteSpace(text) ? Name() is { Length: > 0 } n ? n : "Chapter" : text, s, r, null);
        return "Chapter marked";
    }

    public async Task<string> Clip()
    {
        return await obs.With(async (s, ct) =>
        {
            var on = false;
            try { on = (bool?)(await s.Call("GetReplayBufferStatus", null, ct))["outputActive"] == true; }
            catch (ObsError) { throw new ObsError("Clips use the OBS replay buffer. Turn it on in OBS under Settings, Output, Replay Buffer, then try again."); }
            if (!on)
            {
                await s.Call("StartReplayBuffer", null, ct);
                return "The OBS replay buffer was off, so it has been started. The next clip will save.";
            }
            string? before = null;
            try { before = (string?)(await s.Call("GetLastReplayBufferReplay", null, ct))["savedReplayPath"]; } catch (ObsError) { }
            await s.Call("SaveReplayBuffer", null, ct);
            string? path = null;
            for (var i = 0; i < 16; i++)
            {
                await Task.Delay(250, ct);
                try { path = (string?)(await s.Call("GetLastReplayBufferReplay", null, ct))["savedReplayPath"]; } catch (ObsError) { }
                if (!string.IsNullOrEmpty(path) && path != before) break;
            }
            static double? T(JsonObject o) => (bool?)o["outputActive"] == true && o["outputDuration"] is JsonValue v && double.TryParse(v.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var ms) ? Math.Floor(ms / 1000) : null;
            Save("Clip" + (Name() is { Length: > 0 } n ? ": " + n : ""), T(await s.Call("GetStreamStatus", null, ct)), T(await s.Call("GetRecordStatus", null, ct)), string.IsNullOrEmpty(path) ? null : Path.GetFileName(path));
            return string.IsNullOrEmpty(path) ? "Clip saved" : "Clip saved: " + Path.GetFileName(path);
        });
    }

    async Task Quiet(string text)
    {
        try { var (s, r) = await Clock(); if (s != null || r != null) Save(text, s, r, null); }
        catch (Exception e) when (e is ObsError or System.Net.WebSockets.WebSocketException) { }
    }

    public void Opened(long id)
    {
        Change(store, m => { var l = m["repairs"] as JsonArray ?? []; if (m["repairs"] == null) m["repairs"] = l; if (!l.Any(x => (long?)x == id)) l.Add(id); });
        if (link?.Streaming == true || link?.Recording == true) _ = Quiet(Name());
    }

    public void Status(Store.RepairInfo r)
    {
        var like = store.Like(r.Status);
        if (like is not ("complete" or "unrepairable") || link?.Streaming != true && link?.Recording != true) return;
        var d = (JsonObject)JsonNode.Parse(r.Data)!;
        _ = Quiet($"{(string?)d["device"]}: {(like == "complete" ? "fixed" : "not repairable")}");
    }

    ObsLink? link;
    public void Follow(ObsLink l) => link = l;

    static JsonObject? Box(JsonObject? overlay) => (overlay?["widgets"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(w => (string?)w["type"] == "summary");
    public static bool Wanted(Store store) => (bool?)Box(store.Setting("overlay") as JsonObject)?["on"] == true;

    public static bool Toggle(JsonObject overlay)
    {
        if (Box(overlay) is { } b) { var on = (bool?)b["on"] != true; b["on"] = on; return on; }
        var list = overlay["widgets"] as JsonArray;
        if (list == null) overlay["widgets"] = list = [];
        list.Add(new JsonObject { ["id"] = "summary", ["type"] = "summary", ["on"] = true, ["title"] = "TODAY ON THE BENCH", ["size"] = 100, ["wide"] = new JsonArray(460, 230, 1000, 560), ["tall"] = new JsonArray(60, 480, 960, 620), ["own"] = new JsonObject { ["on"] = false } });
        return true;
    }

    public static JsonObject Summary(Store store)
    {
        var m = Read(store);
        var start = DateTime.TryParse((string?)m["start"], null, System.Globalization.DateTimeStyles.RoundtripKind, out var t) ? t.ToUniversalTime() : (DateTime?)null;
        if (start == null || DateTime.UtcNow - start > TimeSpan.FromHours(20)) start = DateTime.UtcNow.Date;
        var rows = new JsonArray();
        long secs = 0;
        foreach (var id in (m["repairs"] as JsonArray ?? []).Select(x => (long?)x ?? 0).Distinct().TakeLast(12))
        {
            if (store.RepairRow(id) is not { Deleted: false } r) continue;
            var d = (JsonObject)JsonNode.Parse(r.Data)!;
            rows.Add(new JsonObject { ["n"] = r.Number, ["d"] = string.Join(' ', new[] { (string?)d["device"], (string?)d["model"] }.Where(x => !string.IsNullOrWhiteSpace(x))), ["s"] = store.Like(r.Status), ["t"] = store.StepOf(r.Status).Name, ["f"] = (string?)d["issue"] });
            if (d["timer"] is JsonObject tm)
            {
                secs += (long?)tm["secs"] ?? 0;
                if ((string?)tm["since"] is { } since) secs += Math.Max(0, (long)(DateTime.UtcNow - DateTime.Parse(since, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime()).TotalSeconds);
            }
        }
        return new JsonObject { ["rows"] = rows, ["secs"] = secs, ["fixed"] = rows.Count(x => (string?)x!["s"] is "complete" or "collected"), ["start"] = start.Value.ToString("o") };
    }
}
