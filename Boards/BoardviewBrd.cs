using System.Globalization;
using System.Text.RegularExpressions;

namespace RepairBench.Boards
{
    public partial class BoardViewImportService
    {
        private sealed class BvPart
        {
            public string Name = "";
            public int Side;
            public double? X1, Y1, X2, Y2;
            public readonly List<(double X, double Y, int Net)> Pins = new();
        }

        private ImportResult? TryBoardviewText(string t)
        {
            var head = t.Length > 3000 ? t[..3000] : t;
            if (Regex.IsMatch(head, @"^\s*(str_length|var_data)\s*:", RegexOptions.Multiline | RegexOptions.IgnoreCase)
                || (Regex.IsMatch(t, @"^\s*Format\s*:", RegexOptions.Multiline) && Regex.IsMatch(t, @"^\s*Parts\s*:", RegexOptions.Multiline) && Regex.IsMatch(t, @"^\s*Pins\s*:", RegexOptions.Multiline)))
                return ParseBrdTestLink(t);
            if (Regex.IsMatch(head, @"^\s*BRDOUT\s*:", RegexOptions.Multiline) && Regex.IsMatch(t, @"^\s*PARTS\s*:", RegexOptions.Multiline)
                && Regex.IsMatch(t, @"^\s*PINS\s*:", RegexOptions.Multiline) && Regex.IsMatch(t, @"^\s*NETS\s*:", RegexOptions.Multiline))
                return ParseBrd2(t);
            return null;
        }

        private static double Hyp(double a, double b) => Math.Sqrt(a * a + b * b);
        private static string[] Tok(string line) => line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        private static bool Int(string s, out int v) => int.TryParse(s, NumberStyles.Integer, Inv, out v);
        private static bool Dbl(string s, out double v) => double.TryParse(s, NumberStyles.Float, Inv, out v);

        private ImportResult ParseBrdTestLink(string t)
        {
            var outline = new List<(double X, double Y)>();
            var parts = new List<BvPart>();
            var pins = new List<(double X, double Y, int Probe, int Part)>();
            var ends = new List<int>();
            var nailNet = new Dictionary<int, string>();
            string sec = "";
            foreach (var raw in SplitLines(t))
            {
                var line = raw.Trim();
                if (line.Length == 0) continue;
                var m = Regex.Match(line, @"^([A-Za-z_]+)\s*:\s*(.*)$");
                if (m.Success && !Dbl(m.Groups[1].Value, out _)) { sec = m.Groups[1].Value.ToLowerInvariant(); continue; }
                var k = Tok(line);
                switch (sec)
                {
                    case "format":
                        if (k.Length >= 2 && Dbl(k[0], out var ox) && Dbl(k[1], out var oy)) outline.Add((ox, oy));
                        break;
                    case "parts":

                        if (k.Length >= 3 && Int(k[^1], out var endPin))
                        {
                            ends.Add(endPin);
                            Int(k[^2], out var type);

                            parts.Add(new BvPart { Name = string.Join(" ", k[..^2]), Side = (type & 0x8) != 0 || type == 2 ? 1 : 0 });
                        }
                        break;
                    case "pins":
                        if (k.Length >= 3 && Dbl(k[0], out var px) && Dbl(k[1], out var py) && Int(k[2], out var probe))
                            pins.Add((px, py, probe, k.Length >= 4 && Int(k[3], out var part) ? part : -1));
                        break;
                    case "nails":

                        if (k.Length >= 2 && Int(k[0], out var np))
                        {
                            var name = k.Skip(1).FirstOrDefault(x => !Dbl(x, out _));
                            if (name != null) nailNet[np] = name;
                        }
                        break;
                }
            }
            if (parts.Count == 0 || pins.Count == 0)
                return Fail("brd", "This looks like a BRD boardview file, but no parts or pins were found in it.");

            var owner = ChoosePinOwners(pins, ends, parts.Count, out var how);
            var nets = new List<string>(); var netIdx = new Dictionary<string, int>(StringComparer.Ordinal);
            int NetOf(int probe)
            {
                if (probe <= 0) return -1;
                var name = nailNet.TryGetValue(probe, out var n) ? n : "Net " + probe.ToString(Inv);
                if (!netIdx.TryGetValue(name, out var i)) { i = nets.Count; nets.Add(name); netIdx[name] = i; }
                return i;
            }
            for (int j = 0; j < pins.Count; j++)
            {
                int i = owner[j];
                if (i < 0 || i >= parts.Count) continue;
                parts[i].Pins.Add((pins[j].X, pins[j].Y, NetOf(pins[j].Probe)));
            }
            var r = BuildBoardview("brd", "BRD boardview", parts, outline, nets, nailNet.Count == 0 ? "The file has no test-point (nail) list, so nets are numbered rather than named." : null);
            if (how != null && r.Success) r.Warnings.Add(how);
            return r;
        }

