using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;

namespace RepairBench.Boards
{
    public partial class BoardViewImportService
    {

        private static Dictionary<string, byte[]>? ReadTar(byte[] data, out string? error)
        {
            error = null;
            try
            {
                Stream s = new MemoryStream(data);
                if (data.Length > 2 && data[0] == 0x1F && data[1] == 0x8B)
                {
                    var ms = new MemoryStream();
                    using (var gz = new GZipStream(s, CompressionMode.Decompress))
                    {
                        var buf = new byte[81920]; int n; long total = 0;
                        while ((n = gz.Read(buf, 0, buf.Length)) > 0) { total += n; if (total > MaxUnzipped * 3) { error = "The archive is too big to read."; return null; } ms.Write(buf, 0, n); }
                    }
                    ms.Position = 0; s = ms;
                }
                if (s.Length < 512) return null;
                var head = new byte[262]; s.Position = 0; s.ReadExactly(head, 0, 262); s.Position = 0;
                if (Encoding.ASCII.GetString(head, 257, 5) != "ustar") return null;
                var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
                using var tr = new System.Formats.Tar.TarReader(s);
                System.Formats.Tar.TarEntry? e; long sum = 0;
                while ((e = tr.GetNextEntry()) != null)
                {
                    if (e.DataStream == null || e.Length <= 0 || e.Length > MaxUnzipped) continue;
                    if (!OdbWanted(e.Name)) continue;
                    var b = new byte[e.Length]; e.DataStream.ReadExactly(b, 0, b.Length);
                    sum += b.Length; if (sum > MaxUnzipped * 2) break;
                    files[e.Name.Replace('\\', '/')] = b;
                    if (files.Count > 4000) break;
                }
                return files;
            }
            catch (Exception ex) when (ex is InvalidDataException or EndOfStreamException or FormatException) { error = "The archive is damaged or packed in a way that can't be read."; return null; }
        }

        private static bool OdbWanted(string name)
        {
            var n = name.Replace('\\', '/').ToLowerInvariant();
            if (n.EndsWith(".z")) n = n[..^2];
            return n.EndsWith("/components") || n.EndsWith("/eda/data") || n.EndsWith("/profile") || n.EndsWith("/matrix/matrix");
        }
        private static bool LooksOdb(IEnumerable<string> names) =>
            names.Any(n => Regex.IsMatch(n.Replace('\\', '/'), @"(^|/)steps/[^/]+/layers/comp_\+_(top|bot)/components(\.z)?$", RegexOptions.IgnoreCase));

        private static byte[]? UnZ(byte[] d)
        {
            if (d.Length < 3 || d[0] != 0x1F || d[1] != 0x9D) return null;
            int maxBits = d[2] & 0x1F; bool block = (d[2] & 0x80) != 0;
            if (maxBits < 9 || maxBits > 16) return null;
            var prefix = new int[1 << maxBits]; var suffix = new byte[1 << maxBits]; var stack = new byte[1 << maxBits];
            for (int i = 0; i < 256; i++) suffix[i] = (byte)i;
            var outp = new MemoryStream(d.Length * 3);
            int nBits = 9, maxCode = (1 << nBits) - 1, free = block ? 257 : 256, old = -1; byte fin = 0;
            long pos = 0, endBits = (long)(d.Length - 3) * 8; int n = 0;
            int Read()
            {
                if (pos + nBits > endBits) return -1;
                long byteAt = 3 + (pos >> 3); int shift = (int)(pos & 7);
                int v = d[byteAt] | (byteAt + 1 < d.Length ? d[byteAt + 1] << 8 : 0) | (byteAt + 2 < d.Length ? d[byteAt + 2] << 16 : 0);
                pos += nBits; n++;
                return (v >> shift) & ((1 << nBits) - 1);
            }
            void Align() { int group = nBits * 8; long rem = (n * (long)nBits) % group; if (rem != 0) pos += group - rem; n = 0; }
            while (true)
            {
                int code = Read(); if (code < 0) break;
                if (old == -1) { if (code > 255) return null; old = code; fin = (byte)code; outp.WriteByte(fin); continue; }
                if (code == 256 && block)
                {
                    Align(); free = 256; nBits = 9; maxCode = (1 << nBits) - 1; old = -1;

                    int c2 = Read(); if (c2 < 0) break; old = c2; fin = (byte)c2; outp.WriteByte(fin); free = 257; continue;
                }
                int inCode = code, sp = 0;
                if (code >= free) { if (code > free) return null; stack[sp++] = fin; code = old; }
                while (code >= 256) { stack[sp++] = suffix[code]; code = prefix[code]; if (sp >= stack.Length) return null; }
                fin = suffix[code]; stack[sp++] = fin;
                while (sp > 0) outp.WriteByte(stack[--sp]);
                if (outp.Length > MaxUnzipped) return null;
                if (free < (1 << maxBits)) { prefix[free] = old; suffix[free] = fin; free++; }
                old = inCode;
                if (free > maxCode && nBits < maxBits) { Align(); nBits++; maxCode = nBits == maxBits ? (1 << maxBits) : (1 << nBits) - 1; }
            }
            return outp.ToArray();
        }

