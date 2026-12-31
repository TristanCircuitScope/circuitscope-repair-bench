using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Globalization;
using System.Text;

namespace XzzPcb;

public enum ExportFormat { Brd2, Brd, Csv }

public sealed class ExportOptions
{
    /// <summary>File units per output unit. 25400 = mils (1 unit = 0.000001 mm, 1 mil = 0.0254 mm).</summary>
    public double UnitsPerStep { get; set; } = 25400;
    public bool FlipY { get; set; } = true;
    public bool WriteNails { get; set; } = true;
    public bool IncludeInnerLoops { get; set; } = false;
    public bool FillCutouts { get; set; } = true;
}

/// <summary>Writes a parsed board as BRD2, classic OpenBoardView .brd, or a CSV overlay.</summary>
public static class BoardExporter
{
    public static string Export(XzzBoard board, ExportFormat format = ExportFormat.Brd2, ExportOptions? opt = null)
    {
        opt ??= new ExportOptions();
        double unit = opt.UnitsPerStep;

        double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity, y1 = double.NegativeInfinity;
        void Feed(double x, double y) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        foreach (var part in board.Parts) foreach (var p in part.Pins) Feed(p.X, p.Y);
        foreach (var piece in board.OutlinePieces) foreach (var p in piece) Feed(p.X, p.Y);
        if (double.IsInfinity(x0)) { x0 = y0 = y1 = 0; }

        long Cx(double v) => (long)Math.Round((v - x0) / unit, MidpointRounding.ToEven);
        long Cy(double v) => (long)Math.Round((opt.FlipY ? (y1 - v) : (v - y0)) / unit, MidpointRounding.ToEven);

        var loops = OutlineBuilder.BuildLoops(board, opt.IncludeInnerLoops, opt.FillCutouts);
        var pts = OutlineBuilder.Join(loops).Select(p => (X: Cx(p.X), Y: Cy(p.Y))).ToList();

        // flatten parts / pins
        var partLines = new List<string>();
        var pinLines = new List<string>();
        var pinData = new List<(long X, long Y, uint Net)>();
        var nails = new List<(uint Net, string Name, long X, long Y, int Side)>();
        var seen = new HashSet<uint>();
        var boxes = new List<(string Name, int Side, long A1, long B1, long A2, long B2, int Count)>();

        foreach (var part in board.Parts)
        {
            int side = (int)part.Side;
            long a1 = long.MaxValue, b1 = long.MaxValue, a2 = long.MinValue, b2 = long.MinValue;
            foreach (var pin in part.Pins)
            {
                long X = Cx(pin.X), Y = Cy(pin.Y);
                pinLines.Add($"{X} {Y} {pin.NetId} {partLines.Count + 1}");
                pinData.Add((X, Y, pin.NetId));
                a1 = Math.Min(a1, X); b1 = Math.Min(b1, Y); a2 = Math.Max(a2, X); b2 = Math.Max(b2, Y);
                if (pin.NetId != 0 && seen.Add(pin.NetId))
                    nails.Add((pin.NetId, board.Nets.TryGetValue(pin.NetId, out var nn) ? nn : "NET" + pin.NetId, X, Y, side));
            }
            string nm = part.Name.Replace(' ', '_');
            partLines.Add($"{nm} {(side == 1 ? 4 : 8)} {pinLines.Count}");
            if (part.Pins.Count == 0) a1 = b1 = a2 = b2 = 0;
            else
            {
                if (a2 - a1 < 10) { a1 -= 5; a2 += 5; }   // give one-pin parts a small box so viewers don't drop them
                if (b2 - b1 < 10) { b1 -= 5; b2 += 5; }
            }
            boxes.Add((nm, side, a1, b1, a2, b2, part.Pins.Count));
        }

        var sb = new StringBuilder();
        switch (format)
        {
            case ExportFormat.Brd:
                var nl = opt.WriteNails ? nails : new();
                sb.Append($"str_length: 0\nvar_data: {pts.Count} {board.Parts.Count} {pinLines.Count} {nl.Count}\nFormat:\n");
                foreach (var p in pts) sb.Append($"{p.X} {p.Y}\n");
                sb.Append("Parts:\n");
                foreach (var l in partLines) sb.Append(l).Append('\n');
                sb.Append("Pins:\n");
                foreach (var l in pinLines) sb.Append(l).Append('\n');
                sb.Append("Nails:\n");
                foreach (var n in nl) sb.Append($"{n.Net} {n.Name.Replace(' ', '_')} {n.X} {n.Y} {n.Side}\n");
                break;

            case ExportFormat.Csv:
                sb.Append("refdes,x,y,width,height,net,type,side\n");
                foreach (var b in boxes)
                    sb.Append($"{b.Name},{((b.A1 + b.A2) / 2.0).ToString("0.##", CultureInfo.InvariantCulture)},{((b.B1 + b.B2) / 2.0).ToString("0.##", CultureInfo.InvariantCulture)},{Math.Max(b.A2 - b.A1, 12)},{Math.Max(b.B2 - b.B1, 12)},,{PartType(b.Name)},{(b.Side == 1 ? "top" : "bottom")}\n");
                break;

            default: // BRD2
                long W = pts.Count > 0 ? Math.Max(0, pts.Max(p => p.X)) : 0, H = pts.Count > 0 ? Math.Max(0, pts.Max(p => p.Y)) : 0;
                sb.Append($"BRDOUT: {pts.Count} {W} {H}\n");
                foreach (var p in pts) sb.Append($"{p.X} {p.Y}\n");
                sb.Append($"NETS: {board.Nets.Count}\n");
                foreach (var kv in board.Nets.OrderBy(k => k.Key)) sb.Append($"{kv.Key} {kv.Value.Replace(' ', '_')}\n");
                sb.Append($"PARTS: {boxes.Count}\n");
                int end = 0;
                foreach (var b in boxes) { end += b.Count; sb.Append($"{b.Name} {b.A1} {b.B1} {b.A2} {b.B2} {end} {b.Side}\n"); }
                sb.Append($"PINS: {pinData.Count}\n");
                int k = 0;
                foreach (var part in board.Parts)
                    foreach (var _ in part.Pins) { var d = pinData[k++]; sb.Append($"{d.X} {d.Y} {d.Net} {(int)part.Side}\n"); }
                break;
        }
        return sb.ToString();
    }

    private static string PartType(string n)
    {
        int i = 0; while (i < n.Length && char.IsLetter(n[i])) i++;
        return n[..i].ToUpperInvariant() switch
        {
            "C" => "Capacitor", "R" => "Resistor", "L" => "Inductor", "FB" => "Ferrite", "D" => "Diode",
            "Q" => "Transistor", "U" or "IC" => "IC", "J" or "CN" or "P" => "Connector", "F" => "Fuse",
            "X" or "Y" => "Crystal", "SW" => "Switch", "TP" or "T" => "Testpoint", _ => "Part",
        };
    }
}
