using System.Diagnostics;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace RepairBench;

public sealed class ObsLink(Store store, Obs obs, Live live, Actions actions, Marks marks, ILogger<ObsLink> log) : BackgroundService
{
    CancellationTokenSource _change = new();
    string? _before, _set, _sent;
    bool _pending;

    public string Status { get; private set; } = "closed";
    public string Scene { get; private set; } = "";
    public string Version { get; private set; } = "";
    public bool HasOverlay { get; private set; }
    public bool Streaming { get; private set; }
    public bool Recording { get; private set; }
    string[] _scenes = [];

    static string Folder => Environment.GetEnvironmentVariable("BENCH_OBS_CONFIG") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "obs-studio");
    static string File_ => Path.Combine(Folder, "plugin_config", "obs-websocket", "config.json");

    public JsonObject State() => new()
    {
        ["status"] = Status, ["scene"] = Scene, ["version"] = Version, ["overlay"] = HasOverlay, ["streaming"] = Status == "on" && Streaming, ["recording"] = Status == "on" && Recording, ["scenes"] = new JsonArray([.. (Status == "on" ? _scenes : []).Select(x => JsonValue.Create(x))]), ["pending"] = _pending, ["installed"] = Directory.Exists(Folder),
        ["auto"] = Auto, ["dock"] = Dock,
    };

    static int Port => int.TryParse(Environment.GetEnvironmentVariable("BENCH_PORT"), out var n) ? n : 47800;
    JsonObject DockSetting => store.Setting("obsdock") as JsonObject ?? new JsonObject();
    bool DockWanted => (bool?)DockSetting["on"] != false && (bool?)DockSetting["done"] != true;
    public string Dock { get; private set; } = "";

    public void SetDock(bool on, bool again)
    {
        store.SaveSetting("obsdock", new JsonObject { ["on"] = on, ["done"] = !again && on && (bool?)DockSetting["done"] == true });
        Dock = "";
        Reload();
    }

    void AddDock()
    {
        if (!DockWanted) { Dock = (bool?)DockSetting["on"] == false ? "off" : "in"; return; }
        try
        {
            var r = ObsDock.Add(Folder, Port);
            if (r == ObsDock.Result.Shown) { store.SaveSetting("obsdock", new JsonObject { ["on"] = true, ["done"] = true }); Dock = "in"; live.Send("say", new JsonObject { ["text"] = "The Repair Bench dock will be in OBS the next time you open it.", ["bad"] = false }); }
            else Dock = r == ObsDock.Result.NotYet ? "half" : "";
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { log.LogWarning("The dock could not be added to OBS: {Text}", e.Message); }
    }

    bool Auto => (bool?)(store.Setting("obs") as JsonObject)?["auto"] != false;

    void Tell(string status)
    {
        Status = status;
        var s = State();
        var text = s.ToJsonString();
        if (text == _sent) return;
        _sent = text;
        live.Send("obs", s);
    }

    public void Reload() { var old = Interlocked.Exchange(ref _change, new CancellationTokenSource()); old.Cancel(); }

    static bool Running()
    {
        foreach (var name in new[] { "obs64", "obs", "obs32" })
        {
            var p = Process.GetProcessesByName(name);
            foreach (var x in p) x.Dispose();
            if (p.Length > 0) return true;
        }
        return false;
    }

    bool ReallyClosed()
    {
        var at = ObsDock.File_(Folder) is { } p ? System.IO.File.GetLastWriteTimeUtc(p) : DateTime.MinValue;
        return DateTime.UtcNow - at > TimeSpan.FromSeconds(3);
    }

    static JsonObject? Read()
    {
        try { return System.IO.File.Exists(File_) ? JsonNode.Parse(System.IO.File.ReadAllText(File_)) as JsonObject : null; }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }

    static void Enable()
    {
        var c = Read() ?? new JsonObject { ["alerts_enabled"] = false, ["server_port"] = 4455 };
        c["first_load"] = false;
        c["server_enabled"] = true;
        c["auth_required"] = true;
        if (string.IsNullOrEmpty((string?)c["server_password"])) c["server_password"] = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
        Directory.CreateDirectory(Path.GetDirectoryName(File_)!);
        if (System.IO.File.Exists(File_)) System.IO.File.Copy(File_, File_ + ".before-repair-bench", true);
        System.IO.File.WriteAllText(File_, c.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
    }

    public Task<string?> TurnOn()
    {
        if (!Directory.Exists(Folder)) return Task.FromResult<string?>("OBS has not been opened on this PC yet. Open it once, close it, then try again.");
        if (Running()) _pending = true;
        else
        {
            try { Enable(); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Task.FromResult<string?>("The OBS settings could not be changed. " + e.Message); }
        }
        Tell(Status);
        Reload();
        return Task.FromResult<string?>(null);
    }

    void Follow(string scene)
    {
        Scene = scene;
        Tell("on");
        var cfg = store.Setting("scenes") as JsonObject;
        if ((bool?)cfg?["on"] != true) { _set = _before = null; return; }
        var now = actions.Banner;
        var choice = (cfg["map"] as JsonObject)?[scene]?.ToString();
        if (choice?.StartsWith("bench:") == true)
        {
            if (_set != null && now == _set && _before != null && _before != now) actions.Show(_before);
            _set = _before = null;
            actions.Bench(choice[6..]);
        }
        else if (choice is { } want && want != "keep" && Actions.Banners.Contains(want))
        {
            if (_set == null) _before = now;
            _set = want;
            if (now != want) actions.Show(want);
        }
        else if (_set != null)
        {
            if (now == _set && _before != null && _before != now) actions.Show(_before);
            _set = _before = null;
        }
    }

    void Began(string? state, bool already) { if (state == "OBS_WEBSOCKET_OUTPUT_STARTED") { if (!already) Marks.Begin(store); actions.Push(); } }

    bool Learn()
    {
        if (!Auto || Read() is not { } c || (bool?)c["server_enabled"] != true) return false;
        obs.Save(new JsonObject { ["port"] = (int?)c["server_port"] ?? 4455, ["password"] = (bool?)c["auth_required"] == false ? "" : (string?)c["server_password"] ?? "" });
        return true;
    }

    static string[] Names(JsonNode? scenes) => [.. (scenes as JsonArray ?? []).OfType<JsonObject>().Reverse().Select(x => (string?)x["sceneName"] ?? "").Where(x => x != "")];

    async Task Run(CancellationToken ct)
    {
        await using var s = new Obs.Session();
        using (var quick = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            quick.CancelAfter(8000);
            await obs.Watch(s, quick.Token);
            Version = (string?)(await s.Call("GetVersion", null, quick.Token))["obsVersion"] ?? "";
            HasOverlay = ((JsonArray)(await s.Call("GetInputList", null, quick.Token))["inputs"]!).OfType<JsonObject>().Any(i => (string?)i["inputName"] == Obs.OverlayName);
            Streaming = (bool?)(await s.Call("GetStreamStatus", null, quick.Token))["outputActive"] == true;
            Recording = (bool?)(await s.Call("GetRecordStatus", null, quick.Token))["outputActive"] == true;
            _scenes = Names((await s.Call("GetSceneList", null, quick.Token))["scenes"]);
            Follow((string)(await s.Call("GetCurrentProgramScene", null, quick.Token))["currentProgramSceneName"]!);
        }
        while (true)
        {
            var m = await s.Next(ct);
            if ((int?)m["op"] != 5) continue;
            var data = m["d"]?["eventData"];
            switch ((string?)m["d"]?["eventType"])
            {
                case "CurrentProgramSceneChanged": Follow((string?)data?["sceneName"] ?? ""); break;
                case "StreamStateChanged": Began((string?)data?["outputState"], Streaming || Recording); Streaming = (bool?)data?["outputActive"] == true; Tell("on"); break;
                case "RecordStateChanged": Began((string?)data?["outputState"], Streaming || Recording); Recording = (bool?)data?["outputActive"] == true; Tell("on"); break;
                case "SceneListChanged": _scenes = Names(data?["scenes"]); Tell("on"); break;
            }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        marks.Follow(this);
        await Task.Yield();
        while (!stop.IsCancellationRequested)
        {
            using var both = CancellationTokenSource.CreateLinkedTokenSource(stop, _change.Token);
            var ct = both.Token;
            try
            {
                var running = Running();
                if (!running && _pending) { Enable(); _pending = false; live.Send("say", new JsonObject { ["text"] = "OBS is ready. Open it again and Repair Bench will connect.", ["bad"] = false }); }
                if (!running && ReallyClosed()) AddDock();
                else if (running && DockWanted) Dock = "wait";
                if (!running && !Obs.TestAnyway) Tell("closed");
                else
                {
                    try { await Run(ct); }
                    catch (ObsError e)
                    {
                        if (Status == "on") Tell("lost");
                        else if (Learn()) await Run(ct);
                        else Tell(e.Message.StartsWith("OBS refused") ? "password" : "off");
                    }
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { continue; }
            catch (ObsError e) { Tell(e.Message.StartsWith("OBS refused") ? "password" : "off"); }
            catch (Exception e) when (e is WebSocketException or OperationCanceledException) { Tell("lost"); }
            catch (Exception e) { Tell("lost"); log.LogError(e, "OBS link failed"); }
            try { await Task.Delay(Status == "lost" ? 1500 : 4000, ct); } catch (OperationCanceledException) { }
        }
    }
}
