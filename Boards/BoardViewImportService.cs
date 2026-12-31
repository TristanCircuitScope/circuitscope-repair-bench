using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace RepairBench.Boards
{

    public partial class BoardViewImportService
    {
        public class ParsedComponent
        {
            public string  RefDesignator { get; set; } = "";
            public string  ComponentType { get; set; } = "Component";
            public string? NetName       { get; set; }
            public string? Side          { get; set; }
            public double  PositionX      { get; set; }
            public double  PositionY      { get; set; }
            public double  Width          { get; set; }
            public double  Height         { get; set; }

            public string? Value          { get; set; }
            public string? Package        { get; set; }
            public string? PartNumber     { get; set; }
            public double? Rotation       { get; set; }
            public List<string> PinNets   { get; set; } = new();
            public List<double[]> Pads    { get; set; } = new();
            public string? Description    { get; set; }
        }

        public class ImportResult
        {
            public bool    Success  { get; set; }
            public string  Format   { get; set; } = "";
            public string? Error    { get; set; }
            public List<string>          Warnings   { get; set; } = new();
            public List<ParsedComponent> Components { get; set; } = new();
            public bool    TopViewCoordinates { get; set; }
            public string  FormatName { get; set; } = "";
            public Dictionary<string, List<List<double[]>>> Outline { get; set; } = new();
            public List<string> Nets { get; set; } = new();
            public Dictionary<string, double> MmPerUnit { get; set; } = new();
            public string? MmFrom { get; set; }
            public bool MmRough { get; set; }
            public string? SizeMm { get; set; }
            public CopperLayout? Copper { get; set; }
        }

        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        public ImportResult Parse(string fileName, string content) => ParseText(fileName, content);

        private ImportResult ParseText(string fileName, string content)
        {
            var ext = Path.GetExtension(fileName).ToLowerInvariant();

            if (ext == ".fz")
                return Fail("fz",
                    "This is an encrypted .fz boardview file, which Repair Bench does not open. Use a copy saved as a plain boardview, such as .brd.");

            if (string.IsNullOrWhiteSpace(content))
                return Fail(ext, "The file is empty.");

            var bv = TryBoardviewText(content);
            if (bv != null && bv.Success) return bv;

            var design = TryDesignText(content);
            if (design != null) return design;

            if (LooksLikePickAndPlace(content) && TryCentroid(content) is { } pp) return pp;

            if (ext == ".csv" || ext == ".tsv")
            {
                var d = ParseDelimited(content, ext == ".tsv" ? '\t' : ',');
                return d.Success ? d : TryCentroid(content) ?? d;
            }

            var brd = ParseAsciiBrd(content);
            if (brd.Success && brd.Components.Count > 0)
            { brd.TopViewCoordinates = true; brd.FormatName = "OpenBoardView ASCII boardview"; return brd; }
            if (bv != null) return bv;

            ImportResult? overlay = null;
            if (LooksLikeDelimited(content, out var delim))
            {
                overlay = ParseDelimited(content, delim);
                if (overlay.Success) return overlay;
            }

            var pnp = TryCentroid(content);
            if (pnp != null) return pnp;
            if (overlay != null) return overlay;

            return Fail(ext,
                "Couldn't recognise this file. " + SupportedList);
        }

        private ImportResult ParseDelimited(string content, char delim)
        {
            var r = new ImportResult { Format = delim == '\t' ? "tsv-overlay" : "csv-overlay" };
            var lines = SplitLines(content);
            if (lines.Count < 2) return Fail(r.Format, "Need a header row plus at least one component row.");

            var header = lines[0].Split(delim).Select(h => h.Trim().ToLowerInvariant()).ToList();
            int Col(params string[] names) => header.FindIndex(h => names.Contains(h));

            int iRef = Col("refdes", "ref", "designator", "name", "part");
            int iX   = Col("x", "posx", "x1", "cx");
            int iY   = Col("y", "posy", "y1", "cy");
            int iW   = Col("width", "w");
            int iH   = Col("height", "h");
            int iNet = Col("net", "netname", "signal");
            int iTyp = Col("type", "componenttype", "kind");
            int iSide= Col("side", "layer");
            int iDesc= Col("description", "desc", "notes");

            if (iRef < 0 || iX < 0 || iY < 0)
                return Fail(r.Format, "CSV needs at least 'refdes', 'x' and 'y' columns.");

            var raw = new List<(string refd, double x, double y, double w, double h, string? net, string? typ, string? side, string? desc)>();
            for (int i = 1; i < lines.Count; i++)
            {
                var cells = lines[i].Split(delim);
                if (cells.Length <= iX || cells.Length <= iY) continue;
                var refd = Cell(cells, iRef);
                if (string.IsNullOrWhiteSpace(refd)) continue;
                if (!TryNum(Cell(cells, iX), out var x) || !TryNum(Cell(cells, iY), out var y)) continue;
                TryNum(Cell(cells, iW), out var w);
                TryNum(Cell(cells, iH), out var h);
                raw.Add((refd, x, y, w, h, Cell(cells, iNet), Cell(cells, iTyp), Cell(cells, iSide), Cell(cells, iDesc)));
            }
            if (raw.Count == 0) return Fail(r.Format, "No valid component rows found.");

            bool normalized = raw.All(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
            double minX = raw.Min(p => p.x), maxX = raw.Max(p => p.x);
            double minY = raw.Min(p => p.y), maxY = raw.Max(p => p.y);

            if (normalized)
            {
                foreach (var p in raw)
                    r.Components.Add(new ParsedComponent
                    {
                        RefDesignator = p.refd.Trim(),
                        ComponentType = string.IsNullOrWhiteSpace(p.typ) ? GuessType(p.refd) : p.typ!.Trim(),
                        NetName = Blank(p.net), Side = Blank(p.side),
                        PositionX = Clamp01(p.x), PositionY = Clamp01(p.y),
                        Width = ClampSize(p.w > 0 ? p.w : 0.03), Height = ClampSize(p.h > 0 ? p.h : 0.03),
                    });
                r.Success = true;
                return r;
            }

            static int SideOf(string? sd)
            {
                var v = (sd ?? "").Trim().ToLowerInvariant();
                return v is "bottom" or "bot" or "b" or "back" or "2" or "solder" ? 1 : v is "top" or "t" or "front" or "1" or "component" ? 0 : -1;
            }
            var sides = raw.Select(p => SideOf(p.side)).ToList();
            double? split = null;
            if (raw.Count >= 8 && sides.Distinct().Count() == 1)
            {
                var xs = raw.Select(p => p.x).OrderBy(x => x).ToList();
                double range = Math.Max(maxX - minX, 1e-9), bestGap = 0;
                for (int i = 1; i < xs.Count; i++)
                {
                    double mid = (xs[i] + xs[i - 1]) / 2, gap = xs[i] - xs[i - 1];
                    if (mid < minX + range * 0.3 || mid > minX + range * 0.7 || gap <= bestGap) continue;
                    if (i < xs.Count * 0.15 || xs.Count - i < xs.Count * 0.15) continue;
                    bestGap = gap; split = mid;
                }
                if (bestGap < range * 0.03) split = null;
            }
            if (split != null) for (int i = 0; i < raw.Count; i++) sides[i] = raw[i].x > split ? 1 : 0;

            var frames = new Dictionary<int, (double x0, double y0, double x1, double y1)>();
            foreach (var g in Enumerable.Range(0, raw.Count).GroupBy(i => split != null ? sides[i] : 0))
            {
                double Hw(int i) => Math.Max(0, raw[i].w) / 2;
                double Hh(int i) => Math.Max(0, raw[i].h) / 2;
                frames[g.Key] = (g.Min(i => raw[i].x - Hw(i)), g.Min(i => raw[i].y - Hh(i)), g.Max(i => raw[i].x + Hw(i)), g.Max(i => raw[i].y + Hh(i)));
            }
            double scale = 960.0 / Math.Max(1e-9, frames.Values.Max(f => Math.Max(f.x1 - f.x0, f.y1 - f.y0)));
            for (int i = 0; i < raw.Count; i++)
            {
                var p = raw[i];
                var f = frames[split != null ? sides[i] : 0];
                double cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
                r.Components.Add(new ParsedComponent
                {
                    RefDesignator = p.refd.Trim(),
                    ComponentType = string.IsNullOrWhiteSpace(p.typ) ? GuessType(p.refd) : p.typ!.Trim(),
                    NetName       = Blank(p.net),
                    Side          = split != null ? (sides[i] == 1 ? "Bottom" : "Top") : Blank(p.side),
                    PositionX     = Clamp01((500 + (p.x - cx) * scale) / 1000),
                    PositionY     = Clamp01((500 - (p.y - cy) * scale) / 1000),
                    Width         = ClampSize(p.w > 0 ? p.w * scale / 1000 : 0.012),
                    Height        = ClampSize(p.h > 0 ? p.h * scale / 1000 : 0.012),
                });
            }
            r.Success = true;
            r.Warnings.Add($"Coordinates were scaled from raw units (range X {minX:0.#}..{maxX:0.#}, Y {minY:0.#}..{maxY:0.#}) keeping the board's proportions, and Y was flipped to screen space.");
            if (split != null)
            {
                r.TopViewCoordinates = false;
                r.Warnings.Add($"The file draws the back of the board beside the front: the {sides.Count(x => x == 1)} parts right of X {split:0.#} were put on the back side, already as seen from the back.");
            }
            return r;
        }

        private ImportResult ParseAsciiBrd(string content)
        {
            var r = new ImportResult { Format = "openboardview-ascii" };
            var lines = SplitLines(content);

            var nets  = new Dictionary<int, string>();
            var parts = new List<(string name, string? side)>();
            var pins  = new List<(double x, double y, int net, int part)>();

            string section = "";
            int autoNet = 0;
            bool sawSection = false;

            foreach (var line in lines)
            {
                var t = line.Trim();
                if (t.Length == 0 || t.StartsWith("#") || t.StartsWith("//") || t.StartsWith(";")) continue;

                var head = t.TrimEnd(':').ToUpperInvariant();
                if (head is "BRDOUT" or "NETS" or "PARTS" or "PINS" or "NAILS" ||
                    t.StartsWith("BRDOUT", StringComparison.OrdinalIgnoreCase) ||
                    t.StartsWith("NETS", StringComparison.OrdinalIgnoreCase) ||
                    t.StartsWith("PARTS", StringComparison.OrdinalIgnoreCase) ||
                    t.StartsWith("PINS", StringComparison.OrdinalIgnoreCase) ||
                    t.StartsWith("NAILS", StringComparison.OrdinalIgnoreCase))
                {
                    var kw = new string(t.TakeWhile(ch => char.IsLetter(ch)).ToArray()).ToUpperInvariant();
                    if (kw is "BRDOUT" or "NETS" or "PARTS" or "PINS" or "NAILS")
                    {
                        section = kw;
                        sawSection = true;
                        continue;
                    }
                }

                var tok = t.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                switch (section)
                {
                    case "NETS":

                        if (tok.Length >= 2 && int.TryParse(tok[0], NumberStyles.Integer, Inv, out var nid))
                            nets[nid] = string.Join(" ", tok.Skip(1));
                        else if (tok.Length >= 1)
                            nets[autoNet++] = tok[0];
                        break;

                    case "PARTS":

                        if (tok.Length >= 1)
                        {
                            string? side = null;
                            var last = tok[^1].ToLowerInvariant();
                            if (last is "top" or "bottom" or "t" or "b" or "1" or "2") side = NormSide(last);
                            parts.Add((tok[0], side));
                        }
                        break;

                    case "PINS":

                        if (tok.Length >= 4 &&
                            TryNum(tok[0], out var px) && TryNum(tok[1], out var py) &&
                            int.TryParse(tok[2], NumberStyles.Integer, Inv, out var pnet) &&
                            int.TryParse(tok[3], NumberStyles.Integer, Inv, out var ppart))
                        {
                            pins.Add((px, py, pnet, ppart));
                        }
                        break;
                }
            }

            if (!sawSection || parts.Count == 0 || pins.Count == 0)
                return Fail(r.Format, "No PARTS/PINS sections found — this doesn't look like an ASCII boardview file.");

            int minPart = pins.Min(p => p.part);
            int partOffset = minPart >= 1 ? 1 : 0;

            var byPart = new Dictionary<int, List<(double x, double y, int net)>>();
            foreach (var p in pins)
            {
                int idx = p.part - partOffset;
                if (idx < 0 || idx >= parts.Count) continue;
                if (!byPart.TryGetValue(idx, out var l)) { l = new(); byPart[idx] = l; }
                l.Add((p.x, p.y, p.net));
            }
            if (byPart.Count == 0)
                return Fail(r.Format, "Pins did not reference any parts — the file's indexing wasn't understood.");

            double minX = pins.Min(p => p.x), maxX = pins.Max(p => p.x);
            double minY = pins.Min(p => p.y), maxY = pins.Max(p => p.y);
            double spanX = Math.Max(maxX - minX, 1e-6), spanY = Math.Max(maxY - minY, 1e-6);

            foreach (var kv in byPart)
            {
                var (name, side) = parts[kv.Key];
                var pts = kv.Value;
                double pminX = pts.Min(p => p.x), pmaxX = pts.Max(p => p.x);
                double pminY = pts.Min(p => p.y), pmaxY = pts.Max(p => p.y);

                double cx = (pminX + pmaxX) / 2.0;
                double cy = (pminY + pmaxY) / 2.0;
                double w  = (pmaxX - pminX);
                double h  = (pmaxY - pminY);

                double nx = (cx - minX) / spanX;
                double ny = 1.0 - (cy - minY) / spanY;
                double nw = Math.Max(w / spanX, 0.012);
                double nh = Math.Max(h / spanY, 0.012);

                string? netName = null;
                var topNet = pts.GroupBy(p => p.net).OrderByDescending(g => g.Count()).FirstOrDefault();
                if (topNet != null && nets.TryGetValue(topNet.Key, out var nn)) netName = nn;

                r.Components.Add(new ParsedComponent
                {
                    RefDesignator = name,
                    ComponentType = GuessType(name),
                    NetName       = netName,
                    Side          = side,
                    PositionX     = Clamp01(nx),
                    PositionY     = Clamp01(ny),
                    Width         = ClampSize(nw),
                    Height        = ClampSize(nh),
                });
            }

            r.Success = true;
            r.Warnings.Add($"Parsed {r.Components.Count} parts from {pins.Count} pins and {nets.Count} nets. " +
                           "Positions are derived from pin bounding boxes and Y was flipped to screen space — please verify against a photo before publishing.");
            return r;
        }

        private static ImportResult Fail(string fmt, string msg) =>
            new() { Success = false, Format = fmt, Error = msg };

        private static List<string> SplitLines(string s) =>
            s.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n').ToList();

        private static bool LooksLikePickAndPlace(string content)
        {
            var head = string.Join(" ", SplitLines(content).Take(30)).ToLowerInvariant();
            bool sizes = Regex.IsMatch(head, @"\b(width|height)\b");
            return !sizes && Regex.IsMatch(head, @"\b(val|value|package|footprint|rot|rotation|comment|mid ?x|center-?x|pick and place)\b");
        }

        private static bool LooksLikeDelimited(string content, out char delim)
        {
            delim = ',';
            var first = SplitLines(content).FirstOrDefault(l => l.Trim().Length > 0) ?? "";
            var lower = first.ToLowerInvariant();
            bool hasHeader = lower.Contains("refdes") || lower.Contains("designator") ||
                             (lower.Contains("x") && lower.Contains("y") && (lower.Contains(",") || lower.Contains("\t")));
            if (!hasHeader) return false;
            delim = first.Contains('\t') && !first.Contains(',') ? '\t' : ',';
            return true;
        }

        private static string Cell(string[] cells, int i) => (i >= 0 && i < cells.Length) ? cells[i].Trim() : "";
        private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s!.Trim();

        private static bool TryNum(string s, out double v) =>
            double.TryParse(StripUnit(s), NumberStyles.Float, Inv, out v);

        private static string StripUnit(string? s)
        {
            s = (s ?? "").Trim().Trim('"', '\'').Trim();
            int i = s.Length;
            while (i > 0 && char.IsLetter(s[i - 1])) i--;
            return s[..i].Trim();
        }

        private static double Clamp01(double v) => v < 0 ? 0 : v > 1 ? 1 : v;
        private static double ClampSize(double v) => v < 0.002 ? 0.002 : v > 0.6 ? 0.6 : v;

        private static string? NormSide(string s) => (s ?? "").Trim().Trim('"').ToLowerInvariant() switch
        {
            "top" or "t" or "1" or "toplayer" or "top layer" or "front" or "f" or "f.cu" or "component" or "comp" or "no" or "n" => "Top",
            "bottom" or "b" or "2" or "bottomlayer" or "bottom layer" or "back" or "b.cu" or "solder" or "bot" or "yes" or "m" or "mirror" or "mirrored" => "Bottom",
            _ => null
        };

        private static string GuessType(string refdes)
        {
            var s = (refdes ?? "").TrimStart().ToUpperInvariant();
            var p = new string(s.TakeWhile(char.IsLetter).ToArray());
            return p switch
            {
                "U" or "IC" or "US" or "BGA" or "QFN" or "QFP" => "IC",
                "Q" => "Transistor",
                "R" or "RN" or "RP" => "Resistor",
                "C" or "CAP" => "Capacitor",
                "L" => "Inductor",
                "D" or "LED" or "CR" => "Diode",
                "Y" or "X" or "XTAL" => "Crystal",
                "J" or "CN" or "CON" or "P" or "JP" => "Connector",
                "SW" or "S" or "BTN" => "Switch",
                "F" or "FB" => "Fuse",
                "T" or "TR" => "Transformer",
                "FL" => "Filter",
                "BT" or "BAT" => "Battery",
                "TP" => "Test Point",
                _ => "Component"
            };
        }
    }
}
