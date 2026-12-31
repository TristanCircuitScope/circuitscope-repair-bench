using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;

namespace RepairBench.Boards
{
    public partial class BoardViewImportService
    {
        public const string SupportedList =
            "Supported: CSV overlays and pick-and-place files, OpenBoardView ASCII (.brd/.bdv/.bvr), KiCad (.kicad_pcb), " +
            "Eagle / Fusion 360 (.brd), Altium / Protel (.pcbdoc, .pcb — binary or ASCII), PADS ASCII (.asc/.pcb), GenCAD (.cad), " +
            "IPC-2581 (.xml/.cvg), EasyEDA Standard (.json) and EasyEDA Pro (.epro), BoardViewer raw (.bvr), " +
            "Allegro extracts (.asc/.txt), IPC-D-356 netlists (.ipc/.356), ODB++ jobs (.tgz/.zip), Gerber X2 / X3 files with part attributes (.zip), " +
            "XZZ boardview (.pcb), or any of these in a .zip.";

        private const int MaxParts = 20000;
        private const long MaxUnzipped = 60_000_000;

        public ImportResult Parse(string fileName, byte[] data) => Parse(fileName, data, depth: 0);

        private ImportResult Parse(string fileName, byte[] data, int depth)
        {
            var ext = Path.GetExtension(fileName).ToLowerInvariant();
            if (data == null || data.Length == 0) return Fail(ext, "The file is empty.");
            if (ext == ".fz") return ParseText(fileName, "");


            if (IsXzz(data)) return ParseXzz(data);

            if (data.Length > 4 && data[0] == 'P' && data[1] == 'K' && data[2] == 3 && data[3] == 4)
                return depth > 0 ? Fail("zip", "A zip inside a zip isn't read — unzip it first.") : FromZip(data);

            if (data.Length > 512 && data[0] == 0xD0 && data[1] == 0xCF && data[2] == 0x11 && data[3] == 0xE0)
                return ParseAltiumBinary(data);

            bool gz = data.Length > 2 && data[0] == 0x1F && data[1] == 0x8B;
            if (gz || (data.Length > 512 && Encoding.ASCII.GetString(data, 257, 5) == "ustar"))
            {
                if (depth > 0) return Fail("tar", "An archive inside another archive isn't read — unpack it first.");
                var tar = ReadTar(data, out var terr);
                if (tar == null) return Fail("gzip", terr ?? "This is a compressed (.gz) file that isn't an archive of board files. ODB++ jobs (.tgz) are read; for anything else, unpack it first.");
                if (LooksOdb(tar.Keys)) return ParseOdb(tar);
                return Fail("tar", "The archive has no ODB++ job in it (no steps/…/layers/comp_+_top or comp_+_bot). " + SupportedList);
            }

            if (data.Length > 1_000_000 && LooksKiCad(data)) data = StripKiCadBlobs(data);

            if (LooksBinary(data))
                return Fail(ext, "This is a binary file in a format that can't be read here" +
                    (ext == ".pcb" ? " (several programs save binary .pcb files — PADS, OrCAD, Protel, boardview apps…)" : "") +
                    ". Export it from the program that made it as one of these instead. " + SupportedList);

            return ParseText(fileName, DecodeText(data));
        }

        private static bool IsXzz(byte[] d)
        {
            if (d.Length < 0x20) return false;
            var magic = "XZZPCB"u8;
            bool plain = true, xored = true;
            byte k = d[0x10];
            for (int i = 0; i < magic.Length; i++)
            {
                if (d[i] != magic[i]) plain = false;
                if ((byte)(d[i] ^ k) != magic[i]) xored = false;
            }
            return plain || (k != 0 && xored);
        }

        private static bool LooksBinary(byte[] d)
        {
            int n = Math.Min(d.Length, 8192), zeros = 0, ctrl = 0;

            if (d.Length >= 2 && ((d[0] == 0xFF && d[1] == 0xFE) || (d[0] == 0xFE && d[1] == 0xFF))) return false;
            for (int i = 0; i < n; i++)
            {
                byte b = d[i];
                if (b == 0) zeros++;
                else if (b < 9 || (b > 13 && b < 32 && b != 26)) ctrl++;
            }
            return zeros > 0 || ctrl > n / 20;
        }

        private static string DecodeText(byte[] d)
        {
            using var sr = new StreamReader(new MemoryStream(d), new UTF8Encoding(false, false), detectEncodingFromByteOrderMarks: true);
            return sr.ReadToEnd();
        }

        private ImportResult FromZip(byte[] data)
        {
            try
            {
                using var zip = new ZipArchive(new MemoryStream(data), ZipArchiveMode.Read);

                if (zip.Entries.Any(e => e.FullName.EndsWith(".epcb", StringComparison.OrdinalIgnoreCase)))
                    return ParseEasyEdaPro(zip);

                if (LooksOdb(zip.Entries.Select(e => e.FullName)))
                {
                    var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase); long sum = 0;
                    foreach (var e in zip.Entries.Where(e => e.Length > 0 && e.Length < MaxUnzipped && OdbWanted(e.FullName)).Take(4000))
                    { using var es = e.Open(); var b = new byte[e.Length]; es.ReadExactly(b, 0, b.Length); files[e.FullName] = b; sum += b.Length; if (sum > MaxUnzipped * 2) break; }
                    return ParseOdb(files);
                }
                if (TryGerberSet(zip.Entries.Where(e => !e.FullName.EndsWith("/")).Select(e => (e.FullName, (Func<byte[]>)(() => { using var es = e.Open(); var b = new byte[e.Length]; es.ReadExactly(b, 0, b.Length); return b; }), e.Length))) is { } gerb)
                    return gerb;
                ImportResult? firstFail = null;
                foreach (var e in zip.Entries.Where(e => e.Length > 0 && !e.FullName.EndsWith("/")).OrderBy(e => Rank(e.Name)).Take(40))
                {
                    if (Rank(e.Name) >= 9) continue;
                    if (e.Length > MaxUnzipped) return Fail("zip", $"“{e.Name}” in the zip is too big to read ({e.Length / 1_000_000} MB).");
                    using var src = e.Open();
                    using var ms = new MemoryStream();
                    var buf = new byte[81920]; int got; long total = 0;
                    while ((got = src.Read(buf, 0, buf.Length)) > 0)
                    {
                        total += got;
                        if (total > MaxUnzipped) return Fail("zip", $"“{e.Name}” in the zip is too big to read.");
                        ms.Write(buf, 0, got);
                    }
                    var r = Parse(e.Name, ms.ToArray(), depth: 1);
                    if (r.Success && r.Components.Count > 0) { r.Warnings.Insert(0, $"Read “{e.Name}” from the zip."); return r; }
                    firstFail ??= r;
                }
                return firstFail ?? Fail("zip", "The zip has no board file in it that can be read. " + SupportedList);
            }
            catch (InvalidDataException) { return Fail("zip", "The zip file is damaged or uses a kind of compression that can't be read."); }

            static int Rank(string name) => Path.GetExtension(name).ToLowerInvariant() switch
            {
                ".kicad_pcb" or ".pcbdoc" or ".pcb" or ".cvg" => 0,
                ".xml" or ".json" => 2,
                ".brd" or ".bdv" or ".bvr" or ".obv" => 1,
                ".cad" or ".gcd" or ".asc" => 2,
                ".ipc" or ".356" or ".d356" => 3,
                ".pos" or ".xy" or ".csv" or ".tsv" => 4,
                ".txt" => 5,
                ".fz" => 6,
                _ => 9
            };
        }

        private ImportResult? TryDesignText(string t)
        {
            var head = t.Length > 4000 ? t[..4000] : t;
            var lead = head.TrimStart('﻿', ' ', '\t', '\r', '\n');
            if (lead.StartsWith("(kicad_pcb", StringComparison.Ordinal)) return ParseKiCad(t);
            if (head.Contains("<eagle", StringComparison.OrdinalIgnoreCase)) return ParseEagle(t);
            if (lead.StartsWith("!PADS-", StringComparison.OrdinalIgnoreCase)) return ParsePads(t);
            if (Regex.IsMatch(head, @"^\s*\$HEADER\b", RegexOptions.Multiline) && (head.Contains("GENCAD", StringComparison.OrdinalIgnoreCase) || t.Contains("$COMPONENTS")))
                return ParseGenCad(t);
            if (head.Contains("|RECORD=", StringComparison.OrdinalIgnoreCase)) return ParseAltiumAscii(t);
            if (Regex.IsMatch(head, @"^A!", RegexOptions.Multiline) && Regex.IsMatch(head, @"^S!", RegexOptions.Multiline)) return ParseAllegroExtract(t);

            if (Regex.IsMatch(t, @"^3[0-9]7\S*\s.*X[+-]?\d+\s*Y[+-]?\d+", RegexOptions.Multiline))
                return ParseIpc356(t);

            if (LooksGerber(head) && (t.Contains("TO.P,", StringComparison.Ordinal) || t.Contains("TO.C,", StringComparison.Ordinal)))
                return ParseGerbers(new List<(string, string)> { ("board.gbr", t) });
            return TryMoreText(t, head, lead);
        }

        private sealed class RawCopper
        {
            public readonly List<(string Layer, double X1, double Y1, double X2, double Y2, double W, string? Net)> Tracks = new();
            public readonly List<(double X, double Y, double D, string? Net)> Vias = new();
            public readonly List<(string Layer, string? Net, List<(double X, double Y)> Pts)> Zones = new();
            public Func<string, (string Name, int Side, int Order)?> Layer = _ => null;
            public bool Any => Tracks.Count + Vias.Count + Zones.Count > 0;
        }

        private sealed class RawPart
        {
            public string Ref = "";
            public double X, Y;
            public double MinX = double.NaN, MinY, MaxX, MaxY;
            public string? Side, Value, Package, PartNumber;
            public double? Rot;
            public int TopVotes, BottomVotes;
            public readonly List<(string Pin, string Net)> Pins = new();
            public readonly List<(double X, double Y, double Hx, double Hy, string Pin, string? Net)> Pads = new();
            public void AddPad(double x, double y, double hx, double hy, string pin, string? net)
            {
                if (!double.IsFinite(x) || !double.IsFinite(y)) return;
                hx = double.IsFinite(hx) ? Math.Abs(hx) : 0; hy = double.IsFinite(hy) ? Math.Abs(hy) : 0;
                Extend(x, y, hx, hy);
                Pads.Add((x, y, hx, hy, pin, net));
            }
            public void Extend(double x, double y, double hx = 0, double hy = 0)
            {
                if (double.IsNaN(MinX)) { MinX = x - hx; MaxX = x + hx; MinY = y - hy; MaxY = y + hy; return; }
                MinX = Math.Min(MinX, x - hx); MaxX = Math.Max(MaxX, x + hx); MinY = Math.Min(MinY, y - hy); MaxY = Math.Max(MaxY, y + hy);
            }
            public bool HasBox => !double.IsNaN(MinX) && MaxX > MinX && MaxY > MinY;
        }