        private static int[] ChoosePinOwners(List<(double X, double Y, int Probe, int Part)> pins, List<int> ends, int partCount, out string? how, string preferred = "part column")
        {
            var cands = new List<(string Name, int[] Owner)>();
            int[] ByColumn(Func<(double X, double Y, int Probe, int Part), int> col, int off)
                => pins.Select(p => { int i = col(p) - off; return i >= 0 && i < partCount ? i : -1; }).ToArray();
            cands.Add(("part column", ByColumn(p => p.Part, 1)));
            cands.Add(("part column (from 0)", ByColumn(p => p.Part, 0)));
            if (ends.Count == partCount && ends.Count > 0)
            {

                {
                    var o = Enumerable.Repeat(-1, pins.Count).ToArray();
                    int off = ends.Min() >= 1 ? 1 : 0; bool ok = true;
                    for (int i = 0; i < ends.Count && ok; i++)
                    {
                        int from = ends[i] - off, to = i + 1 < ends.Count ? ends[i + 1] - off : pins.Count;
                        if (to < from) { ok = false; break; }
                        for (int j = Math.Max(0, from); j < Math.Min(to, pins.Count); j++) o[j] = i;
                    }
                    if (ok) cands.Add(("first-pin list", o));
                }

                foreach (int shift in new[] { 0, 1 })
                {
                    var o = Enumerable.Repeat(-1, pins.Count).ToArray();
                    int start = 0; bool ok = true;
                    for (int i = 0; i < ends.Count && ok; i++)
                    {
                        int end = Math.Min(pins.Count, ends[i] - shift);
                        if (end < start) { ok = false; break; }
                        for (int j = start; j < end; j++) o[j] = i;
                        start = end;
                    }
                    if (ok) cands.Add((shift == 0 ? "end-of-pins list" : "end-of-pins list (exclusive)", o));
                }
            }
            double diag = 1;
            if (pins.Count > 1) diag = Math.Max(1, Hyp(pins.Max(p => p.X) - pins.Min(p => p.X), pins.Max(p => p.Y) - pins.Min(p => p.Y)));

            (double Spread, int Parts) Score(int[] o)
            {
                var spreads = new List<double>();
                foreach (var g in Enumerable.Range(0, pins.Count).Where(j => o[j] >= 0).GroupBy(j => o[j]))
                {
                    double x0 = double.MaxValue, x1 = double.MinValue, y0 = double.MaxValue, y1 = double.MinValue;
                    foreach (var j in g) { x0 = Math.Min(x0, pins[j].X); x1 = Math.Max(x1, pins[j].X); y0 = Math.Min(y0, pins[j].Y); y1 = Math.Max(y1, pins[j].Y); }
                    spreads.Add(Hyp(x1 - x0, y1 - y0) / diag);
                }
                if (spreads.Count == 0) return (double.MaxValue, 0);
                spreads.Sort();
                return (spreads[(int)(spreads.Count * 0.75)], spreads.Count);
            }
            var scored = cands.Select(c => (c.Name, c.Owner, S: Score(c.Owner))).ToList();
            int most = scored.Max(c => c.S.Parts);

            var best = scored.Where(c => c.S.Parts >= most * 0.9).OrderBy(c => c.S.Spread).First();
            how = best.Name == "part column" || best.Name == preferred ? null
                : $"This file's pins were matched to their parts using its {best.Name} (that kept each part's pins together).";
            if (best.S.Spread > 0.08)
                how = (how == null ? "" : how + " ") + "Many parts' pins are spread far apart, so this file may not be laid out the way the viewer expects: check the parts look the right size.";
            return best.Owner;
        }

