using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text.Json.Nodes;

namespace RepairBench;

public sealed class Actions(Store store, Live live, Obs obs, Marks marks)
{
    public static readonly string[] Banners = ["", "headline", "ticket", "diagnosis", "update", "complete", "brb"];
    readonly Lock _lock = new();

    public string Banner => (string?)store.Setting("overlay")?["banner"] ?? "";

    void Overlay(Action<JsonObject> change)
    {
        lock (_lock)
        {
            var o = store.Setting("overlay") as JsonObject ?? new JsonObject();
            change(o);
            store.SaveSetting("overlay", o);
        }
        Push();
    }

    public void Push() => live.Send("state", ApiController.State(store));

    public void Show(string banner) => Overlay(o => { o["banner"] = banner; o["seq"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); });

    public bool Bench(string id)
    {
        JsonObject? hit = null;
        Overlay(o => hit = Benches.Apply(o, Benches.List(store), id));
        if (hit == null) return false;
        live.Send("bench", new JsonObject { ["id"] = id, ["tools"] = hit["tools"]?.DeepClone() });
        return true;
    }

    static bool Flip(JsonObject overlay, string type, Func<JsonObject> made)
    {
        if (overlay["widgets"] is not JsonArray list) overlay["widgets"] = list = [];
        var mine = list.OfType<JsonObject>().Where(w => (string?)w["type"] == type).ToList();
        if (mine.Count == 0) { list.Add(made()); return true; }
        var on = !mine.Any(w => (bool?)w["on"] == true);
        foreach (var w in mine) w["on"] = on;
        return on;
    }

    void Say(string text, bool bad = false) => live.Send("say", new JsonObject { ["text"] = text, ["bad"] = bad });

    public async Task<string?> Do(string what)
    {
        try
        {
            if (what.StartsWith("show") && Banners.Contains(what[4..].TrimStart('-'))) { Show(what[4..].TrimStart('-')); return null; }
            if (what.StartsWith("step-")) return store.ActiveId is long open ? Step(open, what[5..]) : Fail("Open a repair first.");
            if (what.StartsWith("bench-")) return Bench(what[6..]) ? null : Fail("That bench layout no longer exists.");
            switch (what)
            {
                case "live":
                    var found = false;
                    Overlay(o => found = Benches.ToggleBoxes(o));
                    return found ? null : Fail("There are no tool boxes on the overlay yet. Add one under Stream.");
                case "clip": Say(await marks.Clip()); return null;
                case "chapter": Say(await marks.Add(null)); return null;
                case "summary":
                    var shown = false;
                    Overlay(o => shown = Marks.Toggle(o));
                    Say(shown ? "Stream summary shown" : "Stream summary hidden");
                    return null;
                case "timer" or "timerreset":
                    if (store.ActiveId is not long id) return Fail("Open a repair first.");
                    store.Timer(id, what == "timer" ? "toggle" : "reset", 0);
                    Push();
                    return null;
                case "queue":
                    var up = false;
                    Overlay(o => up = Flip(o, "queue", () => new JsonObject { ["id"] = "queue", ["type"] = "queue", ["on"] = true, ["title"] = "TODAY'S REPAIRS", ["size"] = 100, ["fault"] = true, ["done"] = true, ["lines"] = 6, ["wide"] = new JsonArray(1340, 60, 520, 480), ["tall"] = new JsonArray(40, 300, 1000, 460), ["own"] = new JsonObject { ["on"] = false, ["v"] = 2 } }));
                    Say(up ? "Today's queue shown" : "Today's queue hidden");
                    return null;
                case "queuenext":
                    if (store.QueueNext() is not long next) return Fail("There is nothing left in today's queue.");
                    store.SaveSetting("active", next);
                    marks.Opened(next);
                    Push();
                    return null;
                case "stepnext" or "stepback":
                    if (store.ActiveId is not long now) return Fail("Open a repair first.");
                    return store.StepBeside(now, what == "stepnext" ? 1 : -1) is { } beside ? Step(now, beside) : null;
                case "shot" or "shotclean":
                    if (store.ActiveId is not long r) return Fail("Open a repair first, so the picture has somewhere to go.");
                    var (png, _) = await obs.Shot(what == "shot");
                    using (var ms = new MemoryStream(png)) await store.SaveFile(r, "screenshot", $"{DateTime.Now:yyyy-MM-dd HHmmss} {(what == "shot" ? "with overlays" : "clean")}.png", ms, null, false);
                    live.Send("entries", r);
                    Say("Screenshot saved");
                    return null;
                default: return "That action does not exist.";
            }
        }
        catch (Exception e) when (e is ObsError or IOException) { return Fail(e.Message); }

        string Fail(string text) { Say(text, true); return text; }

        string? Step(long id, string step)
        {
            var before = store.Like(store.RepairRow(id)!.Status);
            if (store.PickStep(id, step) is { } bad) return Fail(bad);
            if (store.RepairRow(id) is { } moved && store.Like(moved.Status) != before) marks.Status(moved);
            Push();
            return null;
        }
    }
}

