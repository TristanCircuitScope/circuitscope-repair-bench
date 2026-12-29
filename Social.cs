using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace RepairBench;

public sealed partial class Social(Store store, Live live) : BackgroundService
{
    static readonly string TwitchChat = Environment.GetEnvironmentVariable("BENCH_TWITCH_CHAT") ?? "wss://irc-ws.chat.twitch.tv:443";
    static readonly string TwitchApi = Environment.GetEnvironmentVariable("BENCH_TWITCH_API") ?? "https://api.twitch.tv/helix/";
    static readonly string TwitchAuth = Environment.GetEnvironmentVariable("BENCH_TWITCH_AUTH") ?? "https://id.twitch.tv/oauth2/token";
    static readonly string YouTubeApi = Environment.GetEnvironmentVariable("BENCH_YOUTUBE_API") ?? "https://www.googleapis.com/youtube/v3/";

    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    readonly Lock _lock = new();
    readonly List<JsonObject> _chat = [];
    readonly JsonObject _counts = new(), _status = new();
    CancellationTokenSource _restart = new();
    string? _token;

    [GeneratedRegex("^[A-Za-z0-9_]{2,25}$")] private static partial Regex Login();
    [GeneratedRegex(@"(?:v=|youtu\.be/|/live/|/video/)([A-Za-z0-9_-]{11})")] private static partial Regex VideoId();
    [GeneratedRegex(@"-?\d[\d,.]*")] private static partial Regex Digits();

    JsonObject Raw() => store.Setting("social") as JsonObject ?? new JsonObject();
    static string Text(JsonObject c, string k) => (string?)c[k] ?? "";

    public JsonObject Config()
    {
        var c = Raw();
        return new JsonObject { ["twitch"] = Text(c, "twitch"), ["twitchId"] = Text(c, "twitchId"), ["hasTwitchSecret"] = Text(c, "twitchSecret") != "", ["youtube"] = Text(c, "youtube"), ["video"] = Text(c, "video"), ["hasYoutubeKey"] = Text(c, "youtubeKey") != "" };
    }

    public void Save(JsonObject b)
    {
        var c = Raw().DeepClone().AsObject();
        foreach (var k in new[] { "twitch", "twitchId", "youtube", "video" }) if (b.ContainsKey(k)) c[k] = Store.Cut(((string?)b[k])?.Trim(), 300);
        foreach (var k in new[] { "twitchSecret", "youtubeKey" }) if (b.ContainsKey(k)) c[k] = string.IsNullOrWhiteSpace((string?)b[k]) ? "" : Obs.Protect(((string)b[k]!).Trim());
        c["twitch"] = Text(c, "twitch").Split('/').Last().TrimStart('@', '#').ToLowerInvariant();
        store.SaveSetting("social", c);
        _token = null;
        lock (_lock) { _status.Clear(); _counts.Clear(); _chat.Clear(); }
        live.Send("chatclear", null);
        Interlocked.Exchange(ref _restart, new CancellationTokenSource()).Cancel();
    }

    public JsonObject State()
    {
        var own = store.Setting("counts")?.DeepClone() ?? new JsonObject();
        lock (_lock) return new JsonObject { ["counts"] = Merge(own), ["status"] = _status.DeepClone(), ["chat"] = new JsonArray([.. _chat.Select(x => x.DeepClone())]) };
    }

    JsonNode Merge(JsonNode own) { foreach (var (k, v) in _counts) own[k] = v?.DeepClone(); return own; }

    void PushCounts() { var s = State(); live.Send("counts", new JsonObject { ["counts"] = s["counts"]!.DeepClone(), ["status"] = s["status"]!.DeepClone() }); }

    void Status(string who, string text)
    {
        lock (_lock) { if ((string?)_status[who] == text) return; _status[who] = text; }
        PushCounts();
    }

    void Count(string key, long n)
    {
        lock (_lock) { if ((long?)_counts[key] == n) return; _counts[key] = n; }
        PushCounts();
    }

    public void SetCount(string id, long? add, long? set)
    {
        lock (_lock)
        {
            var c = (store.Setting("counts") as JsonObject ?? new JsonObject()).DeepClone().AsObject();
            long now = (long?)c[id] ?? 0;
            c[id] = Math.Clamp(set ?? now + (add ?? 0), 0, 1_000_000_000_000);
            store.SaveSetting("counts", c);
        }
        PushCounts();
    }

    public event Action<JsonObject>? Heard;
    public string? YouTubeChatId { get; private set; }

    public void Chat(JsonObject m, bool fresh = true)
    {
        lock (_lock) { _chat.Add(m); if (_chat.Count > 60) _chat.RemoveAt(0); }
        live.Send("chat", m);
        if (fresh) Heard?.Invoke(m);
    }