        private ImportResult ParseBrd2(string t)
        {
            var outline = new List<(double X, double Y)>();
            var netNames = new Dictionary<int, string>();
            var rawParts = new List<(string Name, double X1, double Y1, double X2, double Y2, int First, int Side)>();
            var pins = new List<(double X, double Y, int Net, int Side)>();
            string sec = "";
            foreach (var raw in SplitLines(t))
            {
                var line = raw.Trim();
                if (line.Length == 0) continue;
                var m = Regex.Match(line, @"^(BRDOUT|NETS|PARTS|PINS|NAILS)\s*:", RegexOptions.IgnoreCase);
                if (m.Success) { sec = m.Groups[1].Value.ToUpperInvariant(); continue; }
                var k = Tok(line);
                switch (sec)
                {
                    case "BRDOUT":
                        if (k.Length >= 2 && Dbl(k[0], out var ox) && Dbl(k[1], out var oy)) outline.Add((ox, oy));
                        break;
                    case "NETS":
                        if (k.Length >= 2 && Int(k[0], out var nid)) netNames[nid] = string.Join(" ", k[1..]);
                        break;
                    case "PARTS":
                        if (k.Length >= 7 && Dbl(k[^6], out var x1) && Dbl(k[^5], out var y1) && Dbl(k[^4], out var x2) && Dbl(k[^3], out var y2)
                            && Int(k[^2], out var first) && Int(k[^1], out var side))
                            rawParts.Add((string.Join(" ", k[..^6]), x1, y1, x2, y2, first, side));
                        break;
                    case "PINS":
                        if (k.Length >= 3 && Dbl(k[0], out var px) && Dbl(k[1], out var py) && Int(k[2], out var net))
                            pins.Add((px, py, net, k.Length >= 4 && Int(k[3], out var ps) ? ps : 0));
                        break;
                }
            }
            if (rawParts.Count == 0) return Fail("brd2", "This looks like a BRD2 boardview file, but no parts were found in it.");

            var owner = ChoosePinOwners(pins.Select(p => (p.X, p.Y, 0, -1)).ToList(), rawParts.Select(p => p.First).ToList(), rawParts.Count, out var how, "first-pin list");
            var nets = new List<string>(); var netIdx = new Dictionary<int, int>();
            int NetOf(int id)
            {
                if (id <= 0 && !netNames.ContainsKey(id)) return -1;
                if (netIdx.TryGetValue(id, out var i)) return i;
                i = nets.Count; nets.Add(netNames.TryGetValue(id, out var n) ? n : "Net " + id.ToString(Inv)); netIdx[id] = i;
                return i;
            }
            var parts = new List<BvPart>();
            for (int i = 0; i < rawParts.Count; i++)
            {
                var r = rawParts[i];
                var bp = new BvPart { Name = r.Name, Side = r.Side == 2 ? 1 : 0, X1 = Math.Min(r.X1, r.X2), Y1 = Math.Min(r.Y1, r.Y2), X2 = Math.Max(r.X1, r.X2), Y2 = Math.Max(r.Y1, r.Y2) };
                parts.Add(bp);
            }
            for (int j = 0; j < pins.Count; j++) if (owner[j] >= 0) parts[owner[j]].Pins.Add((pins[j].X, pins[j].Y, NetOf(pins[j].Net)));

            foreach (var bp in parts.Where(b => b.Pins.Count > 0 && b.X1 != null))
            {
                double m = Math.Max(2, Math.Max(bp.X2!.Value - bp.X1!.Value, bp.Y2!.Value - bp.Y1!.Value) * 0.25);
                if (bp.Pins.Any(q => q.X < bp.X1 - m || q.X > bp.X2 + m || q.Y < bp.Y1 - m || q.Y > bp.Y2 + m)) bp.X1 = bp.Y1 = bp.X2 = bp.Y2 = null;
            }
            var res = BuildBoardview("brd2", "BRD2 boardview", parts, outline, nets, null);
            if (how != null && how.Contains("spread") && res.Success) res.Warnings.Add(how[how.IndexOf("Many", StringComparison.Ordinal)..]);
            return res;
        }

