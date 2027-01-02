using System.Buffers.Binary;
using System.Text;

namespace RepairBench;

public static class ObsDock
{
    public const string Title = "Repair Bench";
    const string Object = Title + "_extraBrowser";
    const int Wide = 420;

    public enum Result { Missing, NotYet, Shown }

    public static string? File_(string folder)
    {
        foreach (var name in new[] { "user.ini", "global.ini" })
        {
            var path = Path.Combine(folder, name);
            if (File.Exists(path) && File.ReadLines(path).Any(l => l.Trim() == "[BasicWindow]")) return path;
        }
        return null;
    }

    public static bool Has(string folder, int port)
    {
        try { return File_(folder) is { } p && File.ReadAllText(p).Contains($"localhost:{port}/dock\"", StringComparison.OrdinalIgnoreCase); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    public static Result Add(string folder, int port)
    {
        if (File_(folder) is not { } path) return Result.Missing;
        var raw = File.ReadAllBytes(path);
        var bom = raw.AsSpan().StartsWith(Encoding.UTF8.Preamble);
        var text = Encoding.UTF8.GetString(raw, bom ? 3 : 0, raw.Length - (bom ? 3 : 0));
        var nl = text.Contains("\r\n") ? "\r\n" : "\n";
        var lines = text.Split(nl).ToList();
        var from = lines.FindIndex(l => l.Trim() == "[BasicWindow]");
        var to = lines.FindIndex(from + 1, l => l.StartsWith('['));
        if (to < 0) to = lines.Count;
        int At(string key) => lines.FindIndex(from + 1, to - from - 1, l => l.StartsWith(key + "="));

        var s = At("DockState");
        byte[]? state = null;
        if (s >= 0) try { state = Place(Convert.FromBase64String(lines[s]["DockState=".Length..].Trim())); } catch (FormatException) { }
        if (state == null) return Result.NotYet;
        lines[s] = "DockState=" + Convert.ToBase64String(state);

        var i = At("ExtraBrowserDocks");
        var url = $"http://localhost:{port}/dock";
        if (i < 0 || !lines[i].Contains(url + "\"", StringComparison.OrdinalIgnoreCase))
        {
            var mine = $$"""{"title": "{{Title}}", "url": "{{url}}", "uuid": "{{Guid.NewGuid():N}}"}""";
            var had = i < 0 ? "" : lines[i]["ExtraBrowserDocks=".Length..].Trim();
            var list = had.EndsWith(']') && had.StartsWith('[') && had[1..^1].Trim() is { Length: > 0 } inner ? $"[{inner}, {mine}]" : $"[{mine}]";
            if (i < 0) lines.Insert(from + 1, "ExtraBrowserDocks=" + list); else lines[i] = "ExtraBrowserDocks=" + list;
        }

        var now = string.Join(nl, lines);
        if (now != text)
        {
            if (!File.Exists(path + ".before-repair-bench")) File.Copy(path, path + ".before-repair-bench");
            byte[] made = [.. bom ? Encoding.UTF8.Preamble : [], .. Encoding.UTF8.GetBytes(now)];
            if (Updates.FromStore) File.WriteAllBytes(path, made);
            else { File.WriteAllBytes(path + ".rb-new", made); File.Move(path + ".rb-new", path, true); }
        }
        return Result.Shown;
    }

    sealed class Reader(byte[] d)
    {
        public int P;
        public int Flag = -1, Count = -1;
        public byte Byte() => P < d.Length ? d[P++] : throw new FormatException();
        public int Int() { if (P + 4 > d.Length) throw new FormatException(); var v = BinaryPrimitives.ReadInt32BigEndian(d.AsSpan(P)); P += 4; return v; }
        string Name()
        {
            var n = Int();
            if (n == -1) return "";
            if (n < 0 || P + n > d.Length) throw new FormatException();
            var s = Encoding.BigEndianUnicode.GetString(d, P, n);
            P += n;
            return s;
        }
        public void Area(bool top)
        {
            var m = Byte();
            if (m == 0xfa) Int(); else if (m != 0xfc) throw new FormatException();
            Byte();
            if (top) Count = P;
            var n = Int();
            if (n is < 0 or > 500) throw new FormatException();
            for (var i = 0; i < n; i++)
            {
                var k = Byte();
                if (k == 0xfb) { var name = Name(); if (name == Object) Flag = P; Byte(); for (var j = 0; j < 4; j++) Int(); }
                else if (k == 0xfc) { for (var j = 0; j < 4; j++) Int(); Area(false); }
                else throw new FormatException();
            }
        }
    }

    static byte[] Be(int v) { var b = new byte[4]; BinaryPrimitives.WriteInt32BigEndian(b, v); return b; }

    static byte[] Entry(int size)
    {
        var name = Encoding.BigEndianUnicode.GetBytes(Object);
        return [0xfb, .. Be(name.Length), .. name, 1, .. Be(0), .. Be(size), .. Be(80), .. Be(0xffffff)];
    }

    public static byte[] Place(byte[] d)
    {
        var r = new Reader(d);
        if (r.Int() != 0xff) throw new FormatException();
        r.Int();
        if (r.Byte() != 0xfd) throw new FormatException();
        var areasAt = r.P;
        var areas = r.Int();
        if (areas is < 0 or > 4) throw new FormatException();
        int tall = 700, right = -1, rightCount = -1, rightEnd = -1, insert = r.P;
        for (var i = 0; i < areas; i++)
        {
            var start = r.P;
            var pos = r.Int();
            var w = r.Int();
            var h = r.Int();
            if (pos is 0 or 1 && h > 100) tall = h;
            r.Area(true);
            if (pos == 1) { right = start; rightCount = r.Count; rightEnd = r.P; }
            if (pos < 1) insert = r.P;
        }
        if (r.Flag >= 0) { var c = (byte[])d.Clone(); if ((c[r.Flag] & 2) == 0) c[r.Flag] = 1; return c; }
        if (right >= 0)
        {
            var n = BinaryPrimitives.ReadInt32BigEndian(d.AsSpan(rightCount));
            byte[] c = [.. d[..rightEnd], .. Entry(tall / (n + 1)), .. d[rightEnd..]];
            BinaryPrimitives.WriteInt32BigEndian(c.AsSpan(rightCount), n + 1);
            var width = BinaryPrimitives.ReadInt32BigEndian(c.AsSpan(right + 4));
            if (width < 340) BinaryPrimitives.WriteInt32BigEndian(c.AsSpan(right + 4), Wide);
            return c;
        }
        byte[] made = [.. d[..insert], .. Be(1), .. Be(Wide), .. Be(tall), 0xfc, 2, .. Be(1), .. Entry(tall), .. d[insert..]];
        BinaryPrimitives.WriteInt32BigEndian(made.AsSpan(areasAt), areas + 1);
        return made;
    }
}
