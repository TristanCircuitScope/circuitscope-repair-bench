using System.Net.WebSockets;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace RepairBench;

public sealed class Obs(Store store)
{
    static readonly byte[] Salt = "repair-bench-obs"u8.ToArray();
    internal static readonly bool TestAnyway = Environment.GetEnvironmentVariable("BENCH_OBS_TEST") == "1";

    internal static string Protect(string s) => OperatingSystem.IsWindows() ? "w:" + Win(Encoding.UTF8.GetBytes(s), true) : "p:" + Convert.ToBase64String(Encoding.UTF8.GetBytes(s));

    internal static string Unprotect(string s)
    {
        try
        {
            if (s.StartsWith("w:") && OperatingSystem.IsWindows()) return Encoding.UTF8.GetString(Convert.FromBase64String(Win(Convert.FromBase64String(s[2..]), false)));
            return s.StartsWith("p:") ? Encoding.UTF8.GetString(Convert.FromBase64String(s[2..])) : "";
        }
        catch (CryptographicException) { return ""; }
    }

    [SupportedOSPlatform("windows")]
    static string Win(byte[] b, bool on) => Convert.ToBase64String(on ? ProtectedData.Protect(b, Salt, DataProtectionScope.CurrentUser) : ProtectedData.Unprotect(b, Salt, DataProtectionScope.CurrentUser));

    public JsonObject Config()
    {
        var c = store.Setting("obs") as JsonObject ?? new JsonObject();
        return new JsonObject { ["port"] = (int?)c["port"] ?? 4455, ["clean"] = (string?)c["clean"] ?? "", ["auto"] = (bool?)c["auto"] != false, ["hasPassword"] = !string.IsNullOrEmpty((string?)c["secret"]) };
    }

    public void Save(JsonObject body)
    {
        var c = (store.Setting("obs") as JsonObject ?? new JsonObject()).DeepClone().AsObject();
        if (body["port"] is JsonValue p && int.TryParse(p.ToString(), out var port) && port is > 0 and < 65536) c["port"] = port;
        if (body["auto"] is JsonValue au) c["auto"] = au.ToString() == "true";
        if (body.ContainsKey("clean")) c["clean"] = Store.Cut((string?)body["clean"], 200);
        if (body["password"] is JsonValue s) c["secret"] = s.ToString() == "" ? "" : Protect(s.ToString());
        store.SaveSetting("obs", c);
    }

    public sealed class Session : IAsyncDisposable
    {
        readonly ClientWebSocket _ws = new();
        int _n;

        public Task<JsonObject> Next(CancellationToken ct) => Read(ct);