        private ImportResult BuildBoardview(string format, string formatName, List<BvPart> parts, List<(double X, double Y)> outlinePts, List<string> nets, string? note)
        {
            var r = new ImportResult { Format = format, FormatName = formatName, TopViewCoordinates = true, Nets = nets };
            if (note != null) r.Warnings.Add(note);

            var loops = new List<List<(double X, double Y)>>();
            var cur = new List<(double X, double Y)>();
            double diag = 1;
            if (outlinePts.Count > 0)
            {
                diag = Math.Max(1, Hyp(outlinePts.Max(p => p.X) - outlinePts.Min(p => p.X), outlinePts.Max(p => p.Y) - outlinePts.Min(p => p.Y)));

                double lx0 = 0, lx1 = 0, ly0 = 0, ly1 = 0;
                for (int i = 0; i < outlinePts.Count; i++)
                {
                    var p = outlinePts[i];
                    if (cur.Count == 0) { lx0 = lx1 = p.X; ly0 = ly1 = p.Y; }
                    lx0 = Math.Min(lx0, p.X); lx1 = Math.Max(lx1, p.X); ly0 = Math.Min(ly0, p.Y); ly1 = Math.Max(ly1, p.Y);
                    cur.Add(p);
                    if (cur.Distinct().Count() < 4) continue;
                    double d = Hyp(p.X - cur[0].X, p.Y - cur[0].Y);
                    if (d > Math.Max(diag * 0.002, Hyp(lx1 - lx0, ly1 - ly0) * 0.04)) continue;
                    double next = i + 1 < outlinePts.Count ? Hyp(outlinePts[i + 1].X - cur[0].X, outlinePts[i + 1].Y - cur[0].Y) : double.MaxValue;
                    if (next > d) { loops.Add(cur); cur = new(); }
                }
                if (cur.Count >= 3) loops.Add(cur);
            }
            static (double x0, double y0, double x1, double y1) Box(IEnumerable<(double X, double Y)> pts)
            { var l = pts.ToList(); return (l.Min(p => p.X), l.Min(p => p.Y), l.Max(p => p.X), l.Max(p => p.Y)); }
            static double Area((double x0, double y0, double x1, double y1) b) => Math.Max(0, b.x1 - b.x0) * Math.Max(0, b.y1 - b.y0);

            var withPins = parts.Where(p => p.Pins.Count > 0 || p.X1 != null).ToList();
            (double x0, double y0, double x1, double y1)? topFrame = null, botFrame = null;
            List<List<(double X, double Y)>>? topPolys = null, botPolys = null;
            if (loops.Count >= 2)
            {
                var big = loops.Select(l => (l, b: Box(l))).OrderByDescending(x => Area(x.b)).Take(2).ToList();
                var a = big[0].b; var b = big[1].b;
                bool apart = a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;
                double ratio = Math.Min(Area(a), Area(b)) / Math.Max(1e-9, Math.Max(Area(a), Area(b)));
                if (apart && ratio > 0.6)
                {

                    bool horizontal = a.x1 <= b.x0 || b.x1 <= a.x0;
                    var first = horizontal ? (a.x0 < b.x0 ? big[0] : big[1]) : (a.y0 > b.y0 ? big[0] : big[1]);
                    var second = ReferenceEquals(first.l, big[0].l) ? big[1] : big[0];
                    topPolys = new() { first.l }; botPolys = new() { second.l }; topFrame = first.b; botFrame = second.b;

                    foreach (var l in loops.Where(l => !ReferenceEquals(l, first.l) && !ReferenceEquals(l, second.l)))
                    {
                        var lb = Box(l);
                        if (Inside(lb, first.b)) topPolys.Add(l); else if (Inside(lb, second.b)) botPolys.Add(l);
                    }
                    int moved = 0;
                    foreach (var p in withPins)
                    {
                        var (cx, cy) = Centre(p);
                        bool inBottom = cx >= botFrame.Value.x0 && cx <= botFrame.Value.x1 && cy >= botFrame.Value.y0 && cy <= botFrame.Value.y1;
                        int side = inBottom ? 1 : 0;
                        if (side != p.Side) moved++;
                        p.Side = side;
                    }
                    r.TopViewCoordinates = false;
                    r.Warnings.Add("The file draws the back of the board beside the front: parts on the second outline were put on the back side" +
                                   (moved > 0 ? $" ({moved} part{(moved == 1 ? "" : "s")} moved there)" : "") + ", already as seen from the back.");
                }
            }

            if (topPolys == null && outlinePts.Count >= 8 && withPins.Count >= 8 && withPins.Select(p => p.Side).Distinct().Count() == 1)
            {
                foreach (bool alongX in new[] { true, false })
                {
                    var split = MirrorSplit(withPins, outlinePts, loops, alongX);
                    if (split == null) continue;
                    double sp = split.Value;
                    bool First((double X, double Y) q) => alongX ? q.X < sp : q.Y > sp;
                    topPolys = new(); botPolys = new();
                    foreach (var l in loops.Count > 0 ? loops : new() { outlinePts })
                    {

                        var a = ClipHalf(l, alongX, sp, true); var b = ClipHalf(l, alongX, sp, false);
                        if (a.Count >= 3) topPolys.Add(a);
                        if (b.Count >= 3) botPolys.Add(b);
                    }
                    if (topPolys.Count == 0 || botPolys.Count == 0) { topPolys = botPolys = null; continue; }
                    topFrame = Box(topPolys.SelectMany(x => x)); botFrame = Box(botPolys.SelectMany(x => x));
                    int moved = 0;
                    foreach (var p in withPins) { int side = First(Centre(p)) ? 0 : 1; if (side != p.Side) moved++; p.Side = side; }
                    r.TopViewCoordinates = false;
                    r.Warnings.Add("The file draws the back of the board beside the front: parts on the second half were put on the back side" +
                                   (moved > 0 ? $" ({moved} part{(moved == 1 ? "" : "s")} moved there)" : "") + ", already as seen from the back.");
                    break;
                }
            }

            var all = withPins.SelectMany(p => p.Pins.Select(q => (q.X, q.Y)).Concat(p.X1 != null ? new[] { (p.X1.Value, p.Y1!.Value), (p.X2!.Value, p.Y2!.Value) } : Array.Empty<(double, double)>())).ToList();
            if (all.Count == 0) return Fail(format, $"This looks like a {formatName} file, but no parts with pins were found in it.");
            var whole = outlinePts.Count >= 3 ? Box(outlinePts) : Box(all);
            if (outlinePts.Count < 3) r.Warnings.Add("The file has no board outline, so the edges of the parts were taken as the board's edges.");
            var frames = new Dictionary<int, (double x0, double y0, double x1, double y1)> { [0] = topFrame ?? whole, [1] = botFrame ?? whole };

            Func<double, double, (double X, double Y)> Fit(int side)
            {
                var f = frames[side];
                double w = Math.Max(f.x1 - f.x0, 1e-9), h = Math.Max(f.y1 - f.y0, 1e-9), s = 960.0 / Math.Max(w, h);
                double cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
                return (x, y) => (500 + (x - cx) * s, 500 - (y - cy) * s);
            }
            var fit = new Dictionary<int, Func<double, double, (double X, double Y)>> { [0] = Fit(0), [1] = Fit(1) };
            double Scale(int side) { var f = frames[side]; return 960.0 / Math.Max(Math.Max(f.x1 - f.x0, f.y1 - f.y0), 1e-9); }

            var est = EstimateUnitsPerMm(withPins);
            if (est != null)
            {
                double upm = est.Value.UnitsPerMm;
                var fw = frames[0].x1 - frames[0].x0; var fh = frames[0].y1 - frames[0].y0;
                double wmm = fw / upm, hmm = fh / upm;
                if (Math.Max(wmm, hmm) >= 15 && Math.Max(wmm, hmm) <= 700)
                {
                    foreach (var sd in new[] { 0, 1 }) r.MmPerUnit[sd.ToString()] = Math.Round(1.0 / (upm * Scale(sd)), 6);
                    r.MmFrom = est.Value.From; r.MmRough = est.Value.Rough;
                    r.SizeMm = $"{Math.Round(Math.Max(wmm, hmm)):0} x {Math.Round(Math.Min(wmm, hmm)):0} mm";
                }
            }

            List<List<double[]>> Poly(IEnumerable<List<(double X, double Y)>> ls, int side) =>
                ls.Select(l => l.Select(p => { var q = fit[side](p.X, p.Y); return new[] { Math.Round(q.X, 1), Math.Round(q.Y, 1) }; }).ToList()).ToList();
            if (topPolys != null) { r.Outline["0"] = Poly(topPolys, 0); r.Outline["1"] = Poly(botPolys!, 1); }
            else if (loops.Count > 0) { r.Outline["0"] = Poly(loops, 0); r.Outline["1"] = Poly(loops, 1); }

            var counts = parts.GroupBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);

