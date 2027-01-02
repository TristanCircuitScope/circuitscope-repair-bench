using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed class Bot(Store store, Live live, Social social, ObsLink link, Updates updates, ILogger<Bot> log) : BackgroundService
{
    static readonly string TwitchId = Environment.GetEnvironmentVariable("BENCH_TWITCH_ID") ?? "https://id.twitch.tv/oauth2/";
    static readonly string TwitchApi = Environment.GetEnvironmentVariable("BENCH_TWITCH_API") ?? "https://api.twitch.tv/helix/";
    static readonly string GoogleAuth = Environment.GetEnvironmentVariable("BENCH_GOOGLE_AUTH") ?? "https://accounts.google.com/o/oauth2/v2/auth";
    static readonly string GoogleToken = Environment.GetEnvironmentVariable("BENCH_GOOGLE_TOKEN") ?? "https://oauth2.googleapis.com/token";
    static readonly string YouTubeApi = Environment.GetEnvironmentVariable("BENCH_YOUTUBE_API") ?? "https://www.googleapis.com/youtube/v3/";
    const string Scope = "user:write:chat";

    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    readonly Lock _lock = new();
    readonly SemaphoreSlim _refresh = new(1);
    readonly Dictionary<string, DateTime> _used = [], _last = [];
    readonly Dictionary<string, int> _linesAt = [];
    readonly Queue<string> _said = new();
    readonly Dictionary<string, string> _state = new() { ["twitch"] = "", ["youtube"] = "" };
    int _lines;
    DateTime _lastAny;
    CancellationTokenSource? _signIn;
    string _verifier = "", _csrf = "";

    static JsonObject Default() => new()
    {
        ["on"] = false, ["live"] = true,
        ["cmds"] = new JsonArray(
            Cmd("repair", "On the bench: {device}. Fault: {fault}. Status: {status}."), Cmd("fault", "{fault}. What we know so far: {diagnosis}"), Cmd("time", "{time} on this repair so far."),
            Cmd("website", "Our website: {website}"), Cmd("commands", "You can type: {commands}")),
        ["reminders"] = new JsonArray(new JsonObject { ["id"] = "r1", ["on"] = false, ["name"] = "Website", ["text"] = "Need something repaired? Visit {website}", ["every"] = 20, ["lines"] = 5, ["where"] = "both" }),
    };
    static JsonObject Cmd(string name, string text) => new() { ["id"] = "c-" + name, ["on"] = true, ["name"] = name, ["text"] = text, ["cool"] = 15, ["who"] = "all", ["where"] = "both" };

    public JsonObject Config() => store.Setting("bot") as JsonObject ?? Default();

    static int Num(JsonNode? n, int min, int max, int d) => n is JsonValue v && double.TryParse(v.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var x) ? (int)Math.Clamp(x, min, max) : d;
    static string Where(JsonNode? n) => n?.ToString() is "chat" or "overlay" ? n.ToString() : "both";

    public string? Save(JsonObject b)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var o = new JsonObject { ["on"] = (bool?)b["on"] == true, ["live"] = (bool?)b["live"] != false, ["cmds"] = new JsonArray(), ["reminders"] = new JsonArray() };
        foreach (var c in (b["cmds"] as JsonArray ?? []).OfType<JsonObject>().Take(100))
        {
            var words = Regex.Split(Store.Cut(c["name"]?.ToString(), 200).ToLowerInvariant(), @"[\s,!]+").Where(w => w != "").ToArray();
            if (words.Length == 0) continue;
            if (words.FirstOrDefault(w => !Regex.IsMatch(w, @"^[\p{L}\p{N}_-]{1,30}$")) is { } bad) return $"!{bad} cannot be a command. Use letters and numbers only.";
            if (words.FirstOrDefault(w => !names.Add(w)) is { } twice) return $"!{twice} is there twice.";
            ((JsonArray)o["cmds"]!).Add(new JsonObject { ["id"] = Store.Cut(c["id"]?.ToString(), 40) is { Length: > 0 } id ? id : Guid.NewGuid().ToString("N")[..10], ["on"] = (bool?)c["on"] != false, ["name"] = string.Join(' ', words), ["text"] = Store.Cut(c["text"]?.ToString(), 450), ["cool"] = Num(c["cool"], 0, 3600, 15), ["who"] = c["who"]?.ToString() == "mods" ? "mods" : "all", ["where"] = Where(c["where"]) });
        }
        foreach (var r in (b["reminders"] as JsonArray ?? []).OfType<JsonObject>().Take(50))
            ((JsonArray)o["reminders"]!).Add(new JsonObject { ["id"] = Store.Cut(r["id"]?.ToString(), 40) is { Length: > 0 } id ? id : Guid.NewGuid().ToString("N")[..10], ["on"] = (bool?)r["on"] == true, ["name"] = Store.Cut(r["name"]?.ToString(), 60), ["text"] = Store.Cut(r["text"]?.ToString(), 450), ["every"] = Num(r["every"], 1, 600, 20), ["lines"] = Num(r["lines"], 0, 500, 5), ["where"] = Where(r["where"]) });
        store.SaveSetting("bot", o);
        return null;
    }

    string Status(string s) => store.StepOf(s).Name is { Length: > 0 } own ? own : s switch { "booked" => "booked in", "diagnosing" => "being diagnosed", "approval" => "waiting for approval", "waiting" => "waiting for parts", "repairing" => "being repaired", "testing" => "being tested", "complete" => "complete", "collected" => "collected", "unrepairable" => "not repairable", _ => s };

    public string Fill(string text, string user)
    {
        var r = store.ActiveId is long id ? store.Repair(id) : null;
        var shop = store.Setting("shop") as JsonObject;
        string F(string k, string none) => Regex.Replace((string?)r?[k] ?? "", @"\s+", " ").Trim() is { Length: > 0 } v ? v : none;
        long secs = 0;
        if (r?["timer"] is JsonObject t) { secs = (long?)t["secs"] ?? 0; if ((string?)t["since"] is { } since) secs += Math.Max(0, (long)(DateTime.UtcNow - DateTime.Parse(since, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime()).TotalSeconds); }
        return Regex.Replace(text, @"\{(\w+)\}", m => m.Groups[1].Value.ToLowerInvariant() switch
        {
            "user" => user, "device" => string.Join(' ', new[] { F("device", ""), F("model", "") }.Where(x => x != "")) is { Length: > 0 } dv ? dv : "nothing yet", "number" => F("number", ""), "fault" => F("issue", "not known yet"), "diagnosis" => F("diagnosis", "still looking"),
            "update" => F("update", ""), "work" => F("work", "nothing yet"), "status" => r == null ? "no repair open" : Status((string)r["status"]!), "time" => secs >= 3600 ? $"{secs / 3600} h {secs / 60 % 60} min" : $"{secs / 60} min",
            "shop" => shop?["name"]?.ToString() ?? "", "website" => shop?["web"]?.ToString() ?? "",
            "queue" => string.Join(", ", store.Queue().OfType<JsonObject>().Where(x => (bool)x["done"]! == false && (long)x["id"]! != store.ActiveId).Take(8).Select((x, i) => $"{i + 1}. {(string?)x["device"]}")) is { Length: > 0 } up ? up : "nothing else today",
            "commands" => string.Join(' ', (Config()["cmds"] as JsonArray ?? []).OfType<JsonObject>().Where(c => (bool?)c["on"] != false && (string?)c["who"] != "mods").Select(c => "!" + ((string)c["name"]!).Split(' ')[0])),
            _ => m.Value,
        }).Trim();
    }

    void Heard(JsonObject m)
    {
        var text = ((string?)m["text"] ?? "").Trim();
        lock (_lock) { if (_said.Contains(text)) return; _lines++; }
        Vote(m, text);
        if (!text.StartsWith('!') || text.Length < 2) return;
        var cfg = Config();
        if ((bool?)cfg["on"] != true) return;
        var word = text[1..].Split(' ')[0].ToLowerInvariant();
        var c = (cfg["cmds"] as JsonArray ?? []).OfType<JsonObject>().FirstOrDefault(x => (bool?)x["on"] != false && ((string?)x["name"] ?? "").Split(' ').Contains(word));
        if (c == null) return;
        var staff = Regex.IsMatch((string?)m["badges"] ?? "", "broadcaster|moderator");
        if ((string?)c["who"] == "mods" && !staff) return;
        var id = (string?)c["id"] ?? word;
        lock (_lock)
        {
            if (!staff && _used.TryGetValue(id, out var at) && DateTime.UtcNow - at < TimeSpan.FromSeconds((int?)c["cool"] ?? 15)) return;
            _used[id] = DateTime.UtcNow;
        }
        _ = Say(Fill((string?)c["text"] ?? "", (string?)m["user"] ?? ""), "!" + word, (string?)c["where"] ?? "both", (string?)m["from"]);
    }

    public async Task<string> Say(string text, string title, string where, string? only = null)
    {
        text = Regex.Replace(text, @"\s+", " ").Trim();
        if (text == "") return "There is nothing to say. Type a message first.";
        if (text.StartsWith('/') || text.StartsWith('.')) text = " " + text;
        if (where != "chat") live.Send("answer", new JsonObject { ["title"] = title, ["text"] = text, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
        if (where == "overlay") return "";
        lock (_lock) { _said.Enqueue(text.Trim()); while (_said.Count > 30) _said.Dequeue(); }
        var problems = new List<string>();
        if (only is null or "twitch" && Auth("twitch") != null) try { await Twitch(text); Mark("twitch", ""); } catch (BotError e) { Mark("twitch", e.Message); problems.Add(e.Message); }
        if (only is null or "youtube" && Auth("youtube") != null) try { await YouTube(text); Mark("youtube", ""); } catch (BotError e) { Mark("youtube", e.Message); problems.Add(e.Message); }
        if (Auth("twitch") == null && Auth("youtube") == null && where == "chat") return "Sign in to Twitch or YouTube first, so it can post in chat.";
        return string.Join(" ", problems.Distinct());
    }

    void Mark(string who, string text) { lock (_lock) { if (_state[who] == text) return; _state[who] = text; } live.Send("bot", State()); }

    JsonObject? Auth(string who) => (store.Setting("botauth") as JsonObject)?[who] as JsonObject;
    void SaveAuth(string who, JsonObject? a) { lock (_lock) { var all = store.Setting("botauth") as JsonObject ?? new JsonObject(); all[who] = a; store.SaveSetting("botauth", all); } live.Send("bot", State()); }

    string Client() => (store.Setting("botauth") as JsonObject)?["twitchClient"]?.ToString() is { Length: > 0 } own ? own : updates.TwitchClient ?? "";

    public JsonObject State()
    {
        lock (_lock)
        {
            var t = Auth("twitch"); var y = Auth("youtube"); var all = store.Setting("botauth") as JsonObject;
            return new JsonObject
            {
                ["twitch"] = new JsonObject { ["on"] = t != null, ["name"] = (string?)t?["login"], ["problem"] = _state["twitch"], ["ready"] = Client() != "", ["own"] = all?["twitchClient"]?.ToString() ?? "" },
                ["youtube"] = new JsonObject { ["on"] = y != null, ["name"] = (string?)y?["name"], ["problem"] = _state["youtube"], ["client"] = all?["googleClient"]?.ToString() ?? "", ["hasSecret"] = all?["googleSecret"]?.ToString() is { Length: > 0 } },
                ["poll"] = Poll(),
            };
        }
    }

    public void Keys(JsonObject b)
    {
        lock (_lock)
        {
            var all = store.Setting("botauth") as JsonObject ?? new JsonObject();
            foreach (var k in new[] { "twitchClient", "googleClient" }) if (b.ContainsKey(k)) all[k] = Store.Cut(b[k]?.ToString(), 200);
            if (b["googleSecret"]?.ToString() is { Length: > 0 } s) all["googleSecret"] = Obs.Protect(s.Trim());
            store.SaveSetting("botauth", all);
        }
    }

    public void Forget(string who) { _signIn?.Cancel(); SaveAuth(who, null); lock (_lock) _state[who] = ""; live.Send("bot", State()); }

    async Task<(HttpStatusCode Code, JsonObject Body)> Form(string url, Dictionary<string, string> f, CancellationToken ct = default)
    {
        using var c = new FormUrlEncodedContent(f);
        using var r = await _http.PostAsync(url, c, ct);
        return (r.StatusCode, Parse(await r.Content.ReadAsStringAsync(ct)));
    }
    static JsonObject Parse(string s) { try { return JsonNode.Parse(s) as JsonObject ?? new JsonObject(); } catch (JsonException) { return new JsonObject(); } }

    public async Task<JsonObject> TwitchStart()
    {
        var client = Client();
        if (client == "") throw new InvalidOperationException("Twitch needs a client ID first. Open Twitch client ID below to add one.");
        var (code, r) = await Form(TwitchId + "device", new() { ["client_id"] = client, ["scopes"] = Scope });
        if (code != HttpStatusCode.OK || (string?)r["device_code"] is not { } device) throw new InvalidOperationException("Twitch did not accept the client ID. " + (string?)r["message"]);
        _signIn?.Cancel();
        var stop = _signIn = new CancellationTokenSource(TimeSpan.FromSeconds((int?)r["expires_in"] ?? 1800));
        var wait = Math.Max(2, (int?)r["interval"] ?? 5);
        _ = Task.Run(async () =>
        {
            try
            {
                while (true)
                {
                    await Task.Delay(TimeSpan.FromSeconds(wait), stop.Token);
                    var (c, t) = await Form(TwitchId + "token", new() { ["client_id"] = client, ["scopes"] = Scope, ["device_code"] = device, ["grant_type"] = "urn:ietf:params:oauth:grant-type:device_code" }, stop.Token);
                    if (c != HttpStatusCode.OK) { if (((string?)t["message"] ?? "").Contains("pending", StringComparison.OrdinalIgnoreCase)) continue; Mark("twitch", "Twitch did not finish the sign-in. Try again."); return; }
                    using var q = new HttpRequestMessage(HttpMethod.Get, TwitchId + "validate");
                    q.Headers.Authorization = new AuthenticationHeaderValue("OAuth", (string)t["access_token"]!);
                    using var v = await _http.SendAsync(q, stop.Token);
                    var who = Parse(await v.Content.ReadAsStringAsync(stop.Token));
                    SaveAuth("twitch", new JsonObject { ["client"] = client, ["access"] = Obs.Protect((string)t["access_token"]!), ["refresh"] = Obs.Protect((string?)t["refresh_token"] ?? ""), ["exp"] = DateTime.UtcNow.AddSeconds((int?)t["expires_in"] ?? 3600).ToString("o"), ["user"] = (string?)who["user_id"], ["login"] = (string?)who["login"] });
                    Mark("twitch", "");
                    live.Send("bot", State());
                    return;
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception e) when (e is HttpRequestException or InvalidOperationException) { Mark("twitch", "Twitch did not answer. Try again."); }
        });
        return new JsonObject { ["url"] = (string?)r["verification_uri"], ["code"] = (string?)r["user_code"] };
    }

    async Task<string> Token(string who, bool force = false)
    {
        await _refresh.WaitAsync();
        try
        {
            var a = Auth(who) ?? throw new BotError("Not signed in.");
            var until = DateTime.Parse((string)a["exp"]!, null, System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime();
            if (!force && until > DateTime.UtcNow.AddMinutes(2)) return Obs.Unprotect((string)a["access"]!);
            var f = new Dictionary<string, string> { ["client_id"] = (string)a["client"]!, ["grant_type"] = "refresh_token", ["refresh_token"] = Obs.Unprotect((string)a["refresh"]!) };
            if (who == "youtube") f["client_secret"] = Obs.Unprotect((store.Setting("botauth") as JsonObject)?["googleSecret"]?.ToString() ?? "");
            var (code, r) = await Form(who == "twitch" ? TwitchId + "token" : GoogleToken, f);
            if ((int)code is 400 or 401) { SaveAuth(who, null); throw new BotError((who == "twitch" ? "Twitch" : "YouTube") + " has ended the sign-in. Sign in again."); }
            if (code != HttpStatusCode.OK) throw new BotError((who == "twitch" ? "Twitch" : "YouTube") + " did not answer. Trying again later.");
            a = (JsonObject)a.DeepClone();
            a["access"] = Obs.Protect((string)r["access_token"]!);
            if ((string?)r["refresh_token"] is { Length: > 0 } next) a["refresh"] = Obs.Protect(next);
            a["exp"] = DateTime.UtcNow.AddSeconds((int?)r["expires_in"] ?? 3600).ToString("o");
            SaveAuth(who, a);
            return (string)r["access_token"]!;
        }
        catch (HttpRequestException) { throw new BotError((who == "twitch" ? "Twitch" : "YouTube") + " could not be reached."); }
        catch (TaskCanceledException) { throw new BotError((who == "twitch" ? "Twitch" : "YouTube") + " took too long to answer."); }
        finally { _refresh.Release(); }
    }

    async Task Twitch(string text)
    {
        var a = Auth("twitch")!;
        for (var again = false; ; again = true)
        {
            var token = await Token("twitch", again);
            using var q = new HttpRequestMessage(HttpMethod.Post, TwitchApi + "chat/messages") { Content = new StringContent(new JsonObject { ["broadcaster_id"] = (string?)a["user"], ["sender_id"] = (string?)a["user"], ["message"] = text.Length > 500 ? text[..500] : text }.ToJsonString(), Encoding.UTF8, "application/json") };
            q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            q.Headers.Add("Client-Id", (string)a["client"]!);
            HttpResponseMessage r;
            try { r = await _http.SendAsync(q); }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw new BotError("Twitch could not be reached."); }
            using (r)
            {
                if ((int)r.StatusCode == 401 && !again) continue;
                var b = Parse(await r.Content.ReadAsStringAsync());
                if (!r.IsSuccessStatusCode) throw new BotError("Twitch did not take the message. " + (string?)b["message"]);
                var one = (b["data"] as JsonArray)?.FirstOrDefault();
                if ((bool?)one?["is_sent"] == false) throw new BotError("Twitch held the message back. " + (string?)one["drop_reason"]?["message"]);
                return;
            }
        }
    }

    public string YouTubeStart(int port)
    {
        var all = store.Setting("botauth") as JsonObject;
        if (all?["googleClient"]?.ToString() is not { Length: > 0 } client || all["googleSecret"]?.ToString() is not { Length: > 0 }) throw new InvalidOperationException("YouTube needs your own Google client ID and secret first.");
        _verifier = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        _csrf = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        var challenge = Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(_verifier))).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return GoogleAuth + "?response_type=code&access_type=offline&prompt=consent&code_challenge_method=S256&client_id=" + Uri.EscapeDataString(client) + "&redirect_uri=" + Uri.EscapeDataString(Back(port)) + "&scope=" + Uri.EscapeDataString("https://www.googleapis.com/auth/youtube.force-ssl") + "&state=" + _csrf + "&code_challenge=" + challenge;
    }
    static string Back(int port) => $"http://127.0.0.1:{port}/api/bot/youtube/back";

    public async Task<string?> YouTubeBack(string? code, string? state, int port)
    {
        if (_csrf == "" || state != _csrf || string.IsNullOrEmpty(code)) return "That sign-in did not finish. Go back to Repair Bench and try again.";
        _csrf = "";
        var all = (JsonObject)store.Setting("botauth")!;
        var client = all["googleClient"]!.ToString();
        var (c, r) = await Form(GoogleToken, new() { ["client_id"] = client, ["client_secret"] = Obs.Unprotect(all["googleSecret"]!.ToString()), ["code"] = code, ["code_verifier"] = _verifier, ["grant_type"] = "authorization_code", ["redirect_uri"] = Back(port) });
        if (c != HttpStatusCode.OK || (string?)r["refresh_token"] is not { } refresh) return "Google did not accept the sign-in. Check the client ID and secret.";
        using var q = new HttpRequestMessage(HttpMethod.Get, YouTubeApi + "channels?part=snippet&mine=true");
        q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", (string)r["access_token"]!);
        using var v = await _http.SendAsync(q);
        var name = (string?)(Parse(await v.Content.ReadAsStringAsync())["items"] as JsonArray)?.FirstOrDefault()?["snippet"]?["title"];
        SaveAuth("youtube", new JsonObject { ["client"] = client, ["access"] = Obs.Protect((string)r["access_token"]!), ["refresh"] = Obs.Protect(refresh), ["exp"] = DateTime.UtcNow.AddSeconds((int?)r["expires_in"] ?? 3600).ToString("o"), ["name"] = name ?? "YouTube" });
        Mark("youtube", "");
        return null;
    }

    async Task YouTube(string text)
    {
        if (social.YouTubeChatId is not { } chat) throw new BotError("YouTube chat is not connected. Add the link for this stream and the API key under Chat.");
        for (var again = false; ; again = true)
        {
            var token = await Token("youtube", again);
            using var q = new HttpRequestMessage(HttpMethod.Post, YouTubeApi + "liveChat/messages?part=snippet") { Content = new StringContent(new JsonObject { ["snippet"] = new JsonObject { ["liveChatId"] = chat, ["type"] = "textMessageEvent", ["textMessageDetails"] = new JsonObject { ["messageText"] = text.Length > 200 ? text[..200] : text } } }.ToJsonString(), Encoding.UTF8, "application/json") };
            q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            HttpResponseMessage r;
            try { r = await _http.SendAsync(q); }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw new BotError("YouTube could not be reached."); }
            using (r)
            {
                if ((int)r.StatusCode == 401 && !again) continue;
                if (r.IsSuccessStatusCode) return;
                throw new BotError("YouTube did not take the message. " + (string?)Parse(await r.Content.ReadAsStringAsync())["error"]?["message"]);
            }
        }
    }

    string _q = "";
    string[] _options = [];
    readonly Dictionary<string, int> _votes = [];
    DateTime _ends;
    bool _open;

    JsonNode? Poll()
    {
        if (_q == "") return null;
        var n = new int[_options.Length];
        foreach (var v in _votes.Values) n[v]++;
        return new JsonObject { ["q"] = _q, ["options"] = new JsonArray([.. _options.Select((t, i) => new JsonObject { ["t"] = t, ["n"] = n[i] })]), ["total"] = _votes.Count, ["open"] = _open, ["ends"] = _ends.ToString("o") };
    }
    void PushPoll() { JsonNode? p; lock (_lock) p = Poll(); live.Send("poll", p); }

    public string? StartPoll(JsonObject b)
    {
        var q = Store.Cut(b["q"]?.ToString(), 120);
        var o = (b["options"] as JsonArray ?? []).Select(x => Store.Cut(x?.ToString(), 60)).Where(x => x != "").Take(6).ToArray();
        if (q == "" || o.Length < 2) return "A poll needs a question and at least two answers.";
        lock (_lock) { _q = q; _options = o; _votes.Clear(); _open = true; _ends = DateTime.UtcNow.AddMinutes(Num(b["mins"], 1, 120, 3)); }
        PushPoll();
        _ = Say($"Poll: {q} {string.Join(" ", o.Select((t, i) => $"{i + 1}) {t}"))}. Type the number to vote.", "Poll", "chat");
        return null;
    }

    public void EndPoll(bool clear)
    {
        string? say = null;
        lock (_lock)
        {
            if (_q == "") return;
            if (_open && _votes.Count > 0) { var top = _votes.Values.GroupBy(v => v).OrderByDescending(g => g.Count()).First(); say = $"Poll closed. {_options[top.Key]} won with {top.Count()} of {_votes.Count} votes."; }
            _open = false;
            if (clear) { _q = ""; _votes.Clear(); }
        }
        PushPoll();
        if (say != null) _ = Say(say, "Poll", "chat");
    }

    void Vote(JsonObject m, string text)
    {
        lock (_lock)
        {
            if (!_open) return;
            var t = Regex.Match(text, @"^(?:!vote\s+)?([1-6])[.)]?$", RegexOptions.IgnoreCase);
            if (!t.Success || int.Parse(t.Groups[1].Value) - 1 is var i && i >= _options.Length) return;
            var who = (string?)m["from"] + ":" + ((string?)m["uid"] is { Length: > 0 } u ? u : (string?)m["user"]);
            if (_votes.TryGetValue(who, out var was) && was == i) return;
            _votes[who] = i;
        }
        PushPoll();
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        social.Heard += Heard;
        try
        {
            while (true)
            {
                await Task.Delay(Tick, stop);
                try { Run(); } catch (Exception e) when (e is InvalidOperationException or FormatException) { log.LogWarning("Reminders: {Text}", e.Message); }
            }
        }
        catch (OperationCanceledException) { }
    }

    static readonly double Minute = Environment.GetEnvironmentVariable("BENCH_BOT_MINUTE") is { } m && double.TryParse(m, out var v) ? v : 60;
    static readonly TimeSpan Tick = TimeSpan.FromSeconds(Math.Min(5, Minute / 4));

    void Run()
    {
        var over = false;
        lock (_lock) over = _open && DateTime.UtcNow > _ends;
        if (over) EndPoll(false);
        var cfg = Config();
        if ((bool?)cfg["on"] != true || (bool?)cfg["live"] != false && !link.Streaming) { lock (_lock) _last.Clear(); return; }
        var now = DateTime.UtcNow;
        var step = 0;
        foreach (var r in (cfg["reminders"] as JsonArray ?? []).OfType<JsonObject>().Where(r => (bool?)r["on"] == true && (string?)r["text"] is { Length: > 0 }))
        {
            var id = (string)r["id"]!;
            lock (_lock)
            {
                var every = TimeSpan.FromSeconds(Minute * ((int?)r["every"] ?? 20));
                if (!_last.TryGetValue(id, out var at)) { _last[id] = now - every + TimeSpan.FromSeconds(Minute * (1 + 2 * step++)); _linesAt[id] = _lines; continue; }
                step++;
                if (now - at < every || now - _lastAny < TimeSpan.FromSeconds(Minute / 2) || _lines - _linesAt.GetValueOrDefault(id) < ((int?)r["lines"] ?? 0)) continue;
                _last[id] = _lastAny = now;
                _linesAt[id] = _lines;
            }
            _ = Say(Fill((string)r["text"]!, ""), (string?)r["name"] ?? "", (string?)r["where"] ?? "both");
        }
    }
}