        private const int MaxTracks = 250_000, MaxZonePoints = 400_000, MaxVias = 100_000;
        private static CopperLayout BuildCopper(RawCopper raw, Func<double, double> SX, Func<double, double> SY, double toSq, Func<string?, int> netOf, List<string> warnings)
        {
            var cu = new CopperLayout();
            var keys = raw.Tracks.Select(t => t.Layer).Concat(raw.Zones.Select(z => z.Layer)).Distinct()
                .Select(k => (Key: k, Info: raw.Layer(k))).Where(x => x.Info != null)
                .OrderBy(x => x.Info!.Value.Side == 0 ? 0 : x.Info!.Value.Side == 2 ? 1 : 2).ThenBy(x => x.Info!.Value.Order).ToList();
            var idx = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var (k, info) in keys) { idx[k] = cu.Layers.Count; cu.Layers.Add(new CopperLayer { Name = info!.Value.Name, Side = info.Value.Side }); }
            static double R(double v) => Math.Round(v, 1);
            foreach (var t in raw.Tracks)
            {
                if (cu.Tracks.Count >= MaxTracks) { warnings.Add($"The board has more than {MaxTracks:N0} track pieces — only the first {MaxTracks:N0} are drawn."); break; }
                if (!idx.TryGetValue(t.Layer, out var li) || !double.IsFinite(t.X1 + t.Y1 + t.X2 + t.Y2)) continue;
                double w = double.IsFinite(t.W) && t.W > 0 ? t.W : 0.2;
                cu.Tracks.Add(new[] { li, R(SX(t.X1)), R(SY(t.Y1)), R(SX(t.X2)), R(SY(t.Y2)), Math.Round(Math.Max(0.05, w * toSq), 2), netOf(t.Net) });
            }
            foreach (var v in raw.Vias.Take(MaxVias))
                if (double.IsFinite(v.X + v.Y))
                    cu.Vias.Add(new[] { R(SX(v.X)), R(SY(v.Y)), Math.Round(Math.Max(0.1, (double.IsFinite(v.D) && v.D > 0 ? v.D : 0.6) / 2 * toSq), 2), netOf(v.Net) });
            int pts = 0;
            foreach (var z in raw.Zones)
            {
                if (!idx.TryGetValue(z.Layer, out var li) || z.Pts.Count < 3) continue;
                var poly = new List<double[]>();
                foreach (var q in z.Pts)
                {
                    if (!double.IsFinite(q.X + q.Y)) continue;
                    var a = new[] { R(SX(q.X)), R(SY(q.Y)) };
                    if (poly.Count > 0 && poly[^1][0] == a[0] && poly[^1][1] == a[1]) continue;
                    poly.Add(a);
                }
                if (poly.Count < 3) continue;
                if (pts + poly.Count > MaxZonePoints) { warnings.Add("The board's copper areas are very detailed — some were left out."); break; }
                pts += poly.Count;
                int net = netOf(z.Net);
                var same = cu.Zones.LastOrDefault();
                if (same != null && same.Layer == li && same.Net == net) same.Polys.Add(poly);
                else cu.Zones.Add(new CopperZone { Layer = li, Net = net, Polys = new() { poly } });
            }
            return cu;
        }

        private ImportResult Build(string format, string formatName, List<RawPart> parts, double unitsPerMm, bool yUp,
                                   (double x0, double y0, double x1, double y1)? outline = null, List<string>? notes = null,
                                   List<List<(double X, double Y)>>? loops = null, bool unitsSure = true, RawCopper? copper = null)
        {
            var r = new ImportResult { Format = format, FormatName = formatName, TopViewCoordinates = true };
            parts = parts.Where(p => !string.IsNullOrWhiteSpace(p.Ref) && double.IsFinite(p.X) && double.IsFinite(p.Y)).ToList();
            if (parts.Count == 0) return Fail(format, $"This looks like a {formatName} file, but no placed components were found in it.");
            loops = loops?.Where(l => l.Count >= 3).ToList();
            if (loops is { Count: > 0 })
                outline = (loops.SelectMany(l => l).Min(q => q.X), loops.SelectMany(l => l).Min(q => q.Y),
                           loops.SelectMany(l => l).Max(q => q.X), loops.SelectMany(l => l).Max(q => q.Y));

            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int dupes = 0;
            parts = parts.Where(p => { if (seen.Add(p.Ref.Trim())) return true; dupes++; return false; }).ToList();
            if (parts.Count > MaxParts) { r.Warnings.Add($"The file has {parts.Count} parts — only the first {MaxParts} were kept."); parts = parts.Take(MaxParts).ToList(); }

            foreach (var p in parts)
            {
                if (!double.IsNaN(p.MinX) && ((p.MaxX - p.MinX) > 0.05 * unitsPerMm || (p.MaxY - p.MinY) > 0.05 * unitsPerMm))
                {

                    double minBody = 0.4 * unitsPerMm;
                    if (p.MaxX - p.MinX < minBody) { var c = (p.MinX + p.MaxX) / 2; p.MinX = c - minBody / 2; p.MaxX = c + minBody / 2; }
                    if (p.MaxY - p.MinY < minBody) { var c = (p.MinY + p.MaxY) / 2; p.MinY = c - minBody / 2; p.MaxY = c + minBody / 2; }
                    continue;
                }
                if (!double.IsNaN(p.MinX)) { p.X = (p.MinX + p.MaxX) / 2; p.Y = (p.MinY + p.MaxY) / 2; }
                var (w, h) = GuessSizeMm(p.Package, GuessType(p.Ref));
                if (p.Rot is double rot && Math.Abs(Math.Round(rot / 90) % 2) == 1) (w, h) = (h, w);
                p.MinX = p.X - w * unitsPerMm / 2; p.MaxX = p.X + w * unitsPerMm / 2;
                p.MinY = p.Y - h * unitsPerMm / 2; p.MaxY = p.Y + h * unitsPerMm / 2;
            }

            double bx0, by0, bx1, by1;
            bool useOutline = false;
            if (outline is { } o && o.x1 - o.x0 > 0 && o.y1 - o.y0 > 0 &&
                parts.Count(p => p.X >= o.x0 && p.X <= o.x1 && p.Y >= o.y0 && p.Y <= o.y1) >= parts.Count * 0.8)
            { (bx0, by0, bx1, by1) = o; useOutline = true; }
            else
            {
                bx0 = parts.Min(p => p.MinX); bx1 = parts.Max(p => p.MaxX); by0 = parts.Min(p => p.MinY); by1 = parts.Max(p => p.MaxY);
                double mx = (bx1 - bx0) * 0.02, my = (by1 - by0) * 0.02;
                bx0 -= mx; bx1 += mx; by0 -= my; by1 += my;
                r.Warnings.Add("The file has no board outline that could be used, so the edges of the parts were taken as the board's edges.");
            }
            double realW = (bx1 - bx0) / unitsPerMm, realH = (by1 - by0) / unitsPerMm;

            double bw = Math.Max(bx1 - bx0, 1e-9), bh = Math.Max(by1 - by0, 1e-9), side = Math.Max(bw, bh) / 0.96;
            double fx0 = (bx0 + bx1) / 2 - side / 2, fy0 = (by0 + by1) / 2 - side / 2;
            bw = bh = side; bx0 = fx0; by0 = fy0;
            double SX(double x) => (x - fx0) / side * 1000;
            double SY(double y) => (yUp ? 1 - (y - fy0) / side : (y - fy0) / side) * 1000;
            double toSq = 1000 / side;

            if (useOutline && loops is { Count: > 0 })
            {
                var polys = loops.Select(l => l.Select(q => new[] { Math.Round(SX(q.X), 1), Math.Round(SY(q.Y), 1) }).ToList()).ToList();
                r.Outline["0"] = polys; r.Outline["1"] = polys.Select(l => l.Select(q => (double[])q.Clone()).ToList()).ToList();
            }
            else if (useOutline && outline is { } ol2)
            {
                double X(double x) => Math.Round(SX(x), 1);
                double Y(double y) => Math.Round(SY(y), 1);
                var rect = new List<double[]> { new[] { X(ol2.x0), Y(ol2.y0) }, new[] { X(ol2.x1), Y(ol2.y0) }, new[] { X(ol2.x1), Y(ol2.y1) }, new[] { X(ol2.x0), Y(ol2.y1) } };
                r.Outline["0"] = new() { rect }; r.Outline["1"] = new() { rect.Select(q => (double[])q.Clone()).ToList() };
            }

            if (unitsPerMm > 0 && Math.Max(realW, realH) >= 3 && Math.Max(realW, realH) <= 1500)
            {
                double mmPer = Math.Round(side / 1000 / unitsPerMm, 6);
                r.MmPerUnit["0"] = mmPer; r.MmPerUnit["1"] = mmPer;
                r.MmFrom = useOutline ? "the file's own measurements" : "the file's own measurements (board edge taken from the parts)";
                r.MmRough = !unitsSure;
                r.SizeMm = $"{Math.Round(Math.Max(realW, realH)):0} x {Math.Round(Math.Min(realW, realH)):0} mm";
            }

            var netIdx = new Dictionary<string, int>(StringComparer.Ordinal);
            int NetOf(string? n)
            {
                if (string.IsNullOrWhiteSpace(n) || n == "?" || n.StartsWith("unconnected", StringComparison.OrdinalIgnoreCase)
                    || n.StartsWith("N/C", StringComparison.OrdinalIgnoreCase)) return -1;
                n = n.Length > 80 ? n[..80] : n;
                if (!netIdx.TryGetValue(n, out var i)) { i = r.Nets.Count; r.Nets.Add(n); netIdx[n] = i; }
                return i;
            }
            double minBodySq = 0.4 * unitsPerMm * toSq;
            int padTotal = 0;
            foreach (var p in parts)
            {
                var c = new ParsedComponent
                {
                    RefDesignator = Clip(p.Ref.Trim(), 40)!,
                    ComponentType = GuessType(p.Ref),
                    NetName = Clip(PrimaryNet(p.Pins), 80),
                    Side = p.Side,
                    Value = Clip(Blank(p.Value), 100), Package = Clip(Blank(p.Package), 100), PartNumber = Clip(Blank(p.PartNumber), 100),
                    PinNets = p.Pins.Where(x => !string.IsNullOrWhiteSpace(x.Net)).OrderBy(x => x.Pin, PinOrder.Instance)
                                .Select(x => $"{x.Pin} {x.Net}").Distinct().Take(400).ToList(),
                };
                if (p.Pads.Count > 0 && p.Pads.Count <= 5000)
                {

                    var pts = p.Pads.Select(q => (X: SX(q.X), Y: SY(q.Y))).ToList();

                    double ang, cx = pts.Average(q => q.X), cy = pts.Average(q => q.Y);
                    if (p.Rot is double fr && double.IsFinite(fr))
                    {
                        ang = -fr % 90; if (ang > 45) ang -= 90; else if (ang <= -45) ang += 90;
                        if (Math.Abs(ang) < 0.05) ang = 0;
                    }
                    else (ang, cx, cy, _, _) = pts.Count >= 2 ? MinBox(pts) : (0d, cx, cy, 0d, 0d);
                    double rad = ang * Math.PI / 180, cs = Math.Cos(rad), sn = Math.Sin(rad);
                    double pitch = pts.Count >= 2 ? NearestPitch(pts) : 6;
                    double guessR = Math.Clamp(pitch * 0.35, 0.3, 6);
                    var local = new List<(double U, double V, double Hu, double Hv)>();
                    for (int i = 0; i < pts.Count; i++)
                    {
                        double dx = pts[i].X - cx, dy = pts[i].Y - cy;
                        double hx = p.Pads[i].Hx * toSq, hy = p.Pads[i].Hy * toSq;
                        if (hx <= 0 && hy <= 0) hx = hy = guessR;
                        local.Add((dx * cs + dy * sn, -dx * sn + dy * cs,
                                   Math.Abs(hx * cs) + Math.Abs(hy * sn), Math.Abs(hx * sn) + Math.Abs(hy * cs)));
                    }
                    double u0 = local.Min(q => q.U - q.Hu), u1 = local.Max(q => q.U + q.Hu), v0 = local.Min(q => q.V - q.Hv), v1 = local.Max(q => q.V + q.Hv);
                    double mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
                    double w = Math.Max(u1 - u0, minBodySq), h = Math.Max(v1 - v0, minBodySq);
                    double gx = cx + mu * cs - mv * sn, gy = cy + mu * sn + mv * cs;
                    c.PositionX = Clamp01(gx / 1000); c.PositionY = Clamp01(gy / 1000);
                    c.Width = Math.Clamp(w / 1000, 0.0008, 0.6); c.Height = Math.Clamp(h / 1000, 0.0008, 0.6);
                    c.Rotation = Math.Abs(ang) < 0.05 ? null : Math.Round(ang, 2);
                    var byPin = p.Pins.GroupBy(x => x.Pin, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().Net, StringComparer.OrdinalIgnoreCase);
                    for (int i = 0; i < local.Count; i++)
                    {
                        var net = p.Pads[i].Net ?? byPin.GetValueOrDefault(p.Pads[i].Pin);
                        c.Pads.Add(new[] { Math.Round((local[i].U - mu) / w, 4), Math.Round((local[i].V - mv) / h, 4), NetOf(net) });
                    }
                    padTotal += c.Pads.Count;
                }
                else
                {

                    double cx = (p.MinX + p.MaxX) / 2, cy = (p.MinY + p.MaxY) / 2;
                    c.PositionX = Clamp01(SX(cx) / 1000); c.PositionY = Clamp01(SY(cy) / 1000);
                    c.Width = ClampSize((p.MaxX - p.MinX) / bw); c.Height = ClampSize((p.MaxY - p.MinY) / bh);
                }
                r.Components.Add(c);
            }
            if (copper is { Any: true })
            {
                try { r.Copper = BuildCopper(copper, SX, SY, toSq, NetOf, r.Warnings); }
                catch (Exception) { r.Warnings.Add("The copper (tracks and vias) couldn't be read, so only the parts are shown."); }
            }
            if (padTotal == 0 && r.Copper == null) r.Nets.Clear();
            r.Success = true;
            int pins = parts.Sum(p => p.Pins.Count), bottom = r.Components.Count(c => c.Side == "Bottom");
            r.Warnings.Insert(0, $"Read {r.Components.Count} parts" + (bottom > 0 ? $" ({r.Components.Count - bottom} front, {bottom} back)" : "") +
                           (padTotal > 0 ? $", {padTotal} pads on {r.Nets.Count} nets" : pins > 0 ? $" and {pins} pin connections" : "") +
                           (r.Outline.Count > 0 && loops is { Count: > 0 } && useOutline ? ", and the board's outline" : "") +
                           (r.Copper != null ? $", plus {r.Copper.Tracks.Count:N0} track pieces, {r.Copper.Vias.Count:N0} vias and {r.Copper.Zones.Count:N0} copper areas on {r.Copper.Layers.Count} layer{(r.Copper.Layers.Count == 1 ? "" : "s")}" : "") +
                           (r.SizeMm != null ? $" ({r.SizeMm})" : "") + $" from this {formatName} file.");
            if (dupes > 0) r.Warnings.Add($"{dupes} repeated designator{(dupes == 1 ? " was" : "s were")} left out (only the first of each is kept).");
            if (notes != null) r.Warnings.AddRange(notes);
            return r;
        }

        private static List<List<(double X, double Y)>> ChainLoops(List<List<(double X, double Y)>> pieces, double tol)
        {
            var loops = new List<List<(double X, double Y)>>();
            var open = new List<List<(double X, double Y)>>();
            bool Near((double X, double Y) a, (double X, double Y) b) => Math.Abs(a.X - b.X) <= tol && Math.Abs(a.Y - b.Y) <= tol;
            foreach (var pc in pieces.Where(x => x.Count >= 2 && x.All(q => double.IsFinite(q.X) && double.IsFinite(q.Y))))
            {
                if (pc.Count >= 3 && Near(pc[0], pc[^1])) { loops.Add(pc.Take(pc.Count - 1).ToList()); continue; }
                open.Add(pc);
            }
            if (open.Count > 20000) return loops;
            var used = new bool[open.Count];
            for (int s = 0; s < open.Count; s++)
            {
                if (used[s]) continue;
                used[s] = true;
                var chain = new List<(double X, double Y)>(open[s]);
                bool grew = true;
                while (grew && !(chain.Count >= 3 && Near(chain[0], chain[^1])))
                {
                    grew = false;
                    for (int i = 0; i < open.Count; i++)
                    {
                        if (used[i]) continue;
                        var q = open[i];
                        if (Near(chain[^1], q[0])) chain.AddRange(q.Skip(1));
                        else if (Near(chain[^1], q[^1])) chain.AddRange(Enumerable.Reverse(q).Skip(1));
                        else if (Near(chain[0], q[^1])) chain.InsertRange(0, q.Take(q.Count - 1));
                        else if (Near(chain[0], q[0])) chain.InsertRange(0, Enumerable.Reverse(q).Take(q.Count - 1));
                        else continue;
                        used[i] = true; grew = true;
                        if (chain.Count >= 3 && Near(chain[0], chain[^1])) break;
                    }
                }
                if (chain.Count >= 4 && Near(chain[0], chain[^1])) loops.Add(chain.Take(chain.Count - 1).ToList());
            }

            return loops.OrderByDescending(l => (l.Max(q => q.X) - l.Min(q => q.X)) * (l.Max(q => q.Y) - l.Min(q => q.Y))).Take(400).ToList();
        }

        private static List<(double X, double Y)> Arc3((double X, double Y) a, (double X, double Y) m, (double X, double Y) b)
        {
            double d = 2 * (a.X * (m.Y - b.Y) + m.X * (b.Y - a.Y) + b.X * (a.Y - m.Y));
            if (Math.Abs(d) < 1e-12) return new() { a, b };
            double a2 = a.X * a.X + a.Y * a.Y, m2 = m.X * m.X + m.Y * m.Y, b2 = b.X * b.X + b.Y * b.Y;
            double ux = (a2 * (m.Y - b.Y) + m2 * (b.Y - a.Y) + b2 * (a.Y - m.Y)) / d;
            double uy = (a2 * (b.X - m.X) + m2 * (a.X - b.X) + b2 * (m.X - a.X)) / d;
            double rr = Math.Sqrt((a.X - ux) * (a.X - ux) + (a.Y - uy) * (a.Y - uy));
            double t0 = Math.Atan2(a.Y - uy, a.X - ux), tm = Math.Atan2(m.Y - uy, m.X - ux), t1 = Math.Atan2(b.Y - uy, b.X - ux);
            double Norm(double t) { while (t < 0) t += 2 * Math.PI; while (t >= 2 * Math.PI) t -= 2 * Math.PI; return t; }
            double sweep = Norm(t1 - t0), toM = Norm(tm - t0);
            if (toM > sweep) sweep -= 2 * Math.PI;
            int n = Math.Clamp((int)Math.Ceiling(Math.Abs(sweep) / (Math.PI / 18)), 2, 72);
            var pts = new List<(double X, double Y)>();
            for (int i = 0; i <= n; i++) { double t = t0 + sweep * i / n; pts.Add((ux + rr * Math.Cos(t), uy + rr * Math.Sin(t))); }
            pts[0] = a; pts[^1] = b;
            return pts;
        }

        private static List<(double X, double Y)> Circle((double X, double Y) c, double rad, int n = 36) =>
            Enumerable.Range(0, n).Select(i => (c.X + rad * Math.Cos(2 * Math.PI * i / n), c.Y + rad * Math.Sin(2 * Math.PI * i / n))).ToList();

        private static string? Clip(string? s, int n) => s == null ? null : s.Length > n ? s[..n] : s;

        private static string? PrimaryNet(List<(string Pin, string Net)> pins)
        {

            var nets = pins.Where(p => !string.IsNullOrWhiteSpace(p.Net) && !p.Net.StartsWith("unconnected", StringComparison.OrdinalIgnoreCase)
                                       && !p.Net.StartsWith("N$", StringComparison.Ordinal) && p.Net != "?").Select(p => p.Net).ToList();
            if (nets.Count == 0) return null;
            static bool Gnd(string n) => Regex.IsMatch(n, @"^(A|D|P|S)?GND\w*$|^VSS$|^0V$", RegexOptions.IgnoreCase);
            return nets.Where(n => !Gnd(n)).GroupBy(n => n).OrderByDescending(g => g.Count()).Select(g => g.Key).FirstOrDefault()
                ?? nets.GroupBy(n => n).OrderByDescending(g => g.Count()).First().Key;
        }

        private sealed class PinOrder : IComparer<string>
        {
            public static readonly PinOrder Instance = new();
            public int Compare(string? a, string? b)
            {
                bool na = int.TryParse(a, out var ia), nb = int.TryParse(b, out var ib);
                if (na && nb) return ia.CompareTo(ib);
                if (na != nb) return na ? -1 : 1;
                return string.Compare(a, b, StringComparison.OrdinalIgnoreCase);
            }
        }

        private static (double w, double h) GuessSizeMm(string? package, string type)
        {
            var p = (package ?? "").ToUpperInvariant();
            var dim = Regex.Match(p, @"(\d+(?:\.\d+)?)\s*X\s*(\d+(?:\.\d+)?)\s*(MM)?");
            if (dim.Success && double.TryParse(dim.Groups[1].Value, NumberStyles.Float, Inv, out var dw) && double.TryParse(dim.Groups[2].Value, NumberStyles.Float, Inv, out var dh)
                && dw > 0.2 && dw < 120 && dh > 0.2 && dh < 120) return (dw, dh);
            var chip = Regex.Match(p, @"(?<![0-9])(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)(?![0-9])");
            if (chip.Success) return chip.Value switch
            {
                "01005" => (0.4, 0.2), "0201" => (0.6, 0.3), "0402" => (1.0, 0.5), "0603" => (1.6, 0.8), "0805" => (2.0, 1.25),
                "1206" => (3.2, 1.6), "1210" => (3.2, 2.5), "1812" => (4.5, 3.2), "2010" => (5.0, 2.5), _ => (6.3, 3.2)
            };
            if (p.Contains("SOT-23") || p.Contains("SOT23")) return (2.9, 1.6);
            if (p.Contains("SOT-223") || p.Contains("SOT223")) return (6.5, 3.5);
            if (p.Contains("SOD-123") || p.Contains("SOD123")) return (2.7, 1.6);
            if (p.Contains("TO-252") || p.Contains("DPAK")) return (6.5, 6.1);
            if (p.Contains("TO-263") || p.Contains("D2PAK")) return (10.0, 9.0);
            var pins = Regex.Match(p, @"(SOIC|SOP|TSSOP|SSOP|QFN|DFN|QFP|LQFP|TQFP|BGA|DIP|PDIP)[-_ ]?(\d{1,4})");
            if (pins.Success && int.TryParse(pins.Groups[2].Value, out var n))
            {
                var fam = pins.Groups[1].Value;
                if (fam is "QFN" or "DFN") { var s = Math.Clamp(Math.Sqrt(n) * 0.9, 2, 12); return (s, s); }
                if (fam is "QFP" or "LQFP" or "TQFP") { var s = Math.Clamp(n / 4.0 * 0.5 + 2, 5, 32); return (s, s); }
                if (fam == "BGA") { var s = Math.Clamp(Math.Sqrt(n) * 0.8, 4, 45); return (s, s); }
                if (fam is "DIP" or "PDIP") return (n / 2.0 * 2.54, 7.6);
                return (Math.Clamp(n / 2.0 * 0.95, 3, 20), fam == "SOIC" ? 6.0 : 4.4);
            }
            return type switch
            {
                "IC" => (6, 6), "Connector" => (8, 4), "Crystal" => (3.2, 2.5), "Inductor" => (4, 4), "Transformer" => (10, 10),
                "Switch" => (5, 5), "Battery" => (12, 12), "Transistor" => (2.9, 1.6), "Test Point" => (1, 1), _ => (1.6, 0.8)
            };
        }

        private static double Num(string? s) => TryNum(s ?? "", out var v) ? v : double.NaN;

        private static (double x, double y) Rot(double x, double y, double deg)
        {
            if (deg == 0) return (x, y);
            double a = deg * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            return (x * c - y * s, x * s + y * c);
        }

        private sealed class SNode
        {
            public string Name = "";
            public readonly List<object> Items = new();
            public IEnumerable<SNode> Kids(string name) => Items.OfType<SNode>().Where(k => k.Name == name);
            public SNode? Kid(string name) => Items.OfType<SNode>().FirstOrDefault(k => k.Name == name);
            public List<string> Atoms => Items.OfType<string>().ToList();
            public string? Atom(int i) { int n = 0; foreach (var it in Items) if (it is string s) { if (n++ == i) return s; } return null; }
        }

        private static SNode? ParseSExpr(string t)
        {
            var stack = new Stack<SNode>();
            SNode? root = null;
            int i = 0, n = t.Length, guard = 0;
            var sb = new StringBuilder();
            while (i < n)
            {
                if (++guard > 50_000_000) return null;
                char c = t[i];
                if (char.IsWhiteSpace(c)) { i++; continue; }
                if (c == '(')
                {
                    i++;
                    int st = i;
                    while (i < n && !char.IsWhiteSpace(t[i]) && t[i] != '(' && t[i] != ')') i++;
                    var node = new SNode { Name = t[st..i] };
                    if (stack.Count > 0) stack.Peek().Items.Add(node); else root ??= node;
                    if (stack.Count > 200) return null;
                    stack.Push(node);
                    continue;
                }
                if (c == ')') { if (stack.Count > 0) stack.Pop(); i++; continue; }
                if (c == '"')
                {
                    sb.Clear(); i++;
                    while (i < n && t[i] != '"') { if (t[i] == '\\' && i + 1 < n) i++; sb.Append(t[i]); i++; }
                    i++;
                    if (stack.Count > 0) stack.Peek().Items.Add(sb.ToString());
                    continue;
                }
                int s0 = i;
                while (i < n && !char.IsWhiteSpace(t[i]) && t[i] != '(' && t[i] != ')') i++;
                if (stack.Count > 0) stack.Peek().Items.Add(t[s0..i]);
            }
            return root;
        }

        private ImportResult ParseKiCad(string t)
        {
            var root = ParseSExpr(t);
            if (root == null) return Fail("kicad", "This KiCad file couldn't be read (it may be cut short or damaged).");
            var parts = new List<RawPart>();
            var edge = new List<List<(double X, double Y)>>();

            var netNames = new Dictionary<string, string>();
            foreach (var n in root.Kids("net")) if (n.Atom(0) is string num && n.Atom(1) is string nm) netNames[num] = nm;
            foreach (var fp in root.Kids("footprint").Concat(root.Kids("module")))
            {
                var at = fp.Kid("at");
                double fx = Num(at?.Atom(0)), fy = Num(at?.Atom(1)), frot = at?.Atom(2) is string fr ? Num(fr) : 0;
                if (double.IsNaN(frot)) frot = 0;
                (double X, double Y) G(double lx, double ly) { var (rx, ry) = Rot(lx, -ly, frot); return (fx + rx, fy - ry); }
                var layer = fp.Kid("layer")?.Atom(0) ?? "";
                string? Prop(string kicad6, string old) =>
                    fp.Kids("property").FirstOrDefault(k => string.Equals(k.Atom(0), kicad6, StringComparison.OrdinalIgnoreCase))?.Atom(1)
                    ?? fp.Kids("fp_text").FirstOrDefault(k => k.Atom(0) == old)?.Atom(1);

                foreach (var g in fp.Items.OfType<SNode>().Where(k => k.Name is "fp_line" or "fp_arc" or "fp_rect" or "fp_circle" or "fp_poly"))
                    if (g.Kid("layer")?.Atom(0) == "Edge.Cuts" && EdgePiece(g, G) is { } piece) edge.Add(piece);
                var p = new RawPart
                {
                    Ref = Prop("Reference", "reference") ?? "", X = fx, Y = fy, Rot = frot,
                    Side = layer.StartsWith("B.", StringComparison.Ordinal) ? "Bottom" : "Top",
                    Value = Prop("Value", "value"),
                    Package = fp.Atom(0) is string lib ? (lib.Contains(':') ? lib[(lib.IndexOf(':') + 1)..] : lib) : null,
                    PartNumber = fp.Kids("property").FirstOrDefault(k => k.Atom(0) is string pn && Regex.IsMatch(pn, @"^(MPN|Manufacturer[ _]?Part[ _]?Number|Mfr[ _.]?(Part|No|PN)\.?|Part[ _]?Number|PartNo|PN|Manufacturer_PN)$", RegexOptions.IgnoreCase)
                                                                    && !string.IsNullOrWhiteSpace(k.Atom(1)) && k.Atom(1) != "~")?.Atom(1),
                };
                if (p.Ref.Length == 0 || p.Ref.StartsWith("REF**", StringComparison.Ordinal)) continue;
                foreach (var pad in fp.Kids("pad"))
                {
                    var pa = pad.Kid("at"); var sz = pad.Kid("size");
                    double lx = Num(pa?.Atom(0)), ly = Num(pa?.Atom(1));
                    if (double.IsNaN(lx) || double.IsNaN(ly)) continue;

                    double prot = pa?.Atom(2) is string pr && !double.IsNaN(Num(pr)) ? Num(pr) : frot;
                    double w = Num(sz?.Atom(0)), h = Num(sz?.Atom(1));
                    if (double.IsNaN(h)) h = w;
                    var (gx, gy) = G(lx, ly);
                    double a = prot * Math.PI / 180;
                    double hx = double.IsNaN(w) ? 0 : Math.Abs(w / 2 * Math.Cos(a)) + Math.Abs(h / 2 * Math.Sin(a));
                    double hy = double.IsNaN(w) ? 0 : Math.Abs(w / 2 * Math.Sin(a)) + Math.Abs(h / 2 * Math.Cos(a));
                    var net = pad.Kid("net");
                    string? netName = null;
                    if (net != null)
                    {
                        var atoms = net.Atoms;
                        netName = atoms.Count >= 2 ? atoms[1] : atoms.Count == 1 ? (netNames.TryGetValue(atoms[0], out var nn) ? nn : int.TryParse(atoms[0], out _) ? null : atoms[0]) : null;
                    }
                    if (string.IsNullOrEmpty(netName)) netName = null;
                    var pin = pad.Atom(0) ?? "";
                    p.AddPad(gx, gy, hx, hy, pin, netName);
                    if (netName != null) p.Pins.Add((pin.Length > 0 ? pin : "?", netName));
                }
                parts.Add(p);
            }

            foreach (var g in root.Items.OfType<SNode>().Where(k => k.Name is "gr_line" or "gr_rect" or "gr_arc" or "gr_circle" or "gr_poly" or "gr_curve"))
                if (g.Kid("layer")?.Atom(0) == "Edge.Cuts" && EdgePiece(g, (x, y) => (x, y)) is { } piece) edge.Add(piece);
            var loops = ChainLoops(edge, 0.02);
            var ol = new RawPart();
            foreach (var pt in edge.SelectMany(e => e)) ol.Extend(pt.X, pt.Y);
            var notes = new List<string>();
            if (edge.Count > 0 && loops.Count == 0) notes.Add("The board's edge (Edge.Cuts) doesn't join up into a closed shape, so its box was used instead.");
            return Build("kicad", "KiCad PCB", parts, 1.0, yUp: false, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null, notes, loops, copper: KiCadCopper(root, netNames));
        }

        private static RawCopper KiCadCopper(SNode root, Dictionary<string, string> netNames)
        {
            var cu = new RawCopper
            {
                Layer = k =>
                {
                    if (!k.EndsWith(".Cu", StringComparison.Ordinal)) return null;
                    if (k == "F.Cu") return ("Front copper (F.Cu)", 0, 0);
                    if (k == "B.Cu") return ("Back copper (B.Cu)", 1, 999);
                    var m = Regex.Match(k, @"^In(\d+)\.Cu$");
                    return m.Success ? ($"Inner {m.Groups[1].Value} ({k})", 2, int.Parse(m.Groups[1].Value)) : (k, 2, 500);
                }
            };
            string? NetOf(SNode n)
            {
                var net = n.Kid("net"); if (net == null) return null;
                var a = net.Atoms;
                if (a.Count >= 2) return a[1];
                if (a.Count == 1) return netNames.TryGetValue(a[0], out var nm) ? nm : int.TryParse(a[0], out _) ? null : a[0];
                return null;
            }
            (double X, double Y)? P(SNode g, string name) { var k = g.Kid(name); double x = Num(k?.Atom(0)), y = Num(k?.Atom(1)); return double.IsNaN(x) || double.IsNaN(y) ? null : (x, y); }
            foreach (var g in root.Kids("segment"))
            {
                if (P(g, "start") is not { } a || P(g, "end") is not { } b) continue;
                cu.Tracks.Add((g.Kid("layer")?.Atom(0) ?? "", a.X, a.Y, b.X, b.Y, Num(g.Kid("width")?.Atom(0)), NetOf(g)));
            }
            foreach (var g in root.Kids("arc"))
            {
                if (P(g, "start") is not { } a || P(g, "mid") is not { } m || P(g, "end") is not { } b) continue;
                var run = Arc3(a, m, b); string layer = g.Kid("layer")?.Atom(0) ?? "", net = NetOf(g) ?? ""; double w = Num(g.Kid("width")?.Atom(0));
                for (int i = 1; i < run.Count; i++) cu.Tracks.Add((layer, run[i - 1].X, run[i - 1].Y, run[i].X, run[i].Y, w, net.Length > 0 ? net : null));
            }
            foreach (var g in root.Kids("via"))
                if (P(g, "at") is { } at) cu.Vias.Add((at.X, at.Y, Num(g.Kid("size")?.Atom(0)), NetOf(g)));
            foreach (var z in root.Kids("zone"))
            {
                string? net = z.Kid("net_name")?.Atom(0) is string nn && nn.Length > 0 ? nn : NetOf(z);
                foreach (var fp in z.Kids("filled_polygon"))
                {
                    var layer = fp.Kid("layer")?.Atom(0) ?? z.Kid("layer")?.Atom(0) ?? "";
                    var pts = (fp.Kid("pts")?.Kids("xy") ?? Enumerable.Empty<SNode>()).Select(xy => (X: Num(xy.Atom(0)), Y: Num(xy.Atom(1)))).ToList();
                    if (pts.Count >= 3) cu.Zones.Add((layer, net, pts));
                }
            }
            return cu;
        }

        private static List<(double X, double Y)>? EdgePiece(SNode g, Func<double, double, (double X, double Y)> place)
        {
            (double X, double Y)? P(string name) { var k = g.Kid(name); double x = Num(k?.Atom(0)), y = Num(k?.Atom(1)); return double.IsNaN(x) || double.IsNaN(y) ? null : place(x, y); }
            var start = P("start"); var end = P("end"); var mid = P("mid"); var center = P("center");
            switch (g.Name)
            {
                case "gr_line" or "fp_line":
                    return start != null && end != null ? new() { start.Value, end.Value } : null;
                case "gr_rect" or "fp_rect":
                    if (start == null || end == null) return null;
                    { var a = start.Value; var b = end.Value; return new() { a, (b.X, a.Y), b, (a.X, b.Y), a }; }
                case "gr_circle" or "fp_circle":
                    if ((center ?? start) is not { } c || end is not { } e) return null;
                    { var l = Circle(c, Math.Sqrt((e.X - c.X) * (e.X - c.X) + (e.Y - c.Y) * (e.Y - c.Y))); l.Add(l[0]); return l; }
                case "gr_arc" or "fp_arc":
                    if (start != null && mid != null && end != null) return Arc3(start.Value, mid.Value, end.Value);

                    if (start is { } c5 && end is { } e5 && g.Kid("angle")?.Atom(0) is string an && !double.IsNaN(Num(an)))
                    {
                        double sweep = Num(an) * Math.PI / 180, r0 = Math.Sqrt((e5.X - c5.X) * (e5.X - c5.X) + (e5.Y - c5.Y) * (e5.Y - c5.Y));
                        double t0 = Math.Atan2(e5.Y - c5.Y, e5.X - c5.X);
                        int n = Math.Clamp((int)Math.Ceiling(Math.Abs(sweep) / (Math.PI / 18)), 2, 72);
                        return Enumerable.Range(0, n + 1).Select(i => (c5.X + r0 * Math.Cos(t0 + sweep * i / n), c5.Y + r0 * Math.Sin(t0 + sweep * i / n))).ToList();
                    }
                    return null;
                case "gr_poly" or "fp_poly":
                {
                    var pts = (g.Kid("pts")?.Kids("xy") ?? Enumerable.Empty<SNode>())
                        .Select(xy => (x: Num(xy.Atom(0)), y: Num(xy.Atom(1)))).Where(q => !double.IsNaN(q.x) && !double.IsNaN(q.y)).Select(q => place(q.x, q.y)).ToList();
                    if (pts.Count < 3) return null;
                    pts.Add(pts[0]);
                    return pts;
                }
                case "gr_curve":
                {
                    var pts = (g.Kid("pts")?.Kids("xy") ?? Enumerable.Empty<SNode>()).Select(xy => place(Num(xy.Atom(0)), Num(xy.Atom(1)))).ToList();
                    if (pts.Count != 4) return pts.Count >= 2 ? new() { pts[0], pts[^1] } : null;
                    var bez = new List<(double X, double Y)>();
                    for (int i = 0; i <= 16; i++)
                    {
                        double u = i / 16.0, a = (1 - u) * (1 - u) * (1 - u), b = 3 * u * (1 - u) * (1 - u), k3 = 3 * u * u * (1 - u), d = u * u * u;
                        bez.Add((a * pts[0].X + b * pts[1].X + k3 * pts[2].X + d * pts[3].X, a * pts[0].Y + b * pts[1].Y + k3 * pts[2].Y + d * pts[3].Y));
                    }
                    return bez;
                }
            }
            return null;
        }

        private ImportResult ParseEagle(string t)
        {
            System.Xml.Linq.XDocument doc;
            try
            {

                var set = new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null, MaxCharactersFromEntities = 0 };
                using var xr = XmlReader.Create(new StringReader(t), set);
                doc = System.Xml.Linq.XDocument.Load(xr);
            }
            catch (XmlException) { return Fail("eagle", "This Eagle board file couldn't be read (the XML is damaged)."); }
            var board = doc.Descendants("board").FirstOrDefault();
            if (board == null) return Fail("eagle", "This Eagle file has no board in it (it may be a schematic: open the .brd instead).");
            static string? A(System.Xml.Linq.XElement e, string n) => e.Attribute(n)?.Value;

            var pkgs = new Dictionary<string, List<(string name, double x, double y, double hx, double hy)>>(StringComparer.OrdinalIgnoreCase);
            foreach (var lib in board.Descendants("library"))
                foreach (var pk in lib.Descendants("package"))
                {
                    var list = new List<(string, double, double, double, double)>();
                    foreach (var smd in pk.Elements("smd"))
                        list.Add((A(smd, "name") ?? "", Num(A(smd, "x")), Num(A(smd, "y")), Num(A(smd, "dx")) / 2, Num(A(smd, "dy")) / 2));
                    foreach (var pad in pk.Elements("pad"))
                    {
                        double d = Num(A(pad, "diameter")); if (double.IsNaN(d)) d = Num(A(pad, "drill")) * 1.6; if (double.IsNaN(d)) d = 1.5;
                        list.Add((A(pad, "name") ?? "", Num(A(pad, "x")), Num(A(pad, "y")), d / 2, d / 2));
                    }
                    pkgs[(A(lib, "name") ?? "") + "\u0001" + (A(pk, "name") ?? "")] = list;
                }

            var nets = new Dictionary<string, List<(string pad, string net)>>(StringComparer.OrdinalIgnoreCase);
            foreach (var sig in board.Descendants("signal"))
                foreach (var cr in sig.Elements("contactref"))
                {
                    var el = A(cr, "element") ?? "";
                    if (!nets.TryGetValue(el, out var l)) nets[el] = l = new();
                    l.Add((A(cr, "pad") ?? "?", A(sig, "name") ?? ""));
                }
            var parts = new List<RawPart>();
            foreach (var e in board.Descendants("element"))
            {
                var rot = A(e, "rot") ?? "R0";
                bool mirror = rot.Contains('M');
                double ang = Num(Regex.Match(rot, @"[\d.]+").Value); if (double.IsNaN(ang)) ang = 0;
                var p = new RawPart
                {
                    Ref = A(e, "name") ?? "", X = Num(A(e, "x")), Y = Num(A(e, "y")), Rot = ang,
                    Side = mirror ? "Bottom" : "Top", Value = A(e, "value"), Package = A(e, "package"),
                    PartNumber = e.Elements("attribute").FirstOrDefault(a => Regex.IsMatch(A(a, "name") ?? "", @"^(MPN|PARTNO|PART_?NUMBER|MANUFACTURER_PART_NUMBER|MF_?PN)$", RegexOptions.IgnoreCase))?.Attribute("value")?.Value,
                };
                if (nets.TryGetValue(p.Ref, out var pn)) p.Pins.AddRange(pn);
                if (pkgs.TryGetValue((A(e, "library") ?? "") + "\u0001" + (A(e, "package") ?? ""), out var pads))
                    foreach (var (pname, px, py, hx, hy) in pads)
                    {
                        if (double.IsNaN(px) || double.IsNaN(py)) continue;
                        var (rx, ry) = Rot(mirror ? -px : px, py, mirror ? -ang : ang);
                        double ax = double.IsNaN(hx) ? 0 : hx, ay = double.IsNaN(hy) ? 0 : hy;
                        bool quarter = Math.Abs(Math.Round(ang / 90) % 2) == 1, square = Math.Abs(ang % 90) < 1;
                        double big = Math.Max(ax, ay);
                        p.AddPad(p.X + rx, p.Y + ry, square ? (quarter ? ay : ax) : big, square ? (quarter ? ax : ay) : big, pname, null);
                    }
                parts.Add(p);
            }

            var ol = new RawPart();
            var edge = new List<List<(double X, double Y)>>();
            foreach (var w in board.Element("plain")?.Elements("wire") ?? Enumerable.Empty<System.Xml.Linq.XElement>())
            {
                if (A(w, "layer") != "20") continue;
                (double X, double Y) a = (Num(A(w, "x1")), Num(A(w, "y1"))), b = (Num(A(w, "x2")), Num(A(w, "y2")));
                if (!double.IsFinite(a.X) || !double.IsFinite(a.Y) || !double.IsFinite(b.X) || !double.IsFinite(b.Y)) continue;
                ol.Extend(a.X, a.Y); ol.Extend(b.X, b.Y);
                double curve = Num(A(w, "curve"));
                if (double.IsFinite(curve) && Math.Abs(curve) > 0.5 && Math.Abs(curve) < 359.5)
                {

                    double cx = (a.X + b.X) / 2, cy = (a.Y + b.Y) / 2, dx = b.X - a.X, dy = b.Y - a.Y, len = Math.Sqrt(dx * dx + dy * dy);
                    double th = curve * Math.PI / 180, rad = len / 2 / Math.Sin(Math.Abs(th) / 2), sag = rad * (1 - Math.Cos(th / 2));
                    if (len > 0) { var m = (cx - dy / len * sag * Math.Sign(curve), cy + dx / len * sag * Math.Sign(curve)); edge.Add(Arc3(a, m, b)); continue; }
                }
                edge.Add(new() { a, b });
            }
            foreach (var c in board.Element("plain")?.Elements("circle") ?? Enumerable.Empty<System.Xml.Linq.XElement>())
                if (A(c, "layer") == "20" && Num(A(c, "radius")) is var rr && rr > 0)
                { var l = Circle((Num(A(c, "x")), Num(A(c, "y"))), rr); l.Add(l[0]); edge.Add(l); }

            var cu = new RawCopper
            {
                Layer = k => int.TryParse(k, out var n) && n >= 1 && n <= 16
                    ? (n == 1 ? ("Top copper", 0, 0) : n == 16 ? ("Bottom copper", 1, 99) : ($"Inner {n} (Route{n})", 2, n)) : null
            };
            foreach (var sig in board.Descendants("signal"))
            {
                var net = A(sig, "name");
                foreach (var w in sig.Elements("wire"))
                    cu.Tracks.Add((A(w, "layer") ?? "", Num(A(w, "x1")), Num(A(w, "y1")), Num(A(w, "x2")), Num(A(w, "y2")), Num(A(w, "width")), net));
                foreach (var v in sig.Elements("via"))
                {
                    double d = Num(A(v, "diameter")); if (!(d > 0)) d = Num(A(v, "drill")) * 1.8;
                    cu.Vias.Add((Num(A(v, "x")), Num(A(v, "y")), d, net));
                }
                foreach (var pg in sig.Elements("polygon"))
                {
                    var pts = pg.Elements("vertex").Select(vx => (X: Num(A(vx, "x")), Y: Num(A(vx, "y")))).ToList();
                    if (pts.Count >= 3) cu.Zones.Add((A(pg, "layer") ?? "", net, pts));
                }
            }
            return Build("eagle", "Eagle / Fusion 360 board", parts, 1.0, yUp: true, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null,
                         loops: ChainLoops(edge, 0.02), copper: cu);
        }

        private static Dictionary<string, string> PipeProps(string rec)
        {
            var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var kv in rec.Split('|'))
            {
                int eq = kv.IndexOf('=');
                if (eq > 0) d[kv[..eq].Trim()] = kv[(eq + 1)..].Trim();
            }
            return d;
        }

        private static RawPart? AltiumComponent(Dictionary<string, string> p)
        {
            p.TryGetValue("SOURCEDESIGNATOR", out var des);
            if (string.IsNullOrWhiteSpace(des)) p.TryGetValue("DESIGNATOR", out des);
            double x = Num(p.GetValueOrDefault("X")), y = Num(p.GetValueOrDefault("Y"));
            if (double.IsNaN(x) || double.IsNaN(y)) return null;
            var layer = p.GetValueOrDefault("LAYER") ?? "";
            return new RawPart
            {
                Ref = des ?? "", X = x, Y = y, Rot = Num(p.GetValueOrDefault("ROTATION")) is var r && !double.IsNaN(r) ? r : null,
                Side = layer.StartsWith("BOTTOM", StringComparison.OrdinalIgnoreCase) ? "Bottom" : "Top",
                Package = p.GetValueOrDefault("PATTERN"),
                Value = p.GetValueOrDefault("COMMENT") ?? p.GetValueOrDefault("SOURCEDESCRIPTION"),
                PartNumber = p.GetValueOrDefault("SOURCELIBREFERENCE"),
            };
        }

        private ImportResult ParseAltiumAscii(string t)
        {
            var parts = new List<RawPart>();
            var byIndex = new List<RawPart?>();
            var netNames = new List<string>();
            var pads = new List<Dictionary<string, string>>();
            var texts = new List<Dictionary<string, string>>();
            var ol = new RawPart();
            foreach (var line in SplitLines(t))
            {
                if (!line.Contains("|RECORD=", StringComparison.OrdinalIgnoreCase)) continue;
                var p = PipeProps(line);
                switch ((p.GetValueOrDefault("RECORD") ?? "").ToUpperInvariant())
                {
                    case "COMPONENT": var c = AltiumComponent(p); byIndex.Add(c); if (c != null) parts.Add(c); break;
                    case "NET": netNames.Add(p.GetValueOrDefault("NAME") ?? ""); break;
                    case "PAD": pads.Add(p); break;
                    case "TEXT": texts.Add(p); break;
                    case "BOARD":
                        for (int i = 0; i < 2000 && p.ContainsKey("VX" + i); i++) ol.Extend(Num(p["VX" + i]), Num(p.GetValueOrDefault("VY" + i)));
                        break;
                }
            }

            foreach (var tx in texts)
                if (int.TryParse(tx.GetValueOrDefault("COMPONENT"), out var ci) && ci >= 0 && ci < byIndex.Count && byIndex[ci] is RawPart rp)
                {
                    var text = tx.GetValueOrDefault("TEXT");
                    if (string.IsNullOrWhiteSpace(text)) continue;
                    if (tx.GetValueOrDefault("ISDESIGNATOR")?.ToUpperInvariant() == "TRUE" && string.IsNullOrWhiteSpace(rp.Ref)) rp.Ref = text;
                    if (tx.GetValueOrDefault("ISCOMMENT")?.ToUpperInvariant() == "TRUE" && !text.StartsWith('=')) rp.Value = text;
                }
            foreach (var pd in pads)
            {
                if (!int.TryParse(pd.GetValueOrDefault("COMPONENT"), out var ci) || ci < 0 || ci >= byIndex.Count || byIndex[ci] is not RawPart rp) continue;
                double x = Num(pd.GetValueOrDefault("X")), y = Num(pd.GetValueOrDefault("Y"));
                if (double.IsNaN(x) || double.IsNaN(y)) continue;
                double w = Num(pd.GetValueOrDefault("XSIZE") ?? pd.GetValueOrDefault("TOPXSIZE")), h = Num(pd.GetValueOrDefault("YSIZE") ?? pd.GetValueOrDefault("TOPYSIZE"));
                string? padNet = int.TryParse(pd.GetValueOrDefault("NET"), out var ni) && ni >= 0 && ni < netNames.Count ? netNames[ni] : null;
                rp.AddPad(x, y, double.IsNaN(w) ? 0 : w / 2, double.IsNaN(h) ? 0 : h / 2, pd.GetValueOrDefault("NAME") ?? "?", padNet ?? "");
                if (padNet != null) rp.Pins.Add((pd.GetValueOrDefault("NAME") ?? "?", padNet));
            }
            return Build("altium-ascii", "Altium / Protel ASCII PCB", parts, 39.37, yUp: true, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null);
        }

        private ImportResult ParseAltiumBinary(byte[] data)
        {
            Dictionary<string, byte[]> streams;
            try { streams = Cfb.ReadStreams(data, "Components6/Data", "Board6/Data", "FileHeader"); }
            catch (Exception) { return Fail("ole", "This looks like an Altium / Protel or other Windows compound file, but it couldn't be opened."); }
            if (!streams.TryGetValue("Components6/Data", out var comp))
                return Fail("ole", "This is a binary design file (Altium / Protel / OrCAD or similar) without a component list that can be read. " +
                    "Export a pick-and-place file, or save the PCB as ASCII, and upload that. " + SupportedList);
            var parts = new List<RawPart>();
            foreach (var rec in TextRecords(comp))
                if (AltiumComponent(PipeProps(rec)) is RawPart p) parts.Add(p);
            var ol = new RawPart();
            if (streams.TryGetValue("Board6/Data", out var brd))
                foreach (var rec in TextRecords(brd))
                {
                    var p = PipeProps(rec);
                    for (int i = 0; i < 2000 && p.ContainsKey("VX" + i); i++) ol.Extend(Num(p["VX" + i]), Num(p.GetValueOrDefault("VY" + i)));
                }
            var res = Build("altium", "Altium Designer PCB", parts, 39.37, yUp: true, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null,
                new List<string> { "Altium's binary file keeps pads and nets in a form that isn't read here, so part sizes are estimated from their footprints and no nets are filled in. For nets, save the PCB as ASCII in Altium (File, Save As, PCB ASCII) and open that." });
            return res;
        }

        private static IEnumerable<string> TextRecords(byte[] s)
        {
            var text = Encoding.Latin1.GetString(s);
            foreach (Match m in Regex.Matches(text, @"\|[^\x00]{8,}"))
                if (m.Value.Contains('=')) yield return m.Value;
        }

        private static class Cfb
        {
            public static Dictionary<string, byte[]> ReadStreams(byte[] f, params string[] paths)
            {
                int ss = 1 << BitConverter.ToUInt16(f, 0x1E), mss = 1 << BitConverter.ToUInt16(f, 0x20);
                if (ss is not (512 or 4096) || mss != 64) throw new InvalidDataException();
                int nFat = BitConverter.ToInt32(f, 0x2C), dirStart = BitConverter.ToInt32(f, 0x30);
                uint cutoff = BitConverter.ToUInt32(f, 0x38);
                int miniFatStart = BitConverter.ToInt32(f, 0x3C), difatStart = BitConverter.ToInt32(f, 0x44), nDifat = BitConverter.ToInt32(f, 0x48);
                byte[] Sector(int id)
                {
                    long off = (long)(id + 1) * ss;
                    if (id < 0 || off + ss > f.Length) throw new InvalidDataException();
                    return f.AsSpan((int)off, ss).ToArray();
                }

                var fatSecs = new List<int>();
                for (int i = 0; i < 109 && fatSecs.Count < nFat; i++) { int v = BitConverter.ToInt32(f, 0x4C + i * 4); if (v >= 0) fatSecs.Add(v); }
                for (int d = difatStart, k = 0; d >= 0 && k < nDifat && k < 10000; k++)
                {
                    var sec = Sector(d);
                    for (int i = 0; i < ss / 4 - 1 && fatSecs.Count < nFat; i++) { int v = BitConverter.ToInt32(sec, i * 4); if (v >= 0) fatSecs.Add(v); }
                    d = BitConverter.ToInt32(sec, ss - 4);
                }
                var fat = new int[fatSecs.Count * ss / 4];
                for (int i = 0; i < fatSecs.Count; i++) Buffer.BlockCopy(Sector(fatSecs[i]), 0, fat, i * ss, ss);
                byte[] Chain(int start, long size, int[] table, Func<int, byte[]> read, int unit)
                {
                    using var ms = new MemoryStream();
                    var seen = new HashSet<int>();
                    for (int s = start; s >= 0 && ms.Length < size; s = s < table.Length ? table[s] : -2)
                    {
                        if (!seen.Add(s) || seen.Count > 2_000_000) throw new InvalidDataException();
                        ms.Write(read(s), 0, unit);
                    }
                    var all = ms.ToArray();
                    return all.Length > size ? all[..(int)size] : all;
                }
                var dir = Chain(dirStart, long.MaxValue / 4, fat, Sector, ss);
                int nEntries = dir.Length / 128;
                string Name(int e) { int len = BitConverter.ToUInt16(dir, e * 128 + 0x40); return len >= 2 ? Encoding.Unicode.GetString(dir, e * 128, Math.Min(len - 2, 62)) : ""; }
                int Type(int e) => dir[e * 128 + 0x42];
                int Left(int e) => BitConverter.ToInt32(dir, e * 128 + 0x44);
                int Right(int e) => BitConverter.ToInt32(dir, e * 128 + 0x48);
                int Child(int e) => BitConverter.ToInt32(dir, e * 128 + 0x4C);
                int Start(int e) => BitConverter.ToInt32(dir, e * 128 + 0x74);
                long Size(int e) => (long)BitConverter.ToUInt32(dir, e * 128 + 0x78);
                if (nEntries == 0 || Type(0) != 5) throw new InvalidDataException();

                byte[]? mini = null; int[]? miniFat = null;
                byte[] ReadStream(int e)
                {
                    long size = Size(e);
                    if (size > 200_000_000) throw new InvalidDataException();
                    if (size >= cutoff) return Chain(Start(e), size, fat, Sector, ss);
                    if (mini == null)
                    {
                        mini = Chain(Start(0), Size(0), fat, Sector, ss);
                        var mf = miniFatStart >= 0 ? Chain(miniFatStart, long.MaxValue / 4, fat, Sector, ss) : Array.Empty<byte>();
                        miniFat = new int[mf.Length / 4]; Buffer.BlockCopy(mf, 0, miniFat, 0, miniFat.Length * 4);
                    }
                    var m = mini; var mfat = miniFat!;
                    return Chain(Start(e), size, mfat, id => { long o = (long)id * mss; if (o + mss > m.Length) throw new InvalidDataException(); return m.AsSpan((int)o, mss).ToArray(); }, mss);
                }
                int Find(int storage, string name)
                {
                    var stack = new Stack<int>(); var seen = new HashSet<int>();
                    int c = Child(storage); if (c >= 0) stack.Push(c);
                    while (stack.Count > 0)
                    {
                        int e = stack.Pop();
                        if (e < 0 || e >= nEntries || !seen.Add(e)) continue;
                        if (string.Equals(Name(e), name, StringComparison.OrdinalIgnoreCase)) return e;
                        stack.Push(Left(e)); stack.Push(Right(e));
                    }
                    return -1;
                }
                var res = new Dictionary<string, byte[]>();
                foreach (var path in paths)
                {
                    int e = 0;
                    foreach (var seg in path.Split('/')) { e = Find(e, seg); if (e < 0) break; }
                    if (e > 0 && Type(e) == 2) res[path] = ReadStream(e);
                }
                return res;
            }
        }

        private ImportResult ParsePads(string t)
        {
            var lines = SplitLines(t);
            var hdr = lines.FirstOrDefault()?.ToUpperInvariant() ?? "";
            double upm = hdr.Contains("MILS") ? 39.37 : hdr.Contains("METRIC") || hdr.Contains("-MM") ? 1 : hdr.Contains("INCH") ? 0.03937 : hdr.Contains("BASIC") ? 1500 : 39.37;
            var parts = new Dictionary<string, RawPart>(StringComparer.OrdinalIgnoreCase);
            var order = new List<RawPart>();
            string section = "";
            string? signal = null;
            foreach (var raw in lines)
            {
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith("*REMARK*", StringComparison.OrdinalIgnoreCase)) continue;
                if (line.StartsWith('*'))
                {
                    int close = line.IndexOf('*', 1);
                    if (close > 0)
                    {
                        section = line[1..close].ToUpperInvariant();
                        signal = section == "SIGNAL" ? line[(close + 1)..].Trim().Split(' ', '\t').FirstOrDefault() : null;
                        continue;
                    }
                }
                var tok = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (section == "PART" && tok.Length >= 7 && TryNum(tok[2], out var x) && TryNum(tok[3], out var y) && TryNum(tok[4], out var ori)
                    && (tok[6] == "N" || tok[6] == "M") && !parts.ContainsKey(tok[0]))
                {
                    var type = tok[1]; int at = type.IndexOf('@');
                    var p = new RawPart
                    {
                        Ref = tok[0], X = x, Y = y, Rot = ori, Side = tok[6] == "M" ? "Bottom" : "Top",
                        Value = at > 0 ? type[..at] : type, Package = at > 0 ? type[(at + 1)..] : null,
                    };
                    parts[p.Ref] = p; order.Add(p);
                }
                else if (section == "SIGNAL" && signal != null)
                {
                    foreach (var tk in tok)
                    {
                        int dot = tk.LastIndexOf('.');
                        if (dot > 0 && parts.TryGetValue(tk[..dot], out var p)) p.Pins.Add((tk[(dot + 1)..], signal));
                    }
                }
            }
            foreach (var p in order) { var seenPins = p.Pins.Distinct().ToList(); p.Pins.Clear(); p.Pins.AddRange(seenPins); }
            return Build("pads", "PADS ASCII", order, upm, yUp: true);
        }

        private ImportResult ParseGenCad(string t)
        {
            double upm = 1;
            var parts = new List<RawPart>();
            var byRef = new Dictionary<string, RawPart>(StringComparer.OrdinalIgnoreCase);
            var shapes = new Dictionary<string, List<(string pin, double x, double y)>>(StringComparer.OrdinalIgnoreCase);
            var devices = new Dictionary<string, (string? part, string? value, string? pkg)>(StringComparer.OrdinalIgnoreCase);
            var ol = new RawPart();
            string section = "";
            RawPart? cur = null; string? curShape = null, curDevice = null, curSignal = null, curShapeName = null;
            bool mirrorShape = false;
            var shapeOf = new Dictionary<RawPart, (string shape, bool mirror)>();
            foreach (var raw in SplitLines(t))
            {
                var line = raw.Trim();
                if (line.Length == 0) continue;
                if (line.StartsWith('$')) { section = line.ToUpperInvariant(); cur = null; curShape = curDevice = curSignal = null; continue; }
                var tok = Tokens(line);
                if (tok.Count == 0) continue;
                var kw = tok[0].ToUpperInvariant();
                switch (section)
                {
                    case "$HEADER":
                        if (kw == "UNITS" && tok.Count > 1)
                            upm = tok[1].ToUpperInvariant() switch { "INCH" => 0.03937, "MM" or "METRIC" => 1, "THOU" or "MIL" => 39.37, "USER" or "USERCM" => 0.1, "USERMM" => 1, _ => 1 };
                        break;
                    case "$BOARD":
                        if (kw is "LINE" && tok.Count >= 5) { ol.Extend(Num(tok[1]), Num(tok[2])); ol.Extend(Num(tok[3]), Num(tok[4])); }
                        else if (kw is "RECTANGLE" && tok.Count >= 5) { ol.Extend(Num(tok[1]), Num(tok[2])); ol.Extend(Num(tok[1]) + Num(tok[3]), Num(tok[2]) + Num(tok[4])); }
                        break;
                    case "$SHAPES":
                        if (kw == "SHAPE" && tok.Count > 1) { curShape = tok[1]; shapes[curShape] = new(); }
                        else if (kw == "PIN" && curShape != null && tok.Count >= 5) shapes[curShape].Add((tok[1], Num(tok[3]), Num(tok[4])));
                        break;
                    case "$DEVICES":
                        if (kw == "DEVICE" && tok.Count > 1) { curDevice = tok[1]; devices[curDevice] = (null, null, null); }
                        else if (curDevice != null && tok.Count > 1)
                        {
                            var d = devices[curDevice];
                            if (kw == "PART") d.part = tok[1]; else if (kw == "VALUE") d.value = tok[1]; else if (kw == "PACKAGE") d.pkg = tok[1];
                            devices[curDevice] = d;
                        }
                        break;
                    case "$COMPONENTS":
                        if (kw == "COMPONENT" && tok.Count > 1) { cur = new RawPart { Ref = tok[1], X = double.NaN, Y = double.NaN, Side = "Top" }; parts.Add(cur); byRef[cur.Ref] = cur; mirrorShape = false; curShapeName = null; }
                        else if (cur != null)
                        {
                            if (kw == "PLACE" && tok.Count >= 3) { cur.X = Num(tok[1]); cur.Y = Num(tok[2]); }
                            else if (kw == "LAYER" && tok.Count > 1) cur.Side = tok[1].ToUpperInvariant().StartsWith("BOT") ? "Bottom" : "Top";
                            else if (kw == "ROTATION" && tok.Count > 1) cur.Rot = Num(tok[1]);
                            else if (kw == "SHAPE" && tok.Count > 1) { curShapeName = tok[1]; mirrorShape = tok.Count > 2 && tok[2].ToUpperInvariant().StartsWith("MIRROR"); shapeOf[cur] = (curShapeName, mirrorShape); cur.Package = tok[1]; }
                            else if (kw == "DEVICE" && tok.Count > 1 && devices.TryGetValue(tok[1], out var dv))
                            { cur.PartNumber = dv.part ?? tok[1]; cur.Value = dv.value; cur.Package = dv.pkg ?? cur.Package; }
                            else if (kw == "DEVICE" && tok.Count > 1) cur.PartNumber = tok[1];
                        }
                        break;
                    case "$SIGNALS":
                        if (kw == "SIGNAL" && tok.Count > 1) curSignal = tok[1];
                        else if (kw == "NODE" && curSignal != null && tok.Count >= 3 && byRef.TryGetValue(tok[1], out var np)) np.Pins.Add((tok[2], curSignal));
                        break;
                }
            }

            foreach (var p in parts.Where(p => p.PartNumber != null && devices.TryGetValue(p.PartNumber, out _)))
            { var dv = devices[p.PartNumber!]; p.Value ??= dv.value; if (dv.part != null) p.PartNumber = dv.part; }
            foreach (var (p, (shape, mir)) in shapeOf)
                if (shapes.TryGetValue(shape, out var pins) && double.IsFinite(p.X))
                    foreach (var (pname, px, py) in pins)
                    {
                        if (double.IsNaN(px) || double.IsNaN(py)) continue;
                        var (rx, ry) = Rot(mir ? -px : px, py, p.Rot ?? 0);
                        p.AddPad(p.X + rx, p.Y + ry, 0, 0, pname, null);
                    }
            return Build("gencad", "GenCAD", parts, upm, yUp: true, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null);
        }

        private static List<string> Tokens(string line)
        {
            var res = new List<string>();
            foreach (Match m in Regex.Matches(line, "\"([^\"]*)\"|(\\S+)")) res.Add(m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value);
            return res;
        }

        private ImportResult ParseAllegroExtract(string t)
        {
            var parts = new Dictionary<string, RawPart>(StringComparer.OrdinalIgnoreCase);
            var order = new List<RawPart>();
            List<string>? cols = null;
            foreach (var raw in SplitLines(t))
            {
                if (raw.StartsWith("A!")) { cols = raw.Split('!').Select(c => c.Trim().ToUpperInvariant()).ToList(); continue; }
                if (!raw.StartsWith("S!") || cols == null) continue;
                var cells = raw.Split('!');
                string? C(params string[] names) { foreach (var n in names) { int i = cols.IndexOf(n); if (i >= 0 && i < cells.Length && cells[i].Trim().Length > 0) return cells[i].Trim(); } return null; }
                var refd = C("REFDES", "COMP_REFDES");
                if (refd == null) continue;
                if (!parts.TryGetValue(refd, out var p))
                {
                    p = new RawPart { Ref = refd, X = Num(C("SYM_X", "SYM_CENTER_X")), Y = Num(C("SYM_Y", "SYM_CENTER_Y")), Rot = Num(C("SYM_ROTATE")) is var r && !double.IsNaN(r) ? r : null };
                    var mir = (C("SYM_MIRROR") ?? "").ToUpperInvariant();
                    p.Side = mir is "YES" or "Y" or "TRUE" ? "Bottom" : "Top";
                    p.Value = C("COMP_VALUE"); p.Package = C("COMP_PACKAGE", "SYM_NAME"); p.PartNumber = C("COMP_DEVICE_TYPE", "COMP_PART_NUMBER");
                    parts[refd] = p; order.Add(p);
                }
                double px = Num(C("PIN_X")), py = Num(C("PIN_Y"));
                var pin = C("PIN_NUMBER", "PIN_NAME"); var net = C("NET_NAME");
                if (!double.IsNaN(px) && !double.IsNaN(py)) p.AddPad(px, py, 0, 0, pin ?? "?", net ?? "");
                if (pin != null && net != null) p.Pins.Add((pin, net));
            }

            foreach (var p in order.Where(p => double.IsNaN(p.X) && !double.IsNaN(p.MinX))) { p.X = (p.MinX + p.MaxX) / 2; p.Y = (p.MinY + p.MaxY) / 2; }

            bool mm = Regex.IsMatch(t, @"\b(MM|MILLIMET(ER|RE)S?)\b", RegexOptions.IgnoreCase);
            double span = order.Count == 0 ? 0 : order.Where(p => !double.IsNaN(p.X)).Select(p => Math.Abs(p.X) + Math.Abs(p.Y)).DefaultIfEmpty(0).Max();
            var upm = !mm && (Regex.IsMatch(t, @"\bMILS?\b", RegexOptions.IgnoreCase) || span > 1500) ? 39.37 : 1;
            return Build("allegro-extract", "Allegro extract", order, upm, yUp: true, unitsSure: mm || Regex.IsMatch(t, @"\bMILS?\b", RegexOptions.IgnoreCase));
        }

        private ImportResult ParseIpc356(string t)
        {
            var parts = new Dictionary<string, RawPart>(StringComparer.OrdinalIgnoreCase);
            var order = new List<RawPart>();
            double upm = 39.37 * 10;
            foreach (var raw in SplitLines(t))
            {
                if (raw.StartsWith("P ") && raw.Contains("UNITS", StringComparison.OrdinalIgnoreCase))
                    upm = raw.Contains("CUST 1") || raw.Contains("SI") ? 1000 : raw.Contains("CUST 2") ? 39.37 * 10 : upm;
                if (raw.Length < 30 || raw[0] != '3' || raw[2] != '7') continue;
                string net = raw.Length > 17 ? raw.Substring(3, 14).Trim() : "";
                var m = Regex.Match(raw.Length > 20 ? raw[20..] : "", @"^\s*([^\s-]+)\s*-\s*(\S+)");
                var xy = Regex.Match(raw, @"X([+-]?\d+)\s*Y([+-]?\d+)");
                if (!m.Success || !xy.Success) continue;
                var refd = m.Groups[1].Value;
                if (refd.Equals("VIA", StringComparison.OrdinalIgnoreCase)) continue;
                double x = Num(xy.Groups[1].Value), y = Num(xy.Groups[2].Value);
                var acc = Regex.Match(raw, @"A(\d\d)");
                if (!parts.TryGetValue(refd, out var p)) { p = new RawPart { Ref = refd, X = x, Y = y, Side = "Top" }; parts[refd] = p; order.Add(p); }
                if (acc.Success && acc.Groups[1].Value != "00" && acc.Groups[1].Value != "01") p.Side = "Bottom";
                p.AddPad(x, y, 0, 0, m.Groups[2].Value, net);
                if (net.Length > 0 && !net.StartsWith("N/C", StringComparison.OrdinalIgnoreCase)) p.Pins.Add((m.Groups[2].Value, net));
            }
            foreach (var p in order) { p.X = (p.MinX + p.MaxX) / 2; p.Y = (p.MinY + p.MaxY) / 2; }
            return Build("ipc-356", "IPC-D-356 netlist", order, upm, yUp: true, notes: new List<string> { "IPC-D-356 only gives the test point of each pin, so part outlines are drawn round their pins." });
        }

        private ImportResult? TryCentroid(string t)
        {
            var lines = SplitLines(t);
            for (int h = 0; h < Math.Min(lines.Count, 40); h++)
            {
                var line = lines[h].Trim();
                if (line.Length == 0) continue;
                bool hashHeader = line.StartsWith('#');
                var body = hashHeader ? line.TrimStart('#').Trim() : line;
                char delim = body.Contains('\t') ? '\t' : body.Contains(',') ? ',' : body.Contains(';') ? ';' : ' ';
                var header = SplitRow(body, delim).Select(c => Regex.Replace(c.ToLowerInvariant(), @"[\s_\-\.]|\(.*?\)|\[.*?\]", "")).ToList();
                int Col(params string[] n) => header.FindIndex(c => n.Contains(c));
                int iRef = Col("designator", "refdes", "ref", "reference", "part", "component", "name", "partdesignator", "refdesignator");
                int iX = Col("midx", "x", "posx", "centerx", "centrex", "refx", "locationx", "xloc", "xpos", "xcoord");
                int iY = Col("midy", "y", "posy", "centery", "centrey", "refy", "locationy", "yloc", "ypos", "ycoord");
                if (iRef < 0 || iX < 0 || iY < 0) continue;
                int iSide = Col("layer", "side", "tb", "placement", "mirror");
                int iRot = Col("rotation", "rot", "angle", "orientation");
                int iVal = Col("value", "val", "comment");
                int iPkg = Col("footprint", "package", "pattern", "pkg");
                int iPn = Col("mpn", "partnumber", "manufacturerpartnumber", "partno", "pn");
                bool mils = Regex.IsMatch(string.Join(" ", lines.Take(h + 1)), @"\bmils?\b", RegexOptions.IgnoreCase)
                            || lines.Skip(h + 1).Take(5).Any(l => Regex.IsMatch(l, @"\d\s*mils?\b", RegexOptions.IgnoreCase));
                var parts = new List<RawPart>();
                for (int i = h + 1; i < lines.Count; i++)
                {
                    var row = lines[i].Trim();
                    if (row.Length == 0 || row.StartsWith('#') || row.StartsWith("##")) continue;
                    var c = SplitRow(row, delim);
                    string Cell(int k) => k >= 0 && k < c.Count ? c[k] : "";
                    if (!TryNum(Cell(iX), out var x) || !TryNum(Cell(iY), out var y)) continue;
                    parts.Add(new RawPart
                    {
                        Ref = Cell(iRef), X = x, Y = y,
                        Side = NormSide(Cell(iSide)) ?? "Top",
                        Rot = TryNum(Cell(iRot), out var r) ? r : null,
                        Value = Blank(Cell(iVal)), Package = Blank(Cell(iPkg)), PartNumber = Blank(Cell(iPn)),
                    });
                }
                if (parts.Count == 0) continue;
                if (mils) foreach (var p in parts) { p.X /= 39.37; p.Y /= 39.37; }
                var res = Build("pick-and-place", "pick-and-place / centroid", parts, 1.0, yUp: true,
                    notes: new List<string> { "Pick-and-place files give each part's centre only, so part sizes are estimated from their footprints." });
                return res;
            }
            return null;
        }

        private static List<string> SplitRow(string row, char delim)
        {
            if (delim == ' ') return Regex.Split(row.Trim(), @"\s+").Select(s => s.Trim('"')).ToList();
            var res = new List<string>(); var sb = new StringBuilder(); bool q = false;
            for (int i = 0; i < row.Length; i++)
            {
                char ch = row[i];
                if (ch == '"') { if (q && i + 1 < row.Length && row[i + 1] == '"') { sb.Append('"'); i++; } else q = !q; }
                else if (ch == delim && !q) { res.Add(sb.ToString().Trim()); sb.Clear(); }
                else sb.Append(ch);
            }
            res.Add(sb.ToString().Trim());
            return res;
        }
    }
}