            var allPins = new Dictionary<int, List<(double X, double Y)>>();
            foreach (var p in withPins) { int sd = p.Side == 1 ? 1 : 0; if (!allPins.TryGetValue(sd, out var l)) allPins[sd] = l = new(); l.AddRange(p.Pins.Select(q => fit[sd](q.X, q.Y))); }
            var pinGrid = allPins.ToDictionary(kv => kv.Key, kv => new PointGrid(kv.Value, 8));
            foreach (var p in withPins)
            {
                int side = p.Side == 1 ? 1 : 0;
                var pts = p.Pins.Select(q => fit[side](q.X, q.Y)).ToList();
                if (pts.Count == 0 && p.X1 != null) { var a0 = fit[side](p.X1.Value, p.Y1!.Value); var b0 = fit[side](p.X2!.Value, p.Y2!.Value); pts = new() { a0, b0 }; }
                double pitch = pts.Count >= 2 ? NearestPitch(pts) : pinGrid.TryGetValue(side, out var gr) ? gr.Nearest(pts[0], 30) : 6;

                double padR = pts.Count >= 2 ? Math.Max(0.6, Math.Min(6, pitch * 0.35)) : Math.Max(0.6, Math.Min(2.5, pitch * 0.4));
                var (ang, cx2, cy2, lw, lh) = MinBox(pts);
                if (p.X1 != null && p.Pins.Count > 0)
                {

                    var a = fit[side](p.X1.Value, p.Y1!.Value); var b = fit[side](p.X2!.Value, p.Y2!.Value);
                    double bw = Math.Abs(a.X - b.X), bh = Math.Abs(a.Y - b.Y);
                    if (Math.Abs(ang) < 0.5 && bw >= lw && bh >= lh) { lw = bw; lh = bh; cx2 = (a.X + b.X) / 2; cy2 = (a.Y + b.Y) / 2; }
                }
                double w = Math.Max(lw + padR * 2, padR * 2.4), h = Math.Max(lh + padR * 2, padR * 2.4);
                double rad = ang * Math.PI / 180, cs = Math.Cos(rad), sn = Math.Sin(rad);
                var pc = new ParsedComponent
                {
                    RefDesignator = Clip(p.Name.Trim(), 40) ?? "?",
                    ComponentType = GuessType(p.Name),
                    Side = side == 1 ? "Bottom" : "Top",
                    PositionX = Clamp01(cx2 / 1000), PositionY = Clamp01(cy2 / 1000),
                    Width = Math.Clamp(w / 1000, 0.0008, 0.6), Height = Math.Clamp(h / 1000, 0.0008, 0.6),
                    Rotation = Math.Abs(ang) < 0.05 ? null : Math.Round(ang, 2),
                    Package = counts.TryGetValue(p.Name, out var n) && n >= 3 && !Regex.IsMatch(p.Name, @"^[A-Za-z]{1,3}\d+$") ? Clip(p.Name, 100) : null,
                };
                for (int i = 0; i < p.Pins.Count; i++)
                {

                    double dx = pts[i].X - cx2, dy = pts[i].Y - cy2;
                    double lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
                    pc.Pads.Add(new[] { Math.Round(lx / w, 4), Math.Round(ly / h, 4), p.Pins[i].Net });
                    if (p.Pins[i].Net >= 0 && p.Pins[i].Net < nets.Count) pc.PinNets.Add($"{i + 1} {nets[p.Pins[i].Net]}");
                }
                pc.NetName = Clip(PrimaryNet(p.Pins.Where(q => q.Net >= 0 && q.Net < nets.Count).Select(q => (Pin: "", Net: nets[q.Net])).ToList()), 80);
                r.Components.Add(pc);
                if (r.Components.Count >= MaxParts) { r.Warnings.Add($"Only the first {MaxParts} parts were kept."); break; }
            }
            r.Success = r.Components.Count > 0;
            int bottom = r.Components.Count(c => c.Side == "Bottom"), padCount = r.Components.Sum(c => c.Pads.Count);
            r.Warnings.Insert(0, $"Read {r.Components.Count} parts ({r.Components.Count - bottom} front, {bottom} back), {padCount} pins on {nets.Count} nets" +
                                 (r.Outline.Count > 0 ? ", and the board's outline" : "") + $" from this {formatName} file.");
            var generic = counts.Where(kv => kv.Value >= 5).OrderByDescending(kv => kv.Value).Take(3).ToList();
            if (generic.Count > 0)
                r.Warnings.Add("Some part names repeat a lot (" + string.Join(", ", generic.Select(g => $"{g.Key} ×{g.Value}")) +
                               ") — this file names parts by footprint rather than reference (R12, C340…).");
            return r;

