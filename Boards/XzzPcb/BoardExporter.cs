using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace XzzPcb;

public enum ExportFormat
{
    Brd2,
    Brd,
    Csv
}

public sealed class ExportOptions
{
    public double UnitsPerStep { get; set; } = 25400.0;

    public bool FlipY { get; set; } = true;

    public bool WriteNails { get; set; } = true;

    public bool IncludeInnerLoops { get; set; }

    public bool FillCutouts { get; set; } = true;
}

public static class BoardExporter
{
    public static string Export(XzzBoard board, ExportFormat format = ExportFormat.Brd2, ExportOptions? opt = null)
    {
        if (opt == null)
        {
            opt = new ExportOptions();
        }
        double unit = opt.UnitsPerStep;
        double x0 = double.PositiveInfinity;
        double y0 = double.PositiveInfinity;
        double y1 = double.NegativeInfinity;
        foreach (XzzPart part in board.Parts)
        {
            foreach (XzzPin pin in part.Pins)
            {
                Feed(pin.X, pin.Y);
            }
        }
        foreach (List<Pt> outlinePiece in board.OutlinePieces)
        {
            foreach (Pt item in outlinePiece)
            {
                Feed(item.X, item.Y);
            }
        }
        if (double.IsInfinity(x0))
        {
            x0 = (y0 = (y1 = 0.0));
        }
        List<(long, long)> list = (from p in OutlineBuilder.Join(OutlineBuilder.BuildLoops(board, opt.IncludeInnerLoops, opt.FillCutouts))
            select (X: Cx(p.X), Y: Cy(p.Y))).ToList();
        List<string> list2 = new List<string>();
        List<string> list3 = new List<string>();
        List<(long, long, uint)> list4 = new List<(long, long, uint)>();
        List<(uint, string, long, long, int)> list5 = new List<(uint, string, long, long, int)>();
        HashSet<uint> hashSet = new HashSet<uint>();
        List<(string, int, long, long, long, long, int)> list6 = new List<(string, int, long, long, long, long, int)>();
        foreach (XzzPart part2 in board.Parts)
        {
            int side = (int)part2.Side;
            long num = long.MaxValue;
            long num2 = long.MaxValue;
            long num3 = long.MinValue;
            long num4 = long.MinValue;
            foreach (XzzPin pin2 in part2.Pins)
            {
                long num5 = Cx(pin2.X);
                long num6 = Cy(pin2.Y);
                list3.Add($"{num5} {num6} {pin2.NetId} {list2.Count + 1}");
                list4.Add((num5, num6, pin2.NetId));
                num = Math.Min(num, num5);
                num2 = Math.Min(num2, num6);
                num3 = Math.Max(num3, num5);
                num4 = Math.Max(num4, num6);
                if (pin2.NetId != 0 && hashSet.Add(pin2.NetId))
                {
                    list5.Add((pin2.NetId, board.Nets.TryGetValue(pin2.NetId, out string? value) ? value : ("NET" + pin2.NetId), num5, num6, side));
                }
            }
            string text = part2.Name.Replace(' ', '_');
            list2.Add($"{text} {((side == 1) ? 4 : 8)} {list3.Count}");
            if (part2.Pins.Count == 0)
            {
                num = (num2 = (num3 = (num4 = 0L)));
            }
            else
            {
                if (num3 - num < 10)
                {
                    num -= 5;
                    num3 += 5;
                }
                if (num4 - num2 < 10)
                {
                    num2 -= 5;
                    num4 += 5;
                }
            }
            list6.Add((text, side, num, num2, num3, num4, part2.Pins.Count));
        }
        StringBuilder stringBuilder = new StringBuilder();
        switch (format)
        {
        case ExportFormat.Brd:
        {
            List<(uint, string, long, long, int)> list7 = (opt.WriteNails ? list5 : new List<(uint, string, long, long, int)>());
            StringBuilder stringBuilder2 = stringBuilder;
            StringBuilder stringBuilder12 = stringBuilder2;
            StringBuilder.AppendInterpolatedStringHandler handler = new StringBuilder.AppendInterpolatedStringHandler(36, 4, stringBuilder2);
            handler.AppendLiteral("str_length: 0\nvar_data: ");
            handler.AppendFormatted(list.Count);
            handler.AppendLiteral(" ");
            handler.AppendFormatted(board.Parts.Count);
            handler.AppendLiteral(" ");
            handler.AppendFormatted(list3.Count);
            handler.AppendLiteral(" ");
            handler.AppendFormatted(list7.Count);
            handler.AppendLiteral("\nFormat:\n");
            stringBuilder12.Append(ref handler);
            foreach (var item2 in list)
            {
                stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder13 = stringBuilder2;
                handler = new StringBuilder.AppendInterpolatedStringHandler(2, 2, stringBuilder2);
                handler.AppendFormatted(item2.Item1);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item2.Item2);
                handler.AppendLiteral("\n");
                stringBuilder13.Append(ref handler);
            }
            stringBuilder.Append("Parts:\n");
            foreach (string item3 in list2)
            {
                stringBuilder.Append(item3).Append('\n');
            }
            stringBuilder.Append("Pins:\n");
            foreach (string item4 in list3)
            {
                stringBuilder.Append(item4).Append('\n');
            }
            stringBuilder.Append("Nails:\n");
            foreach (var item5 in list7)
            {
                stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder14 = stringBuilder2;
                handler = new StringBuilder.AppendInterpolatedStringHandler(5, 5, stringBuilder2);
                handler.AppendFormatted(item5.Item1);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item5.Item2.Replace(' ', '_'));
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item5.Item3);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item5.Item4);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item5.Item5);
                handler.AppendLiteral("\n");
                stringBuilder14.Append(ref handler);
            }
            break;
        }
        case ExportFormat.Csv:
            stringBuilder.Append("refdes,x,y,width,height,net,type,side\n");
            foreach (var item6 in list6)
            {
                StringBuilder stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder11 = stringBuilder2;
                StringBuilder.AppendInterpolatedStringHandler handler = new StringBuilder.AppendInterpolatedStringHandler(8, 7, stringBuilder2);
                handler.AppendFormatted(item6.Item1);
                handler.AppendLiteral(",");
                handler.AppendFormatted(((double)(item6.Item3 + item6.Item5) / 2.0).ToString("0.##", CultureInfo.InvariantCulture));
                handler.AppendLiteral(",");
                handler.AppendFormatted(((double)(item6.Item4 + item6.Item6) / 2.0).ToString("0.##", CultureInfo.InvariantCulture));
                handler.AppendLiteral(",");
                handler.AppendFormatted(Math.Max(item6.Item5 - item6.Item3, 12L));
                handler.AppendLiteral(",");
                handler.AppendFormatted(Math.Max(item6.Item6 - item6.Item4, 12L));
                handler.AppendLiteral(",,");
                handler.AppendFormatted(PartType(item6.Item1));
                handler.AppendLiteral(",");
                handler.AppendFormatted((item6.Item2 == 1) ? "top" : "bottom");
                handler.AppendLiteral("\n");
                stringBuilder11.Append(ref handler);
            }
            break;
        default:
        {
            long value2 = ((list.Count > 0) ? Math.Max(0L, list.Max<(long, long)>(((long X, long Y) p) => p.X)) : 0);
            long value3 = ((list.Count > 0) ? Math.Max(0L, list.Max<(long, long)>(((long X, long Y) p) => p.Y)) : 0);
            StringBuilder stringBuilder2 = stringBuilder;
            StringBuilder stringBuilder3 = stringBuilder2;
            StringBuilder.AppendInterpolatedStringHandler handler = new StringBuilder.AppendInterpolatedStringHandler(11, 3, stringBuilder2);
            handler.AppendLiteral("BRDOUT: ");
            handler.AppendFormatted(list.Count);
            handler.AppendLiteral(" ");
            handler.AppendFormatted(value2);
            handler.AppendLiteral(" ");
            handler.AppendFormatted(value3);
            handler.AppendLiteral("\n");
            stringBuilder3.Append(ref handler);
            foreach (var item7 in list)
            {
                stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder4 = stringBuilder2;
                handler = new StringBuilder.AppendInterpolatedStringHandler(2, 2, stringBuilder2);
                handler.AppendFormatted(item7.Item1);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item7.Item2);
                handler.AppendLiteral("\n");
                stringBuilder4.Append(ref handler);
            }
            stringBuilder2 = stringBuilder;
            StringBuilder stringBuilder5 = stringBuilder2;
            handler = new StringBuilder.AppendInterpolatedStringHandler(7, 1, stringBuilder2);
            handler.AppendLiteral("NETS: ");
            handler.AppendFormatted(board.Nets.Count);
            handler.AppendLiteral("\n");
            stringBuilder5.Append(ref handler);
            foreach (KeyValuePair<uint, string> item8 in board.Nets.OrderBy<KeyValuePair<uint, string>, uint>((KeyValuePair<uint, string> k) => k.Key))
            {
                stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder6 = stringBuilder2;
                handler = new StringBuilder.AppendInterpolatedStringHandler(2, 2, stringBuilder2);
                handler.AppendFormatted(item8.Key);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item8.Value.Replace(' ', '_'));
                handler.AppendLiteral("\n");
                stringBuilder6.Append(ref handler);
            }
            stringBuilder2 = stringBuilder;
            StringBuilder stringBuilder7 = stringBuilder2;
            handler = new StringBuilder.AppendInterpolatedStringHandler(8, 1, stringBuilder2);
            handler.AppendLiteral("PARTS: ");
            handler.AppendFormatted(list6.Count);
            handler.AppendLiteral("\n");
            stringBuilder7.Append(ref handler);
            int num7 = 0;
            foreach (var item9 in list6)
            {
                num7 += item9.Item7;
                stringBuilder2 = stringBuilder;
                StringBuilder stringBuilder8 = stringBuilder2;
                handler = new StringBuilder.AppendInterpolatedStringHandler(7, 7, stringBuilder2);
                handler.AppendFormatted(item9.Item1);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item9.Item3);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item9.Item4);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item9.Item5);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item9.Item6);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(num7);
                handler.AppendLiteral(" ");
                handler.AppendFormatted(item9.Item2);
                handler.AppendLiteral("\n");
                stringBuilder8.Append(ref handler);
            }
            stringBuilder2 = stringBuilder;
            StringBuilder stringBuilder9 = stringBuilder2;
            handler = new StringBuilder.AppendInterpolatedStringHandler(7, 1, stringBuilder2);
            handler.AppendLiteral("PINS: ");
            handler.AppendFormatted(list4.Count);
            handler.AppendLiteral("\n");
            stringBuilder9.Append(ref handler);
            int num8 = 0;
            foreach (XzzPart part3 in board.Parts)
            {
                foreach (XzzPin pin3 in part3.Pins)
                {
                    _ = pin3;
                    (long, long, uint) tuple = list4[num8++];
                    stringBuilder2 = stringBuilder;
                    StringBuilder stringBuilder10 = stringBuilder2;
                    handler = new StringBuilder.AppendInterpolatedStringHandler(4, 4, stringBuilder2);
                    handler.AppendFormatted(tuple.Item1);
                    handler.AppendLiteral(" ");
                    handler.AppendFormatted(tuple.Item2);
                    handler.AppendLiteral(" ");
                    handler.AppendFormatted(tuple.Item3);
                    handler.AppendLiteral(" ");
                    handler.AppendFormatted((int)part3.Side);
                    handler.AppendLiteral("\n");
                    stringBuilder10.Append(ref handler);
                }
            }
            break;
        }
        }
        return stringBuilder.ToString();
        long Cx(double v)
        {
            return (long)Math.Round((v - x0) / unit, MidpointRounding.ToEven);
        }
        long Cy(double v)
        {
            return (long)Math.Round((opt.FlipY ? (y1 - v) : (v - y0)) / unit, MidpointRounding.ToEven);
        }
        void Feed(double num9, double num10)
        {
            if (num9 < x0)
            {
                x0 = num9;
            }
            if (num10 < y0)
            {
                y0 = num10;
            }
            if (num10 > y1)
            {
                y1 = num10;
            }
        }
    }

    private static string PartType(string n)
    {
        int i;
        for (i = 0; i < n.Length && char.IsLetter(n[i]); i++)
        {
        }
        string text = n.Substring(0, i).ToUpperInvariant();
        if (text != null)
        {
            int length = text.Length;
            if (length == 1)
            {
                switch (text[0])
                {
                case 'C':
                    return "Capacitor";
                case 'R':
                    return "Resistor";
                case 'L':
                    return "Inductor";
                case 'D':
                    return "Diode";
                case 'Q':
                    return "Transistor";
                case 'U':
                    break;
                case 'J':
                case 'P':
                    goto IL_017b;
                case 'F':
                    return "Fuse";
                case 'X':
                case 'Y':
                    return "Crystal";
                case 'T':
                    goto IL_019b;
                default:
                    goto IL_01a3;
                }
                goto IL_0173;
            }
            if (length == 2)
            {
                char c = text[0];
                if ((uint)c <= 70u)
                {
                    if (c != 'C')
                    {
                        if (c == 'F' && text == "FB")
                        {
                            return "Ferrite";
                        }
                    }
                    else if (text == "CN")
                    {
                        goto IL_017b;
                    }
                }
                else if (c != 'I')
                {
                    if (c != 'S')
                    {
                        if (c == 'T' && text == "TP")
                        {
                            goto IL_019b;
                        }
                    }
                    else if (text == "SW")
                    {
                        return "Switch";
                    }
                }
                else if (text == "IC")
                {
                    goto IL_0173;
                }
            }
        }
        goto IL_01a3;
        IL_017b:
        return "Connector";
        IL_019b:
        return "Testpoint";
        IL_0173:
        return "IC";
        IL_01a3:
        return "Part";
    }
}