        public async Task Connect(int port, string password, CancellationToken ct, int events = 0)
        {
            _ws.Options.AddSubProtocol("obswebsocket.json");
            try { await _ws.ConnectAsync(new Uri($"ws://127.0.0.1:{port}"), ct); }
            catch (WebSocketException) { throw new ObsError("OBS did not answer. Open OBS, then Tools > WebSocket Server Settings, and tick Enable WebSocket server."); }
            var hello = await Read(ct);
            var id = new JsonObject { ["rpcVersion"] = 1, ["eventSubscriptions"] = events };
            if (hello["d"]?["authentication"] is JsonObject a)
            {
                static string H(string x) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(x)));
                id["authentication"] = H(H(password + (string)a["salt"]!) + (string)a["challenge"]!);
            }
            await Send(new JsonObject { ["op"] = 1, ["d"] = id }, ct);
            JsonObject r;
            try { r = await Read(ct); }
            catch (ObsError) { throw new ObsError("OBS refused the password. Copy it from Tools > WebSocket Server Settings > Show Connect Info."); }
            if ((int?)r["op"] != 2) throw new ObsError("OBS did not accept the connection.");
        }

        Task Send(JsonObject o, CancellationToken ct) => _ws.SendAsync(Encoding.UTF8.GetBytes(o.ToJsonString()), WebSocketMessageType.Text, true, ct);

        async Task<JsonObject> Read(CancellationToken ct)
        {
            using var ms = new MemoryStream();
            var buf = new byte[1 << 16];
            while (true)
            {
                var r = await _ws.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) throw new ObsError("OBS closed the connection.");
                ms.Write(buf, 0, r.Count);
                if (r.EndOfMessage) return (JsonObject)JsonNode.Parse(ms.ToArray())!;
            }
        }

        public async Task<JsonObject> Call(string type, JsonObject? data, CancellationToken ct)
        {
            var id = (++_n).ToString();
            await Send(new JsonObject { ["op"] = 6, ["d"] = new JsonObject { ["requestType"] = type, ["requestId"] = id, ["requestData"] = data ?? new JsonObject() } }, ct);
            while (true)
            {
                var m = await Read(ct);
                if ((int?)m["op"] != 7 || (string?)m["d"]?["requestId"] != id) continue;
                if ((bool?)m["d"]!["requestStatus"]!["result"] != true) throw new ObsError((string?)m["d"]!["requestStatus"]!["comment"] ?? type + " failed in OBS.");
                return m["d"]!["responseData"] as JsonObject ?? new JsonObject();
            }
        }

        public async ValueTask DisposeAsync()
        {
            try { if (_ws.State == WebSocketState.Open) await _ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, new CancellationTokenSource(1000).Token); }
            catch (Exception e) when (e is WebSocketException or OperationCanceledException) { }
            _ws.Dispose();
        }
    }

    public async Task<T> With<T>(Func<Session, CancellationToken, Task<T>> go)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        await using var s = new Session();
        var c = store.Setting("obs") as JsonObject;
        try
        {
            await s.Connect((int?)c?["port"] ?? 4455, Unprotect((string?)c?["secret"] ?? ""), cts.Token);
            return await go(s, cts.Token);
        }
        catch (OperationCanceledException) { throw new ObsError("OBS took too long to answer."); }
        catch (WebSocketException) { throw new ObsError("The connection to OBS dropped."); }
    }

    public async Task Watch(Session s, CancellationToken ct)
    {
        var c = store.Setting("obs") as JsonObject;
        await s.Connect((int?)c?["port"] ?? 4455, Unprotect((string?)c?["secret"] ?? ""), ct, 4 | 64);
    }

    public Task<JsonObject> Status() => With(async (s, ct) =>
    {
        var v = await s.Call("GetVersion", null, ct);
        var scene = (string)(await s.Call("GetCurrentProgramScene", null, ct))["currentProgramSceneName"]!;
        var video = await s.Call("GetVideoSettings", null, ct);
        var names = new JsonArray();
        foreach (var i in ((JsonArray)(await s.Call("GetInputList", null, ct))["inputs"]!).OfType<JsonObject>())
        {
            var kind = (string?)i["unversionedInputKind"] ?? "";
            if (kind.Contains("wasapi") || kind.Contains("pulse") || kind.Contains("alsa") || kind.Contains("audio")) continue;
            names.Add(new JsonObject { ["name"] = (string?)i["inputName"], ["kind"] = kind });
        }
        return new JsonObject { ["ok"] = true, ["version"] = (string?)v["obsVersion"], ["scene"] = scene, ["width"] = (int?)video["baseWidth"], ["height"] = (int?)video["baseHeight"], ["sources"] = names, ["scenes"] = new JsonArray([.. ((JsonArray)(await s.Call("GetSceneList", null, ct))["scenes"]!).OfType<JsonObject>().Reverse().Select(x => JsonValue.Create((string?)x["sceneName"]))]) };
    });

    public Task<bool> Scene(string name) => With(async (s, ct) => { await s.Call("SetCurrentProgramScene", new JsonObject { ["sceneName"] = name }, ct); return true; });

    static readonly string[] Cameras = ["dshow_input", "v4l2_input", "av_capture_input", "macos-avcapture", "decklink-input"];

    public Task<(byte[] Png, string From)> Shot(bool overlays) => With(async (s, ct) =>
    {
        string source;
        if (overlays) source = (string)(await s.Call("GetCurrentProgramScene", null, ct))["currentProgramSceneName"]!;
        else
        {
            source = (string?)(store.Setting("obs") as JsonObject)?["clean"] ?? "";
            if (source == "")
            {
                var list = ((JsonArray)(await s.Call("GetInputList", null, ct))["inputs"]!).OfType<JsonObject>().Where(i => Cameras.Contains((string?)i["unversionedInputKind"])).ToList();
                source = list.Count switch
                {
                    1 => (string)list[0]["inputName"]!,
                    0 => throw new ObsError("Choose which OBS source is your camera or microscope, under Stream > OBS."),
                    _ => throw new ObsError("OBS has more than one camera. Choose which one to save, under Stream > OBS."),
                };
            }
        }
        var r = await s.Call("GetSourceScreenshot", new JsonObject { ["sourceName"] = source, ["imageFormat"] = "png" }, ct);
        var d = (string)r["imageData"]!;
        return (Convert.FromBase64String(d[(d.IndexOf(',') + 1)..]), source);
    });

    public const string OverlayName = "Repair Bench overlay";

    public const string SceneName = "Repair Bench";

    public Task<string> AddOverlay(string url, bool fresh = false) => With(async (s, ct) =>
    {
        var scene = (string)(await s.Call("GetCurrentProgramScene", null, ct))["currentProgramSceneName"]!;
        if (fresh)
        {
            var names = ((JsonArray)(await s.Call("GetSceneList", null, ct))["scenes"]!).OfType<JsonObject>().Select(x => (string)x["sceneName"]!).ToHashSet();
            var inputs = ((JsonArray)(await s.Call("GetInputList", null, ct))["inputs"]!).OfType<JsonObject>().ToList();
            scene = SceneName;
            for (var n = 2; names.Contains(scene) || inputs.Any(i => (string?)i["inputName"] == scene); n++) scene = SceneName + " " + n;
            await s.Call("CreateScene", new JsonObject { ["sceneName"] = scene }, ct);
            var cam = (string?)(store.Setting("obs") as JsonObject)?["clean"] ?? "";
            var cams = inputs.Where(i => Cameras.Contains((string?)i["unversionedInputKind"])).ToList();
            if (cam == "" && cams.Count == 1) cam = (string)cams[0]["inputName"]!;
            if (inputs.Any(i => (string?)i["inputName"] == cam)) await s.Call("CreateSceneItem", new JsonObject { ["sceneName"] = scene, ["sourceName"] = cam }, ct);
        }
        var v = await s.Call("GetVideoSettings", null, ct);
        var cfg = new JsonObject { ["url"] = url, ["width"] = (int)v["baseWidth"]!, ["height"] = (int)v["baseHeight"]!, ["css"] = "", ["shutdown"] = false };
        var have = ((JsonArray)(await s.Call("GetInputList", null, ct))["inputs"]!).OfType<JsonObject>().Any(i => (string?)i["inputName"] == OverlayName);
        if (have)
        {
            await s.Call("SetInputSettings", new JsonObject { ["inputName"] = OverlayName, ["inputSettings"] = cfg }, ct);
            var items = ((JsonArray)(await s.Call("GetSceneItemList", new JsonObject { ["sceneName"] = scene }, ct))["sceneItems"]!).OfType<JsonObject>();
            if (!items.Any(i => (string?)i["sourceName"] == OverlayName)) await s.Call("CreateSceneItem", new JsonObject { ["sceneName"] = scene, ["sourceName"] = OverlayName }, ct);
        }
        else await s.Call("CreateInput", new JsonObject { ["sceneName"] = scene, ["inputName"] = OverlayName, ["inputKind"] = "browser_source", ["inputSettings"] = cfg }, ct);
        if (fresh && (bool?)(await s.Call("GetStreamStatus", null, ct))["outputActive"] != true && (bool?)(await s.Call("GetRecordStatus", null, ct))["outputActive"] != true) await s.Call("SetCurrentProgramScene", new JsonObject { ["sceneName"] = scene }, ct);
        return scene;
    });
}

public sealed class ObsError(string message) : Exception(message);