        private ImportResult ParseOdb(Dictionary<string, byte[]> raw)
        {

            var files = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (k, v) in raw)
            {
                var name = k.Replace('\\', '/');
                byte[]? b = v;
                if (name.EndsWith(".z", StringComparison.OrdinalIgnoreCase)) { b = UnZ(v); name = name[..^2]; if (b == null) continue; }
                files[name] = DecodeText(b);
            }
            var compRx = new Regex(@"(^|/)steps/([^/]+)/layers/comp_\+_(top|bot)/components$", RegexOptions.IgnoreCase);
            var comps = files.Keys.Select(k => (k, m: compRx.Match(k))).Where(x => x.m.Success).ToList();
            if (comps.Count == 0)
                return Fail("odb", "This ODB++ job has no component layers (comp_+_top / comp_+_bot), so there are no parts to show.");

            var step = comps.GroupBy(x => x.m.Groups[2].Value, StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Sum(x => Regex.Matches(files[x.k], @"^CMP\s", RegexOptions.Multiline).Count)).First();
            string stepPath = step.First().k[..step.First().k.IndexOf("/layers/", StringComparison.OrdinalIgnoreCase)];
            string? Get(string rel) => files.TryGetValue(stepPath + "/" + rel, out var t) ? t : null;
            static double UnitMm(string t) => Regex.IsMatch(t, @"^\s*(UNITS\s*=\s*MM|U\s+MM)\b", RegexOptions.Multiline | RegexOptions.IgnoreCase) ? 1.0 : 25.4;
            static double N(string s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : double.NaN;

            var nets = new List<string>(); var pkgs = new List<string>();
            if (Get("eda/data") is string eda)
                foreach (var line in SplitLines(eda))
                {
                    if (line.StartsWith("NET ")) { var nm = line[4..].Split(';')[0].Trim(); nets.Add(nm == "$NONE$" ? "" : nm); }
                    else if (line.StartsWith("PKG ")) pkgs.Add(line[4..].Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "");
                }

            var parts = new List<RawPart>(); var notes = new List<string>();
            foreach (var (k, m) in step)
            {
                var t = files[k]; double u = UnitMm(t); bool bot = m.Groups[3].Value.Equals("bot", StringComparison.OrdinalIgnoreCase);
                RawPart? cur = null;
                foreach (var line in SplitLines(t))
                {
                    if (line.StartsWith("CMP "))
                    {
                        var f = line.Split(';')[0].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        if (f.Length < 7) { cur = null; continue; }
                        int pk = int.TryParse(f[1], out var pki) ? pki : -1;
                        cur = new RawPart { Ref = f[6], X = N(f[2]) * u, Y = N(f[3]) * u, Rot = double.IsNaN(N(f[4])) ? null : N(f[4]), Side = bot ? "Bottom" : "Top",
                                            PartNumber = f.Length > 7 ? Clip(f[7], 100) : null, Package = pk >= 0 && pk < pkgs.Count ? Clip(pkgs[pk], 100) : null };
                        parts.Add(cur);
                    }
                    else if (cur != null && line.StartsWith("PRP "))
                    {
                        var pm = Regex.Match(line, @"^PRP\s+(\S+)\s+'([^']*)'");
                        if (!pm.Success) continue;
                        var key = pm.Groups[1].Value.ToUpperInvariant(); var val = pm.Groups[2].Value.Trim();
                        if (val.Length == 0) continue;
                        if (key is "VALUE" or "VAL" or "COMP_VALUE") cur.Value = Clip(val, 100);
                        else if (key is "PART_NUMBER" or "PARTNUMBER" or "MPN" or "MANUFACTURER_PART_NUMBER" or "PN") cur.PartNumber = Clip(val, 100);
                    }
                    else if (cur != null && (line.StartsWith("TOP ") || line.StartsWith("BOT ")))
                    {
                        var f = line.Split(';')[0].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        if (f.Length < 7) continue;
                        int ni = int.TryParse(f[6], out var nn) ? nn : -1;
                        string net = ni >= 0 && ni < nets.Count ? nets[ni] : "";
                        string pin = f.Length > 8 ? f[8] : f[1];
                        cur.AddPad(N(f[2]) * u, N(f[3]) * u, 0, 0, pin, net);
                        if (net.Length > 0) cur.Pins.Add((pin, net));
                    }
                }
            }

            List<List<(double X, double Y)>>? loops = null;
            if (Get("profile") is string prof)
            {
                double u = UnitMm(prof); loops = new();
                List<(double X, double Y)>? lp = null; (double X, double Y) last = (0, 0);
                foreach (var line in SplitLines(prof))
                {
                    var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries); if (f.Length == 0) continue;
                    switch (f[0])
                    {
                        case "OB" when f.Length >= 3: lp = new() { (N(f[1]) * u, N(f[2]) * u) }; last = lp[0]; break;
                        case "OS" when f.Length >= 3 && lp != null: last = (N(f[1]) * u, N(f[2]) * u); lp.Add(last); break;
                        case "OC" when f.Length >= 6 && lp != null:
                        {
                            var e = (X: N(f[1]) * u, Y: N(f[2]) * u); var c = (X: N(f[3]) * u, Y: N(f[4]) * u); bool cw = f[5].StartsWith("Y", StringComparison.OrdinalIgnoreCase);
                            double r = Math.Sqrt((last.X - c.X) * (last.X - c.X) + (last.Y - c.Y) * (last.Y - c.Y));
                            double a0 = Math.Atan2(last.Y - c.Y, last.X - c.X), a1 = Math.Atan2(e.Y - c.Y, e.X - c.X);
                            double sweep = cw ? a0 - a1 : a1 - a0; if (sweep <= 1e-9) sweep += 2 * Math.PI;
                            int steps = Math.Max(2, (int)(sweep / (Math.PI / 18)));
                            for (int i = 1; i < steps; i++) { double a = a0 + (cw ? -1 : 1) * sweep * i / steps; lp.Add((c.X + r * Math.Cos(a), c.Y + r * Math.Sin(a))); }
                            lp.Add(e); last = e; break;
                        }
                        case "OE" when lp != null: if (lp.Count >= 3) loops.Add(lp); lp = null; break;
                    }
                }

                loops = loops.OrderByDescending(l => (l.Max(q => q.X) - l.Min(q => q.X)) * (l.Max(q => q.Y) - l.Min(q => q.Y))).ToList();
            }
            if (nets.Count == 0) notes.Add("The job has no net list (eda/data), so pins have no net names.");
            return Build("odb", "ODB++", parts, 1, yUp: true, null, notes, loops is { Count: > 0 } ? loops : null);
        }

