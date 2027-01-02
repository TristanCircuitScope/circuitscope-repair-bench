using System.Collections.Generic;
using System.Linq;

namespace XzzPcb;

public readonly record struct Pt(double X, double Y);

public enum BoardSide
{
    Top = 1,
    Bottom
}

public sealed class XzzPin
{
    public string Name { get; init; } = "";

    public int X { get; init; }

    public int Y { get; init; }

    public uint NetId { get; init; }
}

public sealed class XzzPart
{
    public string Name { get; init; } = "";

    public BoardSide Side { get; init; }

    public List<XzzPin> Pins { get; } = new List<XzzPin>();
}

public sealed class XzzBoard
{
    public const double UnitsPerMm = 1000000.0;

    public List<XzzPart> Parts { get; } = new List<XzzPart>();

    public Dictionary<uint, string> Nets { get; } = new Dictionary<uint, string>();

    public List<List<Pt>> OutlinePieces { get; } = new List<List<Pt>>();

    public int PinCount => Parts.Sum((XzzPart p) => p.Pins.Count);

    public string NetName(uint id)
    {
        if (id == 0 || !Nets.TryGetValue(id, out string? value))
        {
            return "";
        }
        return value;
    }
}