            static bool Inside((double x0, double y0, double x1, double y1) a, (double x0, double y0, double x1, double y1) b)
            { double m = Math.Max(b.x1 - b.x0, b.y1 - b.y0) * 0.01; return a.x0 >= b.x0 - m && a.x1 <= b.x1 + m && a.y0 >= b.y0 - m && a.y1 <= b.y1 + m; }

            static (double X, double Y) Centre(BvPart p) => p.Pins.Count > 0
                ? ((p.Pins.Min(q => q.X) + p.Pins.Max(q => q.X)) / 2, (p.Pins.Min(q => q.Y) + p.Pins.Max(q => q.Y)) / 2)
                : ((p.X1!.Value + p.X2!.Value) / 2, (p.Y1!.Value + p.Y2!.Value) / 2);
        }

        private static double? MirrorSplit(List<BvPart> parts, List<(double X, double Y)> outline, List<List<(double X, double Y)>> loops, bool alongX)
        {
            double A((double X, double Y) q) => alongX ? q.X : q.Y;
            double B((double X, double Y) q) => alongX ? q.Y : q.X;
            double lo = outline.Min(A), hi = outline.Max(A), span = hi - lo, blo = outline.Min(B), bhi = outline.Max(B);
            if (span <= 0 || bhi <= blo) return null;
            double cell = Math.Max(span, bhi - blo) * 0.012;
            var grid = new HashSet<(long, long)>();
            foreach (var q in outline) grid.Add(((long)Math.Floor(A(q) / cell), (long)Math.Floor(B(q) / cell)));
            int Hits(double c)
            {
                int h = 0;
                foreach (var q in outline)
                {
                    long ma = (long)Math.Floor((2 * c - A(q)) / cell), mb = (long)Math.Floor(B(q) / cell);
                    bool near = false;
                    for (long da = -1; da <= 1 && !near; da++) for (long db = -1; db <= 1 && !near; db++) near = grid.Contains((ma + da, mb + db));
                    if (near) h++;
                }
                return h;
            }
            double at = 0; int best = -1;
            for (int f = 70; f <= 130; f++) { double c = lo + span * f / 200.0; int h = Hits(c); if (h > best) { best = h; at = c; } }
            if (best < outline.Count * 0.85) return null;

            var polys = loops.Count > 0 ? loops : new List<List<(double X, double Y)>> { outline };
            int inside = 0, samples = 0;
            for (int k = 1; k <= 9; k++)
            {
                double b = blo + (bhi - blo) * k / 10.0;
                var pt = alongX ? (at, b) : (b, at);
                bool inPoly = false;
                foreach (var poly in polys)
                    for (int a = 0, z = poly.Count - 1; a < poly.Count; z = a++)
                        if ((poly[a].Y > pt.Item2) != (poly[z].Y > pt.Item2) &&
                            pt.Item1 < (poly[z].X - poly[a].X) * (pt.Item2 - poly[a].Y) / (poly[z].Y - poly[a].Y) + poly[a].X) inPoly = !inPoly;
                samples++; if (inPoly) inside++;
            }
            if (inside > samples * 0.34) return null;
            int first = parts.Count(p => (p.Pins.Count > 0 ? A((p.Pins.Average(q => q.X), p.Pins.Average(q => q.Y))) : A(((p.X1!.Value + p.X2!.Value) / 2, (p.Y1!.Value + p.Y2!.Value) / 2))) < at);
            if (first < parts.Count * 0.1 || first > parts.Count * 0.9) return null;
            return at;
        }

