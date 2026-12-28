using System.Text.Json.Nodes;
using System.Threading.Channels;

namespace RepairBench;

public sealed class Live
{
    readonly Lock _lock = new();
    readonly List<Channel<string>> _subs = [];

    public Channel<string> Join()
    {
        var c = Channel.CreateBounded<string>(new BoundedChannelOptions(64) { FullMode = BoundedChannelFullMode.DropOldest });
        lock (_lock) _subs.Add(c);
        return c;
    }

    public void Leave(Channel<string> c) { lock (_lock) _subs.Remove(c); }

    public void Send(string type, JsonNode? data)
    {
        var text = new JsonObject { ["type"] = type, ["data"] = data?.DeepClone() }.ToJsonString();
        lock (_lock) foreach (var c in _subs) c.Writer.TryWrite(text);
    }
}
