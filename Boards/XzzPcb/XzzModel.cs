using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
namespace XzzPcb;

/// <summary>Which side of the board a part sits on (XZZ stores 1 = top, anything else = bottom).</summary>
public enum BoardSide { Top = 1, Bottom = 2 }

/// <summary>Point in raw XZZ file units (1 unit = 0.000001 mm).</summary>
public readonly record struct Pt(double X, double Y);

public sealed class XzzPin
{
    public string Name { get; init; } = "";
    public int X { get; init; }
    public int Y { get; init; }
    /// <summary>Net id (0 = no net). Look the name up in <see cref="XzzBoard.Nets"/>.</summary>
    public uint NetId { get; init; }
}

public sealed class XzzPart
{
    public string Name { get; init; } = "";
    public BoardSide Side { get; init; }
    public List<XzzPin> Pins { get; } = new();
}

public sealed class XzzBoard
{
    /// <summary>File units per millimetre.</summary>
    public const double UnitsPerMm = 1_000_000.0;

    public List<XzzPart> Parts { get; } = new();
    /// <summary>Net id -> net name.</summary>
    public Dictionary<uint, string> Nets { get; } = new();
    /// <summary>Raw outline pieces from layer 28 (straight segments and tessellated arcs), in file units.</summary>
    public List<List<Pt>> OutlinePieces { get; } = new();

    public string NetName(uint id) => id != 0 && Nets.TryGetValue(id, out var n) ? n : "";
    public int PinCount => Parts.Sum(p => p.Pins.Count);
}