        private static readonly Dictionary<string, double> ChipPitchMm = new(StringComparer.OrdinalIgnoreCase)
        { ["01005"] = 0.4, ["0201"] = 0.55, ["0402"] = 0.95, ["0603"] = 1.55, ["0805"] = 1.95, ["1206"] = 3.1, ["1210"] = 3.1 };

        private static (double UnitsPerMm, string From, bool Rough)? EstimateUnitsPerMm(List<BvPart> parts)
        {
            var two = parts.Where(p => p.Pins.Count == 2).Select(p => (Name: p.Name.Trim(), D: Hyp(p.Pins[0].X - p.Pins[1].X, p.Pins[0].Y - p.Pins[1].Y))).Where(x => x.D > 0).ToList();
            var named = two.Where(x => ChipPitchMm.ContainsKey(x.Name)).ToList();
            if (named.Count >= 5)
            {
                var ratios = named.Select(x => x.D / ChipPitchMm[x.Name]).OrderBy(v => v).ToList();
                var sizes = named.GroupBy(x => x.Name.ToUpperInvariant()).OrderByDescending(g => g.Count()).Take(2).Select(g => g.Key);
                return (ratios[ratios.Count / 2], "the " + string.Join(" and ", sizes) + " parts", false);
            }
            if (two.Count >= 30)
            {
                var d = two.Select(x => x.D).OrderBy(v => v).ToList();
                return (d[(int)(d.Count * 0.2)] / ChipPitchMm["0201"], "the smallest two-pin parts, taken to be 0201s", true);
            }
            return null;
        }

        private static List<(double X, double Y)> ClipHalf(List<(double X, double Y)> loop, bool alongX, double sp, bool first)
        {
            bool In((double X, double Y) q) => first ? (alongX ? q.X < sp : q.Y > sp) : (alongX ? q.X >= sp : q.Y <= sp);
            var res = new List<(double X, double Y)>();
            for (int i = 0; i < loop.Count; i++)
            {
                var a = loop[i]; var b = loop[(i + 1) % loop.Count];
                bool ia = In(a), ib = In(b);
                if (ia) res.Add(a);
                if (ia != ib)
                {
                    double ta = alongX ? a.X : a.Y, tb = alongX ? b.X : b.Y;
                    if (Math.Abs(tb - ta) > 1e-12)
                    {
                        double t = (sp - ta) / (tb - ta);
                        res.Add((a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t));
                    }
                }
            }
            return res;
        }