    void Remove(string? id, string? user, string from)
    {
        lock (_lock) _chat.RemoveAll(m => (string?)m["from"] == from && (id == null && user == null || id != null && (string?)m["id"] == id || user != null && (string?)m["uid"] == user));
        live.Send("chatdel", new JsonObject { ["id"] = id, ["uid"] = user, ["from"] = from });
    }

    public void Alert(string kind, string user, string text, string from) =>
        live.Send("alert", new JsonObject { ["kind"] = kind, ["user"] = Store.Cut(user, 60), ["text"] = Store.Cut(text, 240), ["from"] = from });

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            using var both = CancellationTokenSource.CreateLinkedTokenSource(stop, _restart.Token);
            var ct = both.Token;
            await Task.WhenAll(Loop("twitch", TwitchChatRun, ct), Loop("twitchCount", TwitchCountRun, ct), Loop("youtubeCount", YouTubeCountRun, ct), Loop("youtube", YouTubeChatRun, ct), Loop("files", FilesRun, ct));
        }
    }

    async Task Loop(string name, Func<JsonObject, CancellationToken, Task> go, CancellationToken ct)
    {
        await Task.Yield();
        var wait = 3;
        while (!ct.IsCancellationRequested)
        {
            var began = DateTime.UtcNow;
            try { await go(Raw(), ct); return; }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (SocialError e) { Status(name, e.Message); if (e.Final) return; }
            catch (Exception e) when (e is HttpRequestException or WebSocketException or IOException or OperationCanceledException or System.Text.Json.JsonException or InvalidOperationException) { Status(name, "Not connected. Trying again."); }
            if (DateTime.UtcNow - began > TimeSpan.FromMinutes(2)) wait = 3;
            try { await Task.Delay(TimeSpan.FromSeconds(wait), ct); } catch (OperationCanceledException) { return; }
            wait = Math.Min(wait * 2, 120);
        }
    }

    async Task TwitchChatRun(JsonObject cfg, CancellationToken ct)
    {
        var channel = Text(cfg, "twitch");
        if (channel == "") return;
        if (!Login().IsMatch(channel)) throw new SocialError("That Twitch channel name does not look right.", true);
        using var ws = new ClientWebSocket();
        await ws.ConnectAsync(new Uri(TwitchChat), ct);
        Task Say(string s) => ws.SendAsync(Encoding.UTF8.GetBytes(s + "\r\n"), WebSocketMessageType.Text, true, ct);
        await Say("CAP REQ :twitch.tv/tags twitch.tv/commands");
        await Say("NICK justinfan" + Random.Shared.Next(10000, 99999));
        await Say("JOIN #" + channel);
        var buf = new byte[1 << 15];
        using var ms = new MemoryStream();
        while (true)
        {
            using var quiet = CancellationTokenSource.CreateLinkedTokenSource(ct);
            quiet.CancelAfter(TimeSpan.FromMinutes(7));
            var r = await ws.ReceiveAsync(buf, quiet.Token);
            if (r.MessageType == WebSocketMessageType.Close) throw new IOException("closed");
            ms.Write(buf, 0, r.Count);
            if (!r.EndOfMessage) continue;
            var text = Encoding.UTF8.GetString(ms.ToArray());
            ms.SetLength(0);
            foreach (var line in text.Split("\r\n", StringSplitOptions.RemoveEmptyEntries))
            {
                if (line.StartsWith("PING")) { await Say("PONG" + line[4..]); continue; }
                TwitchLine(line);
            }
        }
    }

    void TwitchLine(string line)
    {
        var tags = new Dictionary<string, string>();
        if (line.StartsWith('@'))
        {
            var sp = line.IndexOf(' ');
            if (sp < 0) return;
            foreach (var t in line[1..sp].Split(';')) { var i = t.IndexOf('='); if (i > 0) tags[t[..i]] = t[(i + 1)..].Replace("\\s", " ").Replace("\\:", ";").Replace("\\r", "").Replace("\\n", " ").Replace("\\\\", "\\"); }
            line = line[(sp + 1)..];
        }
        var from = "";
        if (line.StartsWith(':')) { var sp = line.IndexOf(' '); if (sp < 0) return; from = line[1..sp].Split('!')[0]; line = line[(sp + 1)..]; }
        var body = line.IndexOf(" :");
        var said = body < 0 ? "" : line[(body + 2)..];
        var cmd = line.Split(' ')[0];
        string T(string k) => tags.GetValueOrDefault(k, "");
        switch (cmd)
        {
            case "ROOMSTATE" or "366": Status("twitch", "Connected"); break;
            case "PRIVMSG":
                if (said.StartsWith("\u0001ACTION ")) said = said[8..].TrimEnd('\u0001');
                var name = T("display-name") is { Length: > 0 } d ? d : from;
                Chat(Message(T("id"), T("user-id"), name, said, T("color"), "twitch", T("emotes"), T("badges")));
                if (int.TryParse(T("bits"), out var bits) && bits > 0) Alert("cheer", name, $"{name} cheered {bits:N0} bits", "twitch");
                break;
            case "CLEARMSG": Remove(T("target-msg-id"), null, "twitch"); break;
            case "CLEARCHAT": Remove(null, T("target-user-id") is { Length: > 0 } u ? u : null, "twitch"); break;
            case "USERNOTICE":
                var who = T("display-name") is { Length: > 0 } n ? n : T("login");
                var kind = T("msg-id") switch { "sub" => "sub", "resub" => "sub", "subgift" or "submysterygift" or "anonsubgift" => "gift", "raid" => "raid", _ => "" };
                if (T("msg-id") == "subgift" && T("msg-param-community-gift-id") != "") break;
                if (kind != "") Alert(kind, who, T("system-msg"), "twitch");
                break;
        }
    }

    static JsonObject Message(string id, string uid, string user, string text, string color, string from, string emotes = "", string badges = "") => new()
    {
        ["id"] = id == "" ? Guid.NewGuid().ToString("N") : id, ["uid"] = uid, ["user"] = Store.Cut(user, 60), ["text"] = Store.Cut(text, 500), ["color"] = Regex.IsMatch(color, "^#[0-9A-Fa-f]{6}$") ? color : "", ["from"] = from, ["emotes"] = emotes, ["badges"] = badges, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
    };

    async Task<JsonNode> Twitch(string path, string id, CancellationToken ct)
    {
        using var q = new HttpRequestMessage(HttpMethod.Get, TwitchApi + path);
        q.Headers.Add("Client-Id", id);
        q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _token);
        using var r = await _http.SendAsync(q, ct);
        if ((int)r.StatusCode == 401) { _token = null; throw new SocialError("Twitch did not accept the sign-in for the follower count."); }
        r.EnsureSuccessStatusCode();
        return JsonNode.Parse(await r.Content.ReadAsStringAsync(ct))!;
    }

    async Task TwitchCountRun(JsonObject cfg, CancellationToken ct)
    {
        string channel = Text(cfg, "twitch"), id = Text(cfg, "twitchId"), secret = Obs.Unprotect(Text(cfg, "twitchSecret"));
        if (channel == "" || id == "" || secret == "") return;
        string? broadcaster = null;
        while (true)
        {
            if (_token == null)
            {
                using var form = new FormUrlEncodedContent(new Dictionary<string, string> { ["client_id"] = id, ["client_secret"] = secret, ["grant_type"] = "client_credentials" });
                using var r = await _http.PostAsync(TwitchAuth, form, ct);
                if ((int)r.StatusCode is 400 or 401 or 403) throw new SocialError("Twitch did not accept the client ID or secret.", true);
                r.EnsureSuccessStatusCode();
                _token = (string?)JsonNode.Parse(await r.Content.ReadAsStringAsync(ct))!["access_token"];
            }
            broadcaster ??= (string?)(await Twitch("users?login=" + Uri.EscapeDataString(channel), id, ct))["data"]?.AsArray().FirstOrDefault()?["id"] ?? throw new SocialError("Twitch has no channel with that name.", true);
            Count("twitch", (long?)(await Twitch("channels/followers?first=1&broadcaster_id=" + broadcaster, id, ct))["total"] ?? 0);
            Status("twitchCount", "Connected");
            await Task.Delay(TimeSpan.FromSeconds(60), ct);
        }
    }

    async Task<JsonNode> YouTube(string path, string key, CancellationToken ct)
    {
        using var q = new HttpRequestMessage(HttpMethod.Get, YouTubeApi + path);
        q.Headers.Add("X-goog-api-key", key);
        using var r = await _http.SendAsync(q, ct);
        var text = await r.Content.ReadAsStringAsync(ct);
        if (r.IsSuccessStatusCode) return JsonNode.Parse(text)!;
        var why = "";
        try { why = (string?)JsonNode.Parse(text)?["error"]?["errors"]?[0]?["reason"] ?? ""; } catch (Exception e) when (e is System.Text.Json.JsonException or InvalidOperationException or ArgumentOutOfRangeException) { }
        throw why switch
        {
            "quotaExceeded" or "dailyLimitExceeded" => new SocialError("YouTube's daily limit for this key is used up. It resets at midnight Pacific time.", true),
            "liveChatEnded" or "liveChatNotFound" => new SocialError("That stream's chat has ended.", true),
            "liveChatDisabled" => new SocialError("Chat is turned off on that stream.", true),
            "rateLimitExceeded" => new SocialError("YouTube asked for fewer requests. Slowing down."),
            _ => (int)r.StatusCode is 400 or 403 ? new SocialError("YouTube did not accept the key. Check that YouTube Data API v3 is turned on for it.", true) : new SocialError("YouTube did not answer properly. Trying again."),
        };
    }

    async Task YouTubeCountRun(JsonObject cfg, CancellationToken ct)
    {
        string channel = Text(cfg, "youtube"), key = Obs.Unprotect(Text(cfg, "youtubeKey"));
        if (channel == "" || key == "") return;
        var last = channel.TrimEnd('/').Split('/').Last();
        var by = last.StartsWith("UC") && last.Length == 24 ? "id=" + last : "forHandle=" + Uri.EscapeDataString("@" + last.TrimStart('@'));
        while (true)
        {
            var s = (await YouTube("channels?part=statistics&" + by, key, ct))["items"]?.AsArray().FirstOrDefault()?["statistics"] ?? throw new SocialError("YouTube has no channel with that name.", true);
            if ((bool?)s["hiddenSubscriberCount"] == true) throw new SocialError("The subscriber count is hidden in the channel's settings.", true);
            Count("youtube", long.TryParse((string?)s["subscriberCount"], out var n) ? n : 0);
            Status("youtubeCount", "Connected");
            await Task.Delay(TimeSpan.FromMinutes(2), ct);
        }
    }

    async Task YouTubeChatRun(JsonObject cfg, CancellationToken ct)
    {
        string link = Text(cfg, "video"), key = Obs.Unprotect(Text(cfg, "youtubeKey"));
        if (link == "" || key == "") return;
        var video = VideoId().Match(link) is { Success: true } m ? m.Groups[1].Value : link;
        var chat = (string?)(await YouTube("videos?part=liveStreamingDetails&id=" + Uri.EscapeDataString(video), key, ct))["items"]?.AsArray().FirstOrDefault()?["liveStreamingDetails"]?["activeLiveChatId"] ?? throw new SocialError("That video has no live chat right now. Press Save again once you are live.", true);
        string? page = null;
        YouTubeChatId = chat;
        while (true)
        {
            var r = await YouTube("liveChat/messages?part=snippet,authorDetails&maxResults=200&liveChatId=" + Uri.EscapeDataString(chat) + (page == null ? "" : "&pageToken=" + Uri.EscapeDataString(page)), key, ct);
            Status("youtube", "Connected");
            foreach (var i in r["items"]?.AsArray().OfType<JsonObject>() ?? []) YouTubeItem(i, page != null);
            page = (string?)r["nextPageToken"];
            await Task.Delay(Math.Max(10000, (int?)r["pollingIntervalMillis"] ?? 10000), ct);
        }
    }

    void YouTubeItem(JsonObject i, bool fresh)
    {
        var s = i["snippet"]!;
        var a = i["authorDetails"];
        string who = (string?)a?["displayName"] ?? "", text = (string?)s["displayMessage"] ?? "";
        switch ((string?)s["type"])
        {
            case "messageDeletedEvent": Remove((string?)s["messageDeletedDetails"]?["deletedMessageId"], null, "youtube"); break;
            case "userBannedEvent": Remove(null, (string?)s["userBannedDetails"]?["bannedUserDetails"]?["channelId"], "youtube"); break;
            case "textMessageEvent" or "superChatEvent":
                Chat(Message((string?)i["id"] ?? "", (string?)a?["channelId"] ?? "", who, text, "", "youtube", "", (bool?)a?["isChatOwner"] == true ? "broadcaster" : (bool?)a?["isChatModerator"] == true ? "moderator" : ""), fresh);
                if (fresh && (string?)s["type"] == "superChatEvent") Alert("cheer", who, $"{who} sent {(string?)s["superChatDetails"]?["amountDisplayString"]}", "youtube");
                break;
            case "newSponsorEvent" when fresh: Alert("sub", who, who + " became a member", "youtube"); break;
            case "membershipGiftingEvent" when fresh: Alert("gift", who, who + " gifted memberships", "youtube"); break;
        }
    }

    async Task FilesRun(JsonObject _, CancellationToken ct)
    {
        while (true)
        {
            foreach (var w in (store.Setting("overlay")?["widgets"] as JsonArray ?? []).OfType<JsonObject>())
            {
                if ((string?)w["source"] != "file" || (string?)w["file"] is not { Length: > 0 } path) continue;
                path = path.Trim().Trim('"');
                if (!path.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) || path.StartsWith(@"\\") || !File.Exists(path)) continue;
                try
                {
                    using var f = new StreamReader(new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete));
                    var buf = new char[200];
                    var n = await f.ReadAsync(buf, ct);
                    if (Digits().Match(new string(buf, 0, n)) is { Success: true } d && long.TryParse(Regex.Replace(d.Value.Split('.')[0], ",", ""), out var v)) Count("file:" + (string?)w["id"], v);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
            await Task.Delay(2000, ct);
        }
    }
}

public sealed class SocialError(string message, bool final = false) : Exception(message) { public bool Final => final; }