public sealed class Hotkeys(Store store, Actions actions, ILogger<Hotkeys> log) : BackgroundService
{
    readonly Lock _lock = new();
    readonly ConcurrentDictionary<string, string> _state = new();
    uint _thread;

    [StructLayout(LayoutKind.Sequential)]
    struct Msg { public IntPtr Hwnd; public uint Message; public IntPtr W; public IntPtr L; public uint Time; public int X; public int Y; public uint Private; }
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    [DllImport("user32.dll", EntryPoint = "GetMessageW")] static extern int GetMessage(out Msg m, IntPtr hwnd, uint a, uint b);
    [DllImport("user32.dll", EntryPoint = "PostThreadMessageW")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll", EntryPoint = "PeekMessageW")] static extern bool PeekMessage(out Msg m, IntPtr hwnd, uint a, uint b, uint remove);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

    static readonly Dictionary<string, uint> Named = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Space"] = 0x20, ["PageUp"] = 0x21, ["PageDown"] = 0x22, ["End"] = 0x23, ["Home"] = 0x24, ["Left"] = 0x25, ["Up"] = 0x26, ["Right"] = 0x27, ["Down"] = 0x28, ["Insert"] = 0x2D, ["Delete"] = 0x2E, ["Pause"] = 0x13, ["ScrollLock"] = 0x91,
    };

    public static (uint Mods, uint Key)? Parse(string? text)
    {
        uint mods = 0, key = 0;
        foreach (var raw in (text ?? "").Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            switch (raw.ToLowerInvariant())
            {
                case "alt": mods |= 1; continue;
                case "ctrl": mods |= 2; continue;
                case "shift": mods |= 4; continue;
                case "win": mods |= 8; continue;
            }
            if (key != 0) return null;
            if (raw.Length == 1 && char.ToUpperInvariant(raw[0]) is (>= 'A' and <= 'Z' or >= '0' and <= '9') and var c) key = c;
            else if (raw[0] is 'F' or 'f' && int.TryParse(raw[1..], out var f) && f is >= 1 and <= 24) key = (uint)(0x6F + f);
            else if (raw.StartsWith("Num", StringComparison.OrdinalIgnoreCase) && raw.Length == 4 && char.IsAsciiDigit(raw[3])) key = (uint)(0x60 + raw[3] - '0');
            else if (Named.TryGetValue(raw, out var n)) key = n;
            else return null;
        }
        if (key == 0) return null;
        var plain = key is >= 0x70 and <= 0x87 or >= 0x60 and <= 0x69 or 0x13 or 0x91;
        return (mods & ~4u) == 0 && !plain ? null : (mods, key);
    }

    public JsonObject State() => new() { ["windows"] = OperatingSystem.IsWindows(), ["keys"] = new JsonObject(_state.Select(x => KeyValuePair.Create<string, JsonNode?>(x.Key, x.Value))) };

    public void Reload() { if (OperatingSystem.IsWindows() && _thread != 0) PostThreadMessage(_thread, 0x8001, 0, 0); }

    protected override Task ExecuteAsync(CancellationToken stop)
    {
        if (!OperatingSystem.IsWindows()) return Task.CompletedTask;
        var t = new Thread(Loop) { IsBackground = true, Name = "hotkeys" };
        t.Start();
        return Task.CompletedTask;
    }

    [SupportedOSPlatform("windows")]
    void Loop()
    {
        PeekMessage(out _, 0, 0, 0, 0);
        _thread = GetCurrentThreadId();
        var ids = new List<string>();
        void Load()
        {
            for (var i = 0; i < ids.Count; i++) UnregisterHotKey(0, i + 1);
            ids.Clear();
            _state.Clear();
            if (store.Setting("keys") is not JsonObject cfg || (bool?)cfg["on"] != true || cfg["map"] is not JsonObject map) return;
            foreach (var (what, node) in map)
            {
                var text = node?.ToString();
                if (string.IsNullOrWhiteSpace(text)) continue;
                if (Parse(text) is not { } k) { _state[what] = "bad"; continue; }
                ids.Add(what);
                _state[what] = RegisterHotKey(0, ids.Count, k.Mods | 0x4000, k.Key) ? "ok" : "taken";
            }
        }
        try { Load(); } catch (Exception e) { log.LogError(e, "Hotkeys could not be set"); }
        while (GetMessage(out var m, 0, 0, 0) > 0)
        {
            try
            {
                if (m.Message == 0x8001) Load();
                else if (m.Message == 0x0312 && (int)m.W is > 0 and var n && n <= ids.Count) { var what = ids[n - 1]; _ = Task.Run(() => actions.Do(what)); }
            }
            catch (Exception e) { log.LogError(e, "Hotkey failed"); }
        }
    }
}