public sealed class BotError(string message) : Exception(message);

[ApiController, Route("api")]
public sealed class BotController(Bot bot, Marks marks, Phone phone, Store store) : ControllerBase
{
    static IActionResult J(JsonNode? n) => new ContentResult { Content = n?.ToJsonString() ?? "null", ContentType = "application/json" };
    static IActionResult Ok2(object? extra = null) => new JsonResult(new { ok = true, value = extra });
    static IActionResult No(string error, int code = 400) => new JsonResult(new { ok = false, error }) { StatusCode = code };

    [HttpGet("bot")] public IActionResult Get() => J(bot.Config());
    [HttpPut("bot")] public IActionResult Put([FromBody] JsonObject b) => bot.Save(b) is string e ? No(e) : J(bot.Config());
    [HttpGet("bot/state")] public IActionResult State() => J(bot.State());
    [HttpPut("bot/keys")] public IActionResult Keys([FromBody] JsonObject b) { bot.Keys(b); return J(bot.State()); }
    [HttpPost("bot/say")] public async Task<IActionResult> Say([FromBody] JsonObject b) => await bot.Say(bot.Fill(Store.Cut(b["text"]?.ToString(), 450), "SolderSam"), Store.Cut(b["title"]?.ToString(), 60), b["where"]?.ToString() ?? "both") is { Length: > 0 } e ? No(e) : Ok2();
    [HttpPost("bot/twitch")] public async Task<IActionResult> Twitch() { try { return J(await bot.TwitchStart()); } catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return No("Twitch could not be reached."); } }
    [HttpPost("bot/youtube")] public IActionResult YouTube() => J(new JsonObject { ["url"] = bot.YouTubeStart(HttpContext.Connection.LocalPort) });
    [HttpDelete("bot/{who:regex(^(twitch|youtube)$)}")] public IActionResult Forget(string who) { bot.Forget(who); return Ok2(); }

    [HttpGet("bot/youtube/back")]
    public async Task<IActionResult> Back(string? code, string? state)
    {
        string? e;
        try { e = await bot.YouTubeBack(code, state, HttpContext.Connection.LocalPort); } catch (Exception x) when (x is HttpRequestException or TaskCanceledException) { e = "Google could not be reached. Go back to Repair Bench and try again."; }
        return Content("<!DOCTYPE html><meta charset=utf-8><title>Repair Bench</title><body style=\"font:18px system-ui;padding:3rem\">" + WebUtility.HtmlEncode(e ?? "Signed in. You can close this page and go back to Repair Bench."), "text/html; charset=utf-8");
    }

    [HttpGet("poll")] public IActionResult Poll() => J(bot.State()["poll"]?.DeepClone());
    [HttpPost("poll")] public IActionResult Start([FromBody] JsonObject b) => bot.StartPoll(b) is string e ? No(e) : Ok2();
    [HttpPost("poll/end")] public IActionResult End() { bot.EndPoll(false); return Ok2(); }
    [HttpDelete("poll")] public IActionResult Clear() { bot.EndPoll(true); return Ok2(); }

    [HttpGet("marks")] public IActionResult Marks_() => J(marks.State());
    [HttpDelete("marks")] public IActionResult ClearMarks() { marks.Clear(); return Ok2(); }
    [HttpPut("marks/{id}")] public IActionResult EditMark(string id, [FromBody] JsonObject b) { marks.Edit(id, b["t"]?.ToString() ?? ""); return Ok2(); }
    [HttpDelete("marks/{id}")] public IActionResult DropMark(string id) { marks.Edit(id, null); return Ok2(); }

    [HttpPost("phone")] public async Task<IActionResult> Phone_([FromBody] JsonObject b) => (long?)b["repair"] is long id && store.RepairRow(id) is { Deleted: false } ? J(await phone.Start(id, b["lang"]?.ToString() ?? "en")) : No("That repair does not exist.", 404);
    [HttpDelete("phone")] public async Task<IActionResult> PhoneStop() { await phone.Stop(); return Ok2(); }

    [HttpGet("repairs/{id:long}/past")] public IActionResult Past(long id) => store.Repair(id) is { } r ? J(store.Past((string?)r["device"], (string?)r["model"], id)) : J(new JsonArray());
    [HttpGet("repairs/seen")] public IActionResult Seen(string? serial, long except) => J(store.Seen(serial, except));
}
