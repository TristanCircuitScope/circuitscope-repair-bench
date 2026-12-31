using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace RepairBench.Boards
{
    public partial class BoardViewImportService
    {
        private ImportResult? TryMoreText(string t, string head, string lead)
        {
            if (head.Contains("<IPC-2581", StringComparison.Ordinal)) return ParseIpc2581(t);
            if (lead.StartsWith("{", StringComparison.Ordinal) && head.Contains("\"docType\"", StringComparison.Ordinal) && (t.Contains("LIB~", StringComparison.Ordinal) || t.Contains("TRACK~", StringComparison.Ordinal)))
                return ParseEasyEdaStd(t);
            if (head.Contains("BVRAW_FORMAT_3", StringComparison.Ordinal)) return ParseBvr3(t);
            if (head.Contains("BVRAW_FORMAT_1", StringComparison.Ordinal)) return ParseBvr1(t);
            return null;
        }

        private static List<(double X, double Y)> ArcCentre((double X, double Y) a, (double X, double Y) b, (double X, double Y) c, bool clockwise)
        {
            double r = Math.Sqrt((a.X - c.X) * (a.X - c.X) + (a.Y - c.Y) * (a.Y - c.Y));
            double a0 = Math.Atan2(a.Y - c.Y, a.X - c.X), a1 = Math.Atan2(b.Y - c.Y, b.X - c.X);
            if (clockwise) { while (a1 >= a0) a1 -= 2 * Math.PI; } else { while (a1 <= a0) a1 += 2 * Math.PI; }
            double sweep = a1 - a0;
            int n = Math.Clamp((int)Math.Ceiling(Math.Abs(sweep) / (Math.PI / 18)), 2, 72);
            var pts = Enumerable.Range(0, n + 1).Select(i => (c.X + r * Math.Cos(a0 + sweep * i / n), c.Y + r * Math.Sin(a0 + sweep * i / n))).ToList();
            pts[0] = a; pts[^1] = b;
            return pts;
        }
        private static List<(double X, double Y)> SvgArc(double x1, double y1, double rx, double ry, double phiDeg, bool large, bool sweep, double x2, double y2)
        {
            if (rx == 0 || ry == 0 || (x1 == x2 && y1 == y2)) return new() { (x1, y1), (x2, y2) };
            double phi = phiDeg * Math.PI / 180, cs = Math.Cos(phi), sn = Math.Sin(phi);
            double dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, x1p = cs * dx + sn * dy, y1p = -sn * dx + cs * dy;
            rx = Math.Abs(rx); ry = Math.Abs(ry);
            double lam = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
            if (lam > 1) { rx *= Math.Sqrt(lam); ry *= Math.Sqrt(lam); }
            double num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
            double k = (large == sweep ? -1 : 1) * Math.Sqrt(Math.Max(0, num / den));
            double cxp = k * rx * y1p / ry, cyp = -k * ry * x1p / rx;
            double cx = cs * cxp - sn * cyp + (x1 + x2) / 2, cy = sn * cxp + cs * cyp + (y1 + y2) / 2;
            double Ang(double ux, double uy, double vx, double vy) { double d = Math.Atan2(ux * vy - uy * vx, ux * vx + uy * vy); return d; }
            double t1 = Ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry), dt = Ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
            if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
            int n = Math.Clamp((int)Math.Ceiling(Math.Abs(dt) / (Math.PI / 18)), 2, 72);
            var pts = new List<(double X, double Y)>();
            for (int i = 0; i <= n; i++)
            {
                double a = t1 + dt * i / n, ex = rx * Math.Cos(a), ey = ry * Math.Sin(a);
                pts.Add((cs * ex - sn * ey + cx, sn * ex + cs * ey + cy));
            }
            pts[0] = (x1, y1); pts[^1] = (x2, y2);
            return pts;
        }
        private static List<List<(double X, double Y)>> SvgPathRuns(string d)
        {
            var runs = new List<List<(double X, double Y)>>();
            var tok = Regex.Matches(d ?? "", @"[MLAZCHVmlazchv]|-?\d*\.?\d+(?:[eE][-+]?\d+)?").Select(m => m.Value).ToList();
            List<(double X, double Y)>? cur = null; char cmd = 'M'; int i = 0;
            double N() => i < tok.Count && double.TryParse(tok[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? (i++ >= 0 ? v : v) : double.NaN;
            while (i < tok.Count)
            {
                if (char.IsLetter(tok[i][0])) { cmd = char.ToUpperInvariant(tok[i][0]); i++; if (cmd == 'Z') { if (cur is { Count: > 0 }) cur.Add(cur[0]); cur = null; } continue; }
                switch (cmd)
                {
                    case 'M': { double x = N(), y = N(); if (double.IsNaN(y)) return runs; cur = new() { (x, y) }; runs.Add(cur); cmd = 'L'; break; }
                    case 'L': { double x = N(), y = N(); if (double.IsNaN(y)) return runs; if (cur == null) { cur = new(); runs.Add(cur); } cur.Add((x, y)); break; }
                    case 'A':
                    {
                        double rx = N(), ry = N(), rot = N(), la = N(), sw = N(), x = N(), y = N();
                        if (double.IsNaN(y)) return runs;
                        if (cur == null || cur.Count == 0) { cur = new() { (x, y) }; runs.Add(cur); break; }
                        var p0 = cur[^1]; cur.AddRange(SvgArc(p0.X, p0.Y, rx, ry, rot, la != 0, sw != 0, x, y).Skip(1));
                        break;
                    }
                    case 'C': { double a = N(), b = N(), c = N(), e = N(), x = N(), y = N(); if (double.IsNaN(y)) return runs; cur ??= new(); if (cur.Count == 0) runs.Add(cur); cur.Add((x, y)); break; }
                    case 'H': { double x = N(); if (cur is { Count: > 0 }) cur.Add((x, cur[^1].Y)); break; }
                    case 'V': { double y = N(); if (cur is { Count: > 0 }) cur.Add((cur[^1].X, y)); break; }
                    default: i++; break;
                }
            }
            return runs;
        }
        private static XmlReaderSettings SafeXml => new() { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null, MaxCharactersFromEntities = 1024 };
        private static IEnumerable<XElement> Kids(XElement e, string local) => e.Elements().Where(x => x.Name.LocalName == local);
        private static IEnumerable<XElement> All(XContainer e, string local) => e.Descendants().Where(x => x.Name.LocalName == local);
        private static string? At(XElement? e, string name) => e?.Attribute(name)?.Value;

        private ImportResult ParseIpc2581(string t)
        {
            XDocument doc;
            try { using var xr = XmlReader.Create(new StringReader(t), SafeXml); doc = XDocument.Load(xr); }
            catch (XmlException) { return Fail("ipc2581", "This IPC-2581 file couldn't be read (the XML is damaged)."); }
            var root = doc.Root!;
            var units = At(All(root, "CadHeader").FirstOrDefault(), "units") ?? "INCH";
            double upm = units.ToUpperInvariant() switch { "MILLIMETER" => 1, "MICRON" => 1000, "MILS" or "MIL" => 1 / 0.0254, _ => 1 / 25.4 };

            var shape = new Dictionary<string, (double W, double H)>(StringComparer.Ordinal);
            foreach (var en in All(root, "EntryStandard"))
            {
                var s = en.Elements().FirstOrDefault(); if (s == null || At(en, "id") is not string id) continue;
                double d = Num(At(s, "diameter")), w = Num(At(s, "width")), h = Num(At(s, "height"));
                shape[id] = double.IsFinite(d) ? (d, d) : (double.IsFinite(w) ? w : 0, double.IsFinite(h) ? h : (double.IsFinite(w) ? w : 0));
            }
            var lineW = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var en in All(root, "EntryLineDesc"))
                if (At(en, "id") is string id && Num(At(Kids(en, "LineDesc").FirstOrDefault(), "lineWidth")) is var lw && double.IsFinite(lw)) lineW[id] = lw;
            double WidthOf(XElement el)
            {
                var r = Kids(el, "LineDescRef").FirstOrDefault(); if (r != null && At(r, "id") is string id && lineW.TryGetValue(id, out var w)) return w;
                var ld = Kids(el, "LineDesc").FirstOrDefault(); return ld != null ? Num(At(ld, "lineWidth")) : double.NaN;
            }

            var layerInfo = new Dictionary<string, (string Func, string Side, int Order)>(StringComparer.OrdinalIgnoreCase);
            int ord = 0;
            foreach (var l in All(root, "Layer")) if (At(l, "name") is string n) layerInfo[n] = ((At(l, "layerFunction") ?? "").ToUpperInvariant(), (At(l, "side") ?? "").ToUpperInvariant(), ord++);
            bool IsCopper(string? n) => n != null && layerInfo.TryGetValue(n, out var li) && li.Func is "CONDUCTOR" or "PLANE" or "SIGNAL" or "MIXED" or "POWER_GROUND" or "CONDFILM" or "CONDFOIL";

            var step = All(root, "Step").FirstOrDefault();
            if (step == null) return Fail("ipc2581", "This IPC-2581 file has no board (Step) in it.");

            var pkgs = new Dictionary<string, List<(string Num, double X, double Y, double W, double H)>>(StringComparer.Ordinal);
            foreach (var pk in Kids(step, "Package"))
            {
                var list = new List<(string, double, double, double, double)>();
                foreach (var pin in Kids(pk, "Pin"))
                {
                    var loc = Kids(pin, "Location").FirstOrDefault();
                    var sr = Kids(pin, "StandardPrimitiveRef").FirstOrDefault();
                    var (w, h) = sr != null && At(sr, "id") is string sid && shape.TryGetValue(sid, out var sz) ? sz : (0d, 0d);
                    list.Add((At(pin, "number") ?? "?", Num(At(loc, "x")), Num(At(loc, "y")), w, h));
                }
                if (At(pk, "name") is string pn) pkgs[pn] = list;
            }

            var netOf = new Dictionary<(string, string), string>();
            foreach (var ln in All(step, "LogicalNet"))
                foreach (var pr in Kids(ln, "PinRef"))
                    if (At(pr, "componentRef") is string c && At(pr, "pin") is string p && At(ln, "name") is string nn) netOf[(c, p)] = nn;

            var value = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var bi in All(root, "BomItem"))
            {
                var v = All(bi, "Textual").FirstOrDefault(x => Regex.IsMatch(At(x, "textualCharacteristicName") ?? "", "^(VALUE|PART_VALUE|VAL)$", RegexOptions.IgnoreCase));
                foreach (var rd in Kids(bi, "RefDes")) if (At(rd, "name") is string n) value[n] = At(v, "textualCharacteristicValue") ?? At(bi, "OEMDesignNumberRef") ?? "";
            }

            var parts = new List<RawPart>();
            foreach (var c in Kids(step, "Component"))
            {
                var refDes = At(c, "refDes") ?? ""; if (refDes.Length == 0) continue;
                var xf = Kids(c, "Xform").FirstOrDefault(); var loc = Kids(c, "Location").FirstOrDefault();
                double rot = Num(At(xf, "rotation")); if (!double.IsFinite(rot)) rot = 0;
                bool mirror = string.Equals(At(xf, "mirror"), "true", StringComparison.OrdinalIgnoreCase);
                var lay = At(c, "layerRef");
                bool bottom = mirror || (lay != null && layerInfo.TryGetValue(lay, out var li) && li.Side == "BOTTOM");
                var p = new RawPart { Ref = refDes, X = Num(At(loc, "x")), Y = Num(At(loc, "y")), Rot = rot, Side = bottom ? "Bottom" : "Top",
                                      Package = At(c, "packageRef"), PartNumber = Blank(At(c, "part")), Value = value.GetValueOrDefault(refDes) };
                if (At(c, "packageRef") is string pkn && pkgs.TryGetValue(pkn, out var pins))
                    foreach (var (num, px, py, pw, ph) in pins)
                    {
                        if (!double.IsFinite(px) || !double.IsFinite(py)) continue;
                        var (rx, ry) = Rot(mirror ? -px : px, py, mirror ? -rot : rot);
                        bool quarter = Math.Abs(Math.Round(rot / 90) % 2) == 1;
                        var net = netOf.GetValueOrDefault((refDes, num));
                        p.AddPad(p.X + rx, p.Y + ry, (quarter ? ph : pw) / 2, (quarter ? pw : ph) / 2, num, net);
                        if (net != null) p.Pins.Add((num, net));
                    }
                parts.Add(p);
            }

            var loops = new List<List<(double X, double Y)>>();
            foreach (var poly in All(step, "Profile").SelectMany(pf => All(pf, "Polygon").Concat(All(pf, "Cutout"))))
                if (PolyPoints(poly) is { Count: >= 3 } pts) loops.Add(pts);

            var cu = new RawCopper
            {
                Layer = k => layerInfo.TryGetValue(k, out var li) && IsCopper(k)
                    ? (k, li.Side == "TOP" ? 0 : li.Side == "BOTTOM" ? 1 : 2, li.Order) : null
            };
            foreach (var lf in All(step, "LayerFeature"))
            {
                var layer = At(lf, "layerRef") ?? "";
                bool copperLayer = IsCopper(layer);
                foreach (var set in Kids(lf, "Set"))
                {
                    var net = At(set, "net");

                    foreach (var h in Kids(set, "Hole"))
                        if (string.Equals(At(h, "platingStatus"), "VIA", StringComparison.OrdinalIgnoreCase) || string.Equals(At(set, "geometry"), "VIA", StringComparison.OrdinalIgnoreCase))
                            cu.Vias.Add((Num(At(h, "x")), Num(At(h, "y")), Num(At(h, "diameter")) * 1.8, net));
                    if (!copperLayer || string.Equals(At(set, "geometryUsage"), "TEXT", StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (var f in Kids(set, "Features"))
                    {
                        var off = Kids(f, "Location").FirstOrDefault();
                        double ox = Num(At(off, "x")), oy = Num(At(off, "y")); if (!double.IsFinite(ox)) ox = 0; if (!double.IsFinite(oy)) oy = 0;
                        foreach (var g in f.Elements())
                        {
                            switch (g.Name.LocalName)
                            {
                                case "Polyline":
                                {
                                    var pts = PolyPoints(g); double w = WidthOf(g);
                                    for (int i = 1; pts != null && i < pts.Count; i++) cu.Tracks.Add((layer, pts[i - 1].X + ox, pts[i - 1].Y + oy, pts[i].X + ox, pts[i].Y + oy, w, net));
                                    break;
                                }
                                case "Line":
                                    cu.Tracks.Add((layer, Num(At(g, "startX")) + ox, Num(At(g, "startY")) + oy, Num(At(g, "endX")) + ox, Num(At(g, "endY")) + oy, WidthOf(g), net));
                                    break;
                                case "Contour":
                                    foreach (var pg in Kids(g, "Polygon").Concat(Kids(g, "Cutout")))
                                        if (PolyPoints(pg) is { Count: >= 3 } zp) cu.Zones.Add((layer, net, zp.Select(q => (q.X + ox, q.Y + oy)).ToList()));
                                    break;
                            }
                        }
                    }
                }
            }
            return Build("ipc2581", "IPC-2581", parts, upm, yUp: true, null, loops: ChainLoops(loops, 1e-6 * (1 / upm) + 0.0005 * (upm < 1 ? 1 : upm)) is { Count: > 0 } cl ? cl : loops, copper: cu);
        }
        private static List<(double X, double Y)>? PolyPoints(XElement poly)
        {
            var pts = new List<(double X, double Y)>();
            foreach (var s in poly.Elements())
            {
                double x = Num(At(s, "x")), y = Num(At(s, "y"));
                if (!double.IsFinite(x) || !double.IsFinite(y)) continue;
                switch (s.Name.LocalName)
                {
                    case "PolyBegin": case "PolyStepSegment": pts.Add((x, y)); break;
                    case "PolyStepCurve":
                        if (pts.Count == 0) { pts.Add((x, y)); break; }
                        pts.AddRange(ArcCentre(pts[^1], (x, y), (Num(At(s, "centerX")), Num(At(s, "centerY"))), string.Equals(At(s, "clockwise"), "true", StringComparison.OrdinalIgnoreCase)).Skip(1));
                        break;
                }
            }
            return pts.Count > 0 ? pts : null;
        }

        private ImportResult ParseEasyEdaStd(string t)
        {
            JsonDocument doc;
            try { doc = JsonDocument.Parse(t, new JsonDocumentOptions { MaxDepth = 64 }); }
            catch (JsonException) { return Fail("easyeda", "This EasyEDA file couldn't be read (the JSON is damaged)."); }
            using (doc)
            {
                var root = doc.RootElement;
                if (root.TryGetProperty("head", out var hd) && hd.TryGetProperty("docType", out var dt) && dt.ToString() is "1" or "5")
                    return Fail("easyeda", "This is an EasyEDA schematic — open the PCB in EasyEDA and export its PCB file (Document → Export → EasyEDA Source) instead.");
                if (!root.TryGetProperty("shape", out var shapes) || shapes.ValueKind != JsonValueKind.Array)
                    return Fail("easyeda", "This EasyEDA file has no PCB shapes in it.");
                const double upm = 1 / 0.254;
                static double F(string[] a, int i) => i < a.Length ? Num(a[i]) : double.NaN;
                static string? S(string[] a, int i) => i < a.Length && a[i].Length > 0 ? a[i] : null;
                bool Copper(string? l) => l is "1" or "2" || (int.TryParse(l, out var n) && n >= 21 && n <= 52);
                var edge = new List<List<(double X, double Y)>>();
                var parts = new List<RawPart>();
                var cu = new RawCopper
                {
                    Layer = k => k == "1" ? ("Top copper", 0, 0) : k == "2" ? ("Bottom copper", 1, 99) : int.TryParse(k, out var n) && n >= 21 && n <= 52 ? ($"Inner {n - 20}", 2, n) : null
                };
                List<(double X, double Y)> Pts(string? s) { var v = (s ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(Num).ToList(); var o = new List<(double, double)>(); for (int i = 0; i + 1 < v.Count; i += 2) o.Add((v[i], v[i + 1])); return o; }
                void Shape(string sh, RawPart? lib)
                {
                    var f = sh.Split('~');
                    switch (f[0])
                    {
                        case "TRACK":
                        {
                            var pts = Pts(S(f, 4)); var layer = S(f, 2);
                            if (layer == "10" && lib == null) { if (pts.Count >= 2) edge.Add(pts); }
                            else if (Copper(layer) && lib == null) for (int i = 1; i < pts.Count; i++) cu.Tracks.Add((layer!, pts[i - 1].X, pts[i - 1].Y, pts[i].X, pts[i].Y, F(f, 1), S(f, 3)));
                            break;
                        }
                        case "ARC":
                        {
                            var layer = S(f, 2); var runs = SvgPathRuns(S(f, 4) ?? "");
                            if (layer == "10" && lib == null) edge.AddRange(runs.Where(r => r.Count >= 2));
                            else if (Copper(layer) && lib == null) foreach (var r in runs) for (int i = 1; i < r.Count; i++) cu.Tracks.Add((layer!, r[i - 1].X, r[i - 1].Y, r[i].X, r[i].Y, F(f, 1), S(f, 3)));
                            break;
                        }
                        case "CIRCLE":
                            if (S(f, 5) == "10" && lib == null && F(f, 3) > 0) { var c = Circle((F(f, 1), F(f, 2)), F(f, 3)); c.Add(c[0]); edge.Add(c); }
                            break;
                        case "VIA": if (lib == null) cu.Vias.Add((F(f, 1), F(f, 2), F(f, 3), S(f, 4))); break;
                        case "COPPERAREA":

                            if (Copper(S(f, 2)) && lib == null) foreach (var r in FillRuns(S(f, 10))) if (r.Count >= 3) cu.Zones.Add((S(f, 2)!, S(f, 3), r));
                            break;
                        case "SOLIDREGION":
                            if (Copper(S(f, 1)) && lib == null && !string.Equals(S(f, 4), "npth", StringComparison.OrdinalIgnoreCase))
                                foreach (var r in SvgPathRuns(S(f, 3) ?? "")) if (r.Count >= 3) cu.Zones.Add((S(f, 1)!, S(f, 2), r));
                            break;
                        case "PAD" when lib != null:
                        {
                            double x = F(f, 2), y = F(f, 3), w = F(f, 4), h = F(f, 5), rot = F(f, 11);
                            bool quarter = double.IsFinite(rot) && Math.Abs(Math.Round(rot / 90) % 2) == 1;
                            var net = S(f, 7); var num = S(f, 8) ?? "?";
                            lib.AddPad(x, y, (quarter ? h : w) / 2, (quarter ? w : h) / 2, num, net);
                            if (net != null) lib.Pins.Add((num, net));
                            var layer = S(f, 6);
                            if (layer == "2") lib.BottomVotes++; else if (layer == "1") lib.TopVotes++;
                            break;
                        }
                        case "TEXT" when lib != null:
                            if (S(f, 1) == "P") { lib.Ref = S(f, 10) ?? lib.Ref; if (S(f, 7) == "4") lib.BottomVotes += 2; else if (S(f, 7) == "3") lib.TopVotes += 2; }
                            else if (S(f, 1) == "N" && lib.Value == null) lib.Value = S(f, 10);
                            break;
                    }
                }
                foreach (var el in shapes.EnumerateArray())
                {
                    if (el.ValueKind != JsonValueKind.String) continue;
                    var sh = el.GetString() ?? "";
                    if (sh.StartsWith("LIB~", StringComparison.Ordinal))
                    {
                        var subs = sh.Split("#@$");
                        var h = subs[0].Split('~');
                        var attrs = (S(h, 3) ?? "").Split('`');
                        string? Attr(string k) { for (int i = 0; i + 1 < attrs.Length; i += 2) if (string.Equals(attrs[i], k, StringComparison.OrdinalIgnoreCase)) return Blank(attrs[i + 1]); return null; }
                        var p = new RawPart { X = F(h, 1), Y = F(h, 2), Rot = double.IsFinite(F(h, 4)) ? F(h, 4) : null, Package = Attr("package"),
                                              PartNumber = Attr("BOM_Manufacturer Part") ?? Attr("Manufacturer Part") ?? Attr("BOM_Supplier Part") };
                        foreach (var s in subs.Skip(1)) Shape(s, p);
                        p.Side = p.BottomVotes > p.TopVotes ? "Bottom" : "Top";
                        if (p.Ref.Length > 0) parts.Add(p);
                    }
                    else Shape(sh, null);
                }

                var loops = ChainLoops(edge, 0.5); if (loops.Count == 0) loops = ChainLoops(edge, 12);
                var ol = new RawPart(); foreach (var q in edge.SelectMany(e => e)) ol.Extend(q.X, q.Y);

                foreach (var p in parts) if (p.Rot is double r) p.Rot = -r;
                return Build("easyeda", "EasyEDA (Standard) PCB", parts, upm, yUp: false, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null, loops: loops, copper: cu);
            }
        }

        private static List<List<(double X, double Y)>> FillRuns(string? json)
        {
            var runs = new List<List<(double X, double Y)>>();
            if (string.IsNullOrWhiteSpace(json) || json.Length < 6) return runs;
            try
            {
                using var d = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 16 });
                void Walk(JsonElement e)
                {
                    if (runs.Count > 5000) return;
                    if (e.ValueKind == JsonValueKind.String) { runs.AddRange(SvgPathRuns(e.GetString() ?? "")); return; }
                    if (e.ValueKind != JsonValueKind.Array) return;
                    var items = e.EnumerateArray().ToList();
                    if (items.Count >= 3 && items.All(i => i.ValueKind == JsonValueKind.Object && i.TryGetProperty("x", out _)))
                    { runs.Add(items.Select(i => (Num(i.GetProperty("x").ToString()), Num(i.GetProperty("y").ToString()))).ToList()); return; }
                    if (items.Count >= 3 && items.All(i => i.ValueKind == JsonValueKind.Array && i.GetArrayLength() == 2 && i[0].ValueKind == JsonValueKind.Number))
                    { runs.Add(items.Select(i => (i[0].GetDouble(), i[1].GetDouble())).ToList()); return; }
                    if (items.Count >= 6 && items.All(i => i.ValueKind == JsonValueKind.Number))
                    { var r = new List<(double, double)>(); for (int i = 0; i + 1 < items.Count; i += 2) r.Add((items[i].GetDouble(), items[i + 1].GetDouble())); runs.Add(r); return; }
                    foreach (var i in items) Walk(i);
                }
                Walk(d.RootElement);
            }
            catch (JsonException) { }
            return runs;
        }

        private ImportResult ParseEasyEdaPro(ZipArchive zip)
        {
            static List<JsonElement> Lines(ZipArchiveEntry e)
            {
                using var sr = new StreamReader(e.Open());
                var list = new List<JsonElement>();
                string? line;
                while ((line = sr.ReadLine()) != null)
                {
                    if (line.Length < 2 || line[0] != '[') continue;
                    try { using var d = JsonDocument.Parse(line); list.Add(d.RootElement.Clone()); } catch (JsonException) { }
                }
                return list;
            }
            static string? Str(JsonElement a, int i) => i < a.GetArrayLength() && a[i].ValueKind == JsonValueKind.String ? a[i].GetString() : i < a.GetArrayLength() && a[i].ValueKind == JsonValueKind.Number ? a[i].GetRawText() : null;
            static double Dbl(JsonElement a, int i) => i < a.GetArrayLength() && a[i].ValueKind == JsonValueKind.Number ? a[i].GetDouble() : i < a.GetArrayLength() && a[i].ValueKind == JsonValueKind.String ? Num(a[i].GetString()) : double.NaN;

            var pcbs = zip.Entries.Where(e => e.FullName.EndsWith(".epcb", StringComparison.OrdinalIgnoreCase) && e.Length < MaxUnzipped).ToList();
            if (pcbs.Count == 0) return Fail("easyedapro", "This EasyEDA Pro project has no PCB in it.");
            List<JsonElement>? best = null; int bestN = -1;
            foreach (var e in pcbs) { var l = Lines(e); int n = l.Count(x => Str(x, 0) == "COMPONENT"); if (n > bestN) { bestN = n; best = l; } }
            var doc = best!;
            var foot = new Dictionary<string, List<JsonElement>>(StringComparer.OrdinalIgnoreCase);
            foreach (var e in zip.Entries.Where(e => e.FullName.EndsWith(".efoo", StringComparison.OrdinalIgnoreCase) && e.Length < 20_000_000))
                foot[Path.GetFileNameWithoutExtension(e.Name)] = Lines(e).Where(x => Str(x, 0) == "PAD").ToList();

            var fpTitle = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var device = new Dictionary<string, (string? Footprint, string? Part, string? Title)>(StringComparer.OrdinalIgnoreCase);
            if (zip.Entries.FirstOrDefault(e => e.FullName.Equals("project.json", StringComparison.OrdinalIgnoreCase)) is { Length: < 20_000_000 } pj)
            {
                try
                {
                    using var s = pj.Open(); using var pd = JsonDocument.Parse(s, new JsonDocumentOptions { MaxDepth = 32 });
                    if (pd.RootElement.TryGetProperty("footprints", out var fps) && fps.ValueKind == JsonValueKind.Object)
                        foreach (var f in fps.EnumerateObject())
                            if (f.Value.ValueKind == JsonValueKind.Object && f.Value.TryGetProperty("title", out var tt) && tt.ValueKind == JsonValueKind.String) fpTitle[f.Name] = tt.GetString()!;
                    if (pd.RootElement.TryGetProperty("devices", out var dvs) && dvs.ValueKind == JsonValueKind.Object)
                        foreach (var d in dvs.EnumerateObject())
                        {
                            if (d.Value.ValueKind != JsonValueKind.Object) continue;
                            string? A(string k) => d.Value.TryGetProperty("attributes", out var at) && at.ValueKind == JsonValueKind.Object && at.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? Blank(v.GetString()) : null;
                            device[d.Name] = (A("Footprint"), A("Manufacturer Part") ?? A("Supplier Part"),
                                              d.Value.TryGetProperty("title", out var t2) && t2.ValueKind == JsonValueKind.String ? Blank(t2.GetString()) : null);
                        }
                }
                catch (JsonException) { }
            }

            var layerType = new Dictionary<string, (string Type, string Name)>();
            foreach (var l in doc.Where(x => Str(x, 0) == "LAYER")) layerType[Str(l, 1) ?? ""] = ((Str(l, 2) ?? "").ToUpperInvariant(), Str(l, 3) ?? "");
            bool Copper(string? id) => id != null && layerType.TryGetValue(id, out var lt) && lt.Type is "TOP" or "BOTTOM" or "SIGNAL" or "INNER" or "PLANE";
            string? outlineId = layerType.FirstOrDefault(kv => kv.Value.Type == "OUTLINE").Key ?? "11";

            var attrs = new Dictionary<string, Dictionary<string, string>>();
            foreach (var a in doc.Where(x => Str(x, 0) == "ATTR"))
            {
                var parent = Str(a, 3); var k = Str(a, 7); var v = Str(a, 8);
                if (parent == null || k == null || v == null) continue;
                if (!attrs.TryGetValue(parent, out var d)) attrs[parent] = d = new(StringComparer.OrdinalIgnoreCase);
                d[k] = v;
            }
            var padNet = new Dictionary<(string, string), string>();
            foreach (var pn in doc.Where(x => Str(x, 0) == "PAD_NET")) if (Str(pn, 1) is string c && Str(pn, 2) is string p && Str(pn, 3) is string n && n.Length > 0) padNet[(c, p)] = n;

            var parts = new List<RawPart>();
            int noFoot = 0;
            foreach (var c in doc.Where(x => Str(x, 0) == "COMPONENT"))
            {
                var id = Str(c, 1) ?? ""; attrs.TryGetValue(id, out var at); at ??= new();
                var refDes = at.GetValueOrDefault("Designator"); if (string.IsNullOrWhiteSpace(refDes)) continue;
                bool bottom = Str(c, 3) is string lid && layerType.TryGetValue(lid, out var lt) && lt.Type == "BOTTOM";
                double x = Dbl(c, 4), y = Dbl(c, 5), rot = Dbl(c, 6); if (!double.IsFinite(rot)) rot = 0;
                var dev = at.TryGetValue("Device", out var did) && device.TryGetValue(did, out var dv) ? dv : default;
                var fid = Blank(at.GetValueOrDefault("Footprint")) ?? dev.Footprint;
                string? CompAttr(string k) => c.GetArrayLength() > 7 && c[7].ValueKind == JsonValueKind.Object && c[7].TryGetProperty(k, out var vv) && vv.ValueKind == JsonValueKind.String ? Blank(vv.GetString()) : null;
                var p = new RawPart { Ref = refDes, X = x, Y = y, Rot = rot, Side = bottom ? "Bottom" : "Top",
                                      Value = Blank(at.GetValueOrDefault("Value")) ?? CompAttr("Value"),
                                      Package = (fid != null ? fpTitle.GetValueOrDefault(fid) : null) ?? Blank(at.GetValueOrDefault("Supplier Footprint")),
                                      PartNumber = Blank(at.GetValueOrDefault("Manufacturer Part")) ?? CompAttr("Manufacturer Part") ?? dev.Part ?? Blank(at.GetValueOrDefault("Supplier Part")) };
                if (fid != null && foot.TryGetValue(fid, out var pads))
                {
                    foreach (var pd in pads)
                    {
                        double px = Dbl(pd, 6), py = Dbl(pd, 7), prot = Dbl(pd, 8);
                        double w = 0, h = 0;
                        if (pd.GetArrayLength() > 10 && pd[10].ValueKind == JsonValueKind.Array && pd[10].GetArrayLength() >= 3) { w = Dbl(pd[10], 1); h = Dbl(pd[10], 2); }
                        if (double.IsFinite(prot) && Math.Abs(Math.Round(prot / 90) % 2) == 1) (w, h) = (h, w);

                        var (rx, ry) = Rot(px, bottom ? -py : py, rot);
                        bool q = Math.Abs(Math.Round(rot / 90) % 2) == 1;
                        var num = Str(pd, 5) ?? "?"; var net = padNet.GetValueOrDefault((id, num));
                        p.AddPad(x + rx, y + ry, (q ? h : w) / 2, (q ? w : h) / 2, num, net);
                        if (net != null) p.Pins.Add((num, net));
                    }
                }
                else noFoot++;
                parts.Add(p);
            }

            var edge = new List<List<(double X, double Y)>>();
            var cu = new RawCopper
            {
                Layer = k => layerType.TryGetValue(k, out var lt) && Copper(k)
                    ? (lt.Name.Length > 0 ? lt.Name : k, lt.Type == "TOP" ? 0 : lt.Type == "BOTTOM" ? 1 : 2, int.TryParse(k, out var n) ? n : 50) : null
            };
            foreach (var g in doc)
            {
                switch (Str(g, 0))
                {
                    case "LINE":
                    {
                        var layer = Str(g, 4); double x1 = Dbl(g, 5), y1 = Dbl(g, 6), x2 = Dbl(g, 7), y2 = Dbl(g, 8);
                        if (layer == outlineId) edge.Add(new() { (x1, y1), (x2, y2) });
                        else if (Copper(layer)) cu.Tracks.Add((layer!, x1, y1, x2, y2, Dbl(g, 9), Blank(Str(g, 3))));
                        break;
                    }
                    case "ARC":
                    {
                        var layer = Str(g, 4); var a = (Dbl(g, 5), Dbl(g, 6)); var b = (Dbl(g, 7), Dbl(g, 8)); double ang = Dbl(g, 9);
                        var pts = ArcByAngle(a, b, ang);
                        if (layer == outlineId) edge.Add(pts);
                        else if (Copper(layer)) for (int i = 1; i < pts.Count; i++) cu.Tracks.Add((layer!, pts[i - 1].X, pts[i - 1].Y, pts[i].X, pts[i].Y, Dbl(g, 10), Blank(Str(g, 3))));
                        break;
                    }
                    case "VIA": cu.Vias.Add((Dbl(g, 5), Dbl(g, 6), Dbl(g, 8), Blank(Str(g, 3)))); break;
                    case "POLY" when Str(g, 4) == outlineId:
                        if (g.GetArrayLength() > 6) edge.AddRange(ProPath(g[6]).Where(r => r.Count >= 2));
                        break;
                    case "FILL" when Copper(Str(g, 4)):
                        if (g.GetArrayLength() > 7 && g[7].ValueKind == JsonValueKind.Array)
                            foreach (var path in g[7].EnumerateArray()) foreach (var r in ProPath(path)) if (r.Count >= 3) cu.Zones.Add((Str(g, 4)!, Blank(Str(g, 3)), r));
                        break;
                }
            }
            var loops = ChainLoops(edge, 0.5); if (loops.Count == 0) loops = ChainLoops(edge, 50);
            var ol = new RawPart(); foreach (var q in edge.SelectMany(e => e)) ol.Extend(q.X, q.Y);
            var notes = new List<string>();
            if (noFoot > 0) notes.Add($"{noFoot} part{(noFoot == 1 ? "" : "s")} had no footprint in the project, so their pins aren't shown.");
            return Build("easyedapro", "EasyEDA Pro PCB", parts, 1 / 0.0254, yUp: true, ol.HasBox ? (ol.MinX, ol.MinY, ol.MaxX, ol.MaxY) : null, notes, loops, copper: cu);
        }
        private static List<(double X, double Y)> ArcByAngle((double X, double Y) a, (double X, double Y) b, double sweepDeg)
        {
            if (!double.IsFinite(sweepDeg) || Math.Abs(sweepDeg) < 0.01) return new() { a, b };
            double th = sweepDeg * Math.PI / 180, dx = b.X - a.X, dy = b.Y - a.Y, chord = Math.Sqrt(dx * dx + dy * dy);
            if (chord < 1e-9) return new() { a, b };
            double r = chord / 2 / Math.Sin(Math.Abs(th) / 2), mx = (a.X + b.X) / 2, my = (a.Y + b.Y) / 2;
            double hgt = Math.Sqrt(Math.Max(0, r * r - chord * chord / 4)) * (Math.Abs(th) > Math.PI ? -1 : 1);
            double nx = -dy / chord, ny = dx / chord, s = Math.Sign(th);
            var c = (mx + nx * hgt * s, my + ny * hgt * s);
            return ArcCentre(a, b, c, th < 0);
        }
        private static List<List<(double X, double Y)>> ProPath(JsonElement p)
        {
            var runs = new List<List<(double X, double Y)>>();
            if (p.ValueKind != JsonValueKind.Array) return runs;
            var items = p.EnumerateArray().ToList();
            if (items.Count > 0 && items[0].ValueKind == JsonValueKind.Array) { foreach (var sub in items) runs.AddRange(ProPath(sub)); return runs; }
            string? Word(int i) => i < items.Count && items[i].ValueKind == JsonValueKind.String ? items[i].GetString() : null;
            double D(int i) => i < items.Count && items[i].ValueKind == JsonValueKind.Number ? items[i].GetDouble() : double.NaN;
            if (Word(0) == "CIRCLE") { var c = Circle((D(1), D(2)), D(3)); c.Add(c[0]); runs.Add(c); return runs; }
            if (Word(0) == "R")
            {
                double x = D(1), y = D(2), w = D(3), h = D(4);
                runs.Add(new() { (x, y), (x + w, y), (x + w, y - h), (x, y - h), (x, y) });
                return runs;
            }
            var cur = new List<(double X, double Y)>(); runs.Add(cur);
            string mode = "L";
            for (int i = 0; i < items.Count;)
            {
                if (Word(i) is string w) { mode = w.ToUpperInvariant(); i++; continue; }
                if (mode == "ARC" || mode == "CARC")
                {
                    double ang = D(i), x = D(i + 1), y = D(i + 2); i += 3;
                    if (cur.Count > 0 && double.IsFinite(x)) cur.AddRange(ArcByAngle(cur[^1], (x, y), ang).Skip(1));
                    continue;
                }
                double px = D(i), py = D(i + 1); i += 2;
                if (double.IsFinite(px) && double.IsFinite(py)) cur.Add((px, py));
            }
            return runs;
        }

        private ImportResult ParseBvr1(string t)
        {
            var parts = new List<RawPart>(); RawPart? cur = null; int block = 0; bool skip = false;
            var outline = new List<(double X, double Y)>();
            foreach (var raw in t.Split('\n'))
            {
                var line = raw.Trim(); if (line.Length == 0) continue;
                if (line == "<<Layout>>") { block = 1; skip = true; continue; }
                if (line == "<<Pin>>") { block = 2; skip = true; continue; }
                if (line == "<<Nail>>") { block = 3; skip = true; continue; }
                if (skip) { skip = false; continue; }
                var f = line.Split(new[] { '\t', ' ' }, StringSplitOptions.RemoveEmptyEntries);
                if (block == 1) { var xy = line.Split(new[] { ',', '\t', ' ' }, StringSplitOptions.RemoveEmptyEntries); if (xy.Length >= 2) outline.Add((Num(xy[0]), Num(xy[1]))); }
                else if (block == 2 && f.Length >= 7)
                {

                    if (cur == null || cur.Ref != f[0]) { cur = new RawPart { Ref = f[0], Side = f[1].Trim() == "(T)" ? "Top" : "Bottom" }; parts.Add(cur); }
                    var net = f.Length > 7 ? Blank(f[7]) : null;
                    cur.AddPad(Num(f[4]), Num(f[5]), 0, 0, f[3].Trim(), net);
                    if (net != null) cur.Pins.Add((f[3].Trim(), net));
                }
            }
            foreach (var p in parts) if (!double.IsNaN(p.MinX)) { p.X = (p.MinX + p.MaxX) / 2; p.Y = (p.MinY + p.MaxY) / 2; }
            var loops = outline.Count >= 3 ? new List<List<(double X, double Y)>> { outline.Append(outline[0]).ToList() } : null;
            return Build("bvr", "BoardViewer raw (BVR)", parts, 1 / 25.4, yUp: true, null, loops: loops);
        }
        private ImportResult ParseBvr3(string t)
        {
            var parts = new List<RawPart>(); RawPart? cur = null;
            double ox = 0, oy = 0; string pinNum = "", pinName = "", pinNet = ""; double pinX = double.NaN, pinY = double.NaN, pinR = 0;
            var edge = new List<List<(double X, double Y)>>();
            foreach (var raw in t.Split('\n'))
            {
                var line = raw.Trim(); if (line.Length == 0) continue;
                int sp = line.IndexOf(' '); var key = sp < 0 ? line : line[..sp]; var rest = sp < 0 ? "" : line[(sp + 1)..].Trim();
                double[] Nums() => rest.Split(new[] { ' ', '\t', ',' }, StringSplitOptions.RemoveEmptyEntries).Select(Num).ToArray();
                switch (key)
                {
                    case "PART_NAME": cur = new RawPart { Ref = rest }; ox = oy = 0; break;
                    case "PART_SIDE": if (cur != null) cur.Side = rest == "B" ? "Bottom" : "Top"; break;
                    case "PART_ORIGIN": { var n = Nums(); if (n.Length >= 2) { ox = n[0]; oy = n[1]; if (cur != null) { cur.X = ox; cur.Y = oy; } } break; }
                    case "PIN_NUMBER": pinNum = rest; break;
                    case "PIN_NAME": pinName = rest; break;
                    case "PIN_ORIGIN": { var n = Nums(); if (n.Length >= 2) { pinX = n[0] + ox; pinY = n[1] + oy; } break; }
                    case "PIN_RADIUS": pinR = Num(rest); break;
                    case "PIN_NET": pinNet = rest; break;
                    case "PIN_END":
                        if (cur != null && double.IsFinite(pinX))
                        {
                            var pin = pinNum.Length > 0 ? pinNum : pinName.Length > 0 ? pinName : "?"; var net = Blank(pinNet);
                            cur.AddPad(pinX, pinY, double.IsFinite(pinR) ? pinR : 0, double.IsFinite(pinR) ? pinR : 0, pin, net);
                            if (net != null) cur.Pins.Add((pin, net));
                        }
                        pinNum = pinName = pinNet = ""; pinX = pinY = double.NaN; pinR = 0;
                        break;
                    case "PART_END": if (cur != null) { parts.Add(cur); cur = null; } break;
                    case "OUTLINE_POINTS": { var n = Nums(); var pts = new List<(double, double)>(); for (int i = 0; i + 1 < n.Length; i += 2) pts.Add((n[i], n[i + 1])); if (pts.Count >= 2) edge.Add(pts); break; }
                    case "OUTLINE_SEGMENTED": { var n = Nums(); for (int i = 0; i + 3 < n.Length; i += 4) edge.Add(new() { (n[i], n[i + 1]), (n[i + 2], n[i + 3]) }); break; }
                }
            }
            return Build("bvr3", "BoardViewer raw (BVR3)", parts, 1000 / 25.4, yUp: true, null, loops: ChainLoops(edge, 0.5));
        }

        private static bool LooksKiCad(byte[] d)
        {
            int n = Math.Min(d.Length, 300);
            return System.Text.Encoding.ASCII.GetString(d, 0, n).Contains("(kicad_pcb", StringComparison.Ordinal);
        }
        private static byte[] StripKiCadBlobs(byte[] d)
        {
            static bool At(byte[] d, int i, string w)
            {
                if (i + w.Length >= d.Length) return false;
                for (int k = 0; k < w.Length; k++) if (d[i + k] != (byte)w[k]) return false;
                byte after = d[i + w.Length];
                return after == ' ' || after == '\t' || after == '\r' || after == '\n' || after == '(';
            }
            var outp = new MemoryStream(d.Length / 2);
            int start = 0, i = 0, n = d.Length;
            bool inStr = false;
            while (i < n)
            {
                byte c = d[i];
                if (inStr) { if (c == '\\') i++; else if (c == '"') inStr = false; i++; continue; }
                if (c == '"') { inStr = true; i++; continue; }
                if (c == '(' && (At(d, i, "(image") || At(d, i, "(embedded_files")))
                {
                    outp.Write(d, start, i - start);
                    int depth = 0; bool q = false;
                    while (i < n)
                    {
                        byte b = d[i];
                        if (q) { if (b == '\\') i++; else if (b == '"') q = false; }
                        else if (b == '"') q = true;
                        else if (b == '(') depth++;
                        else if (b == ')' && --depth == 0) { i++; break; }
                        i++;
                    }
                    start = i; continue;
                }
                i++;
            }
            if (start == 0) return d;
            outp.Write(d, start, n - start);
            return outp.ToArray();
        }
    }
}