        private static (double Angle, double Cx, double Cy, double W, double H) MinBox(List<(double X, double Y)> pts)
        {
            (double Deg, double Cx, double Cy, double W, double H) Box(double deg)
            {
                double r = deg * Math.PI / 180, c = Math.Cos(r), s = Math.Sin(r);
                double u0 = double.MaxValue, u1 = double.MinValue, v0 = double.MaxValue, v1 = double.MinValue;
                foreach (var p in pts) { double u = p.X * c + p.Y * s, v = -p.X * s + p.Y * c; u0 = Math.Min(u0, u); u1 = Math.Max(u1, u); v0 = Math.Min(v0, v); v1 = Math.Max(v1, v); }
                double cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
                return (deg, cu * c - cv * s, cu * s + cv * c, u1 - u0, v1 - v0);
            }
            var straight = Box(0);
            if (pts.Count < 2) return straight;
            double Score((double Deg, double Cx, double Cy, double W, double H) b) => (b.W + 1) * (b.H + 1);
            var best = straight;
            if (pts.Count == 2)
            {
                double deg = Math.Atan2(pts[1].Y - pts[0].Y, pts[1].X - pts[0].X) * 180 / Math.PI;
                best = Box(deg);
            }
            else
            {

                var hull = Hull(pts);
                for (int i = 0; i < hull.Count; i++)
                {
                    var a = hull[i]; var b = hull[(i + 1) % hull.Count];
                    if (Hyp(b.X - a.X, b.Y - a.Y) < 1e-9) continue;
                    var cand = Box(Math.Atan2(b.Y - a.Y, b.X - a.X) * 180 / Math.PI);
                    if (Score(cand) < Score(best)) best = cand;
                }
            }

            double ang = best.Item1 % 180; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
            if (ang > 45) ang -= 90; else if (ang <= -45) ang += 90;
            best = Box(ang);

            if (Math.Abs(ang) < (pts.Count == 2 ? 6 : 1.5) || Score(best) > Score(straight) * 0.85) return straight;
            return best;
        }

        private static List<(double X, double Y)> Hull(List<(double X, double Y)> pts)
        {
            var p = pts.Distinct().OrderBy(q => q.X).ThenBy(q => q.Y).ToList();
            if (p.Count < 3) return p;
            double Cross((double X, double Y) o, (double X, double Y) a, (double X, double Y) b) => (a.X - o.X) * (b.Y - o.Y) - (a.Y - o.Y) * (b.X - o.X);
            var h = new List<(double X, double Y)>();
            foreach (var q in p) { while (h.Count >= 2 && Cross(h[^2], h[^1], q) <= 0) h.RemoveAt(h.Count - 1); h.Add(q); }
            int lower = h.Count + 1;
            for (int i = p.Count - 2; i >= 0; i--) { var q = p[i]; while (h.Count >= lower && Cross(h[^2], h[^1], q) <= 0) h.RemoveAt(h.Count - 1); h.Add(q); }
            h.RemoveAt(h.Count - 1);
            return h;
        }

        private sealed class PointGrid
        {
            private readonly Dictionary<(int, int), List<(double X, double Y)>> _cells = new();
            private readonly double _cell;
            public PointGrid(List<(double X, double Y)> pts, double cell)
            {
                _cell = cell;
                foreach (var q in pts) { var k = ((int)Math.Floor(q.X / cell), (int)Math.Floor(q.Y / cell)); if (!_cells.TryGetValue(k, out var l)) _cells[k] = l = new(); l.Add(q); }
            }
            public double Nearest((double X, double Y) p, double max)
            {
                double best = max; int r = (int)Math.Ceiling(max / _cell), cx = (int)Math.Floor(p.X / _cell), cy = (int)Math.Floor(p.Y / _cell);
                for (int i = cx - r; i <= cx + r; i++) for (int j = cy - r; j <= cy + r; j++)
                    if (_cells.TryGetValue((i, j), out var l)) foreach (var q in l) { double d = Hyp(q.X - p.X, q.Y - p.Y); if (d > 1e-6 && d < best) best = d; }
                return best;
            }
        }

        private static double NearestPitch(List<(double X, double Y)> pts)
        {
            if (pts.Count < 2) return 6;
            var best = new List<double>();
            for (int i = 0; i < Math.Min(pts.Count, 40); i++)
            {
                double d = double.MaxValue;
                for (int j = 0; j < pts.Count; j++) if (j != i) d = Math.Min(d, Hyp(pts[i].X - pts[j].X, pts[i].Y - pts[j].Y));
                if (d > 0 && d < double.MaxValue) best.Add(d);
            }
            if (best.Count == 0) return 6;
            best.Sort();
            return best[best.Count / 2];
        }
    }
}