        private static bool LooksGerber(string head) =>
            head.Contains("%FS", StringComparison.Ordinal) && (head.Contains("%MO", StringComparison.Ordinal) || head.Contains("G04", StringComparison.Ordinal));

        private ImportResult ParseGerbers(List<(string Name, string Text)> files)
        {
            var parts = new Dictionary<string, RawPart>(StringComparer.OrdinalIgnoreCase); var order = new List<RawPart>();
            var profile = new List<List<(double X, double Y)>>(); var notes = new List<string>();
            bool anyX3 = false, anyPads = false;
            RawPart PartOf(string r) { if (!parts.TryGetValue(r, out var p)) { p = new RawPart { Ref = r, X = double.NaN, Y = double.NaN }; parts[r] = p; order.Add(p); } return p; }

            foreach (var (name, text) in files)
            {

                var ff = Regex.Match(text, @"(?:%|G04 #@! )TF\.FileFunction,([^*%]*)");
                string fn = ff.Success ? ff.Groups[1].Value : "";
                string lname = name.ToLowerInvariant();
                bool isProfile = fn.StartsWith("Profile", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(lname, @"edge[._]cuts|\.gko$|\.gm1$|outline");
                bool isComp = fn.StartsWith("Component", StringComparison.OrdinalIgnoreCase);
                bool isCopper = fn.StartsWith("Copper", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(lname, @"[fb][._]cu\.|\.gtl$|\.gbl$");
                if (!isProfile && !isComp && !isCopper) continue;
                bool bottom = fn.Contains(",Bot", StringComparison.OrdinalIgnoreCase) || (fn.Length == 0 && Regex.IsMatch(lname, @"b[._]cu|\.gbl$"));
                bool inner = fn.Contains(",Inr", StringComparison.OrdinalIgnoreCase);
                if (isCopper && inner) continue;

                var fs = Regex.Match(text, @"%FS[LT]?[AI]?X(\d)(\d)Y(\d)(\d)\*%");
                int dx = fs.Success ? fs.Groups[2].Value[0] - '0' : 6, dy = fs.Success ? fs.Groups[4].Value[0] - '0' : 6;
                double unit = Regex.IsMatch(text, @"%MOIN\*%") ? 25.4 : 1.0;
                var aps = new Dictionary<int, (double Hx, double Hy)>();
                foreach (Match a in Regex.Matches(text, @"%ADD(\d+)([A-Za-z_][\w.]*),([^*]*)\*%"))
                {
                    var dims = a.Groups[3].Value.Split('X').Select(s => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v * unit : 0).ToArray();
                    double w = dims.Length > 0 ? dims[0] : 0, h = dims.Length > 1 && a.Groups[2].Value is "R" or "O" ? dims[1] : w;
                    aps[int.Parse(a.Groups[1].Value)] = (w / 2, h / 2);
                }
                var attrs = new Dictionary<string, string>(StringComparer.Ordinal);
                double x = 0, y = 0; int ap = -1; bool region = false; var regionPts = new List<(double X, double Y)>();
                List<(double X, double Y)>? piece = null;
                double Coord(string s, int dec) => long.TryParse(s, out var v) ? v / Math.Pow(10, dec) * unit : double.NaN;

                foreach (Match cmd in Regex.Matches(text, @"%[^%]*%|[^*%]+\*"))
                {
                    var c = cmd.Value.Trim().Trim('%').TrimEnd('*').Trim();
                    if (c.StartsWith("G04 #@! ")) c = c[8..];
                    if (c.StartsWith("TO."))
                    {
                        var kv = c[3..].Split(',', 2); attrs[kv[0]] = kv.Length > 1 ? kv[1] : ""; continue;
                    }
                    if (c.StartsWith("TD")) { var k = c.Length > 3 ? c[3..] : ""; if (k.Length == 0) attrs.Clear(); else attrs.Remove(k); continue; }
                    if (c.StartsWith("G36")) { region = true; regionPts.Clear(); continue; }
                    if (c.StartsWith("G37"))
                    {
                        region = false;
                        if (isCopper && attrs.TryGetValue("P", out var rp) && regionPts.Count >= 3)
                        {
                            double x0 = regionPts.Min(q => q.X), x1 = regionPts.Max(q => q.X), y0 = regionPts.Min(q => q.Y), y1 = regionPts.Max(q => q.Y);
                            AddPinPad(rp, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2);
                        }
                        continue;
                    }
                    if (c.StartsWith("G01") || c.StartsWith("G02") || c.StartsWith("G03") || c.StartsWith("G75") || c.StartsWith("G74")) c = c.Length > 3 ? c[3..] : "";
                    var dsel = Regex.Match(c, @"^D(\d{2,})$");
                    if (dsel.Success && int.Parse(dsel.Groups[1].Value) >= 10) { ap = int.Parse(dsel.Groups[1].Value); continue; }
                    var mv = Regex.Match(c, @"^(?:X([+-]?\d+))?(?:Y([+-]?\d+))?(?:I[+-]?\d+)?(?:J[+-]?\d+)?(D0?[123])?$");
                    if (!mv.Success || (mv.Groups[1].Length == 0 && mv.Groups[2].Length == 0 && mv.Groups[3].Length == 0)) continue;
                    double nx = mv.Groups[1].Success ? Coord(mv.Groups[1].Value, dx) : x, ny = mv.Groups[2].Success ? Coord(mv.Groups[2].Value, dy) : y;
                    var op = mv.Groups[3].Value.Replace("D0", "D");
                    if (op == "D3")
                    {
                        var (hx, hy) = aps.TryGetValue(ap, out var a) ? a : (0, 0);
                        if (isComp && attrs.TryGetValue("C", out var cref) && !attrs.ContainsKey("P"))
                        {
                            anyX3 = true; var p = PartOf(cref.Trim());
                            p.X = nx; p.Y = ny; p.Side = bottom ? "Bottom" : "Top";
                            if (attrs.TryGetValue("CRot", out var rot) && double.TryParse(rot, NumberStyles.Float, CultureInfo.InvariantCulture, out var rv)) p.Rot = rv;
                            if (attrs.TryGetValue("CVal", out var val)) p.Value = Clip(val, 100);
                            if (attrs.TryGetValue("CFtp", out var ftp)) p.Package = Clip(ftp, 100);
                            if (attrs.TryGetValue("CMPN", out var mpn)) p.PartNumber = Clip(mpn, 100);
                        }
                        else if (isCopper && attrs.TryGetValue("P", out var pp)) AddPinPad(pp, nx, ny, hx, hy);
                    }
                    else if (op == "D1" || (op == "" && region))
                    {
                        if (region) { if (regionPts.Count == 0) regionPts.Add((x, y)); regionPts.Add((nx, ny)); }
                        else if (isProfile) { piece ??= new() { (x, y) }; piece.Add((nx, ny)); }
                    }
                    else if (op == "D2")
                    {
                        if (region) { regionPts.Clear(); regionPts.Add((nx, ny)); }
                        if (piece != null) { profile.Add(piece); piece = null; }
                    }
                    x = nx; y = ny;
                }
                if (piece != null) profile.Add(piece);

                void AddPinPad(string pAttr, double px, double py, double hx, double hy)
                {
                    var f = pAttr.Split(','); if (f.Length < 2 || f[0].Trim().Length == 0) return;
                    anyPads = true;
                    var p = PartOf(f[0].Trim()); string pin = f[1].Trim();
                    string net = attrs.TryGetValue("N", out var nn) ? nn.Split(',')[0].Trim() : "";
                    if (net == "N/C") net = "";
                    if (bottom) p.BottomVotes++; else p.TopVotes++;
                    p.AddPad(px, py, hx, hy, pin, net);
                    if (net.Length > 0 && !p.Pins.Any(q => q.Pin == pin)) p.Pins.Add((pin, net));
                }
            }
            if (order.Count == 0)
                return Fail("gerber", "These Gerber files have no part information in them. Export them again with the netlist attributes (Gerber X2) " +
                    "or a component layer (Gerber X3) — or upload the design file, a pick-and-place file or an IPC-D-356 netlist instead.");
            foreach (var p in order)
            {
                if (double.IsNaN(p.X) && p.HasBox) { p.X = (p.MinX + p.MaxX) / 2; p.Y = (p.MinY + p.MaxY) / 2; }
                p.Side ??= p.BottomVotes > p.TopVotes ? "Bottom" : "Top";
            }
            if (!anyPads) notes.Add("The Gerbers have a component layer but no pad attributes on the copper, so pins and nets aren't shown.");
            if (!anyX3) notes.Add("No component layer (Gerber X3): each part's place is the middle of its pads, and values and part numbers aren't known.");
            var loops = profile.Count > 0 ? ChainLoops(profile, 0.05) : null;
            loops = loops?.Where(l => l.Count >= 3).OrderByDescending(l => (l.Max(q => q.X) - l.Min(q => q.X)) * (l.Max(q => q.Y) - l.Min(q => q.Y))).ToList();
            return Build("gerber-x2", anyX3 ? "Gerber X3" : "Gerber X2", order, 1, yUp: true, null, notes, loops is { Count: > 0 } ? loops : null);
        }

        private ImportResult? TryGerberSet(IEnumerable<(string Name, Func<byte[]> Read, long Length)> entries)
        {
            var list = new List<(string, string)>();
            foreach (var (name, read, len) in entries)
            {
                if (len <= 0 || len > MaxUnzipped || list.Count > 60) continue;
                var ext = Path.GetExtension(name).ToLowerInvariant();
                if (!(ext is ".gbr" or ".ger" or ".gtl" or ".gbl" or ".gko" or ".gm1" or ".gto" or ".gbo" or ".gtp" or ".gbp" or ".gts" or ".gbs" or ".pho" or ".art" or ".x2")) continue;
                var t = DecodeText(read());
                if (LooksGerber(t.Length > 4000 ? t[..4000] : t)) list.Add((name, t));
            }
            if (list.Count == 0) return null;
            if (!list.Any(f => f.Item2.Contains("TO.P,", StringComparison.Ordinal) || f.Item2.Contains("TO.C,", StringComparison.Ordinal)))
                return Fail("gerber", "These Gerber files have no part information in them (they're plain Gerber, without X2 netlist attributes or an X3 component layer). " +
                    "Export them again with those turned on — or upload the design file, a pick-and-place file or an IPC-D-356 netlist instead.");
            return ParseGerbers(list);
        }
    }
}
