using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
namespace XzzPcb;

/// <summary>Turns the loose outline pieces into closed board loops (joins arcs/lines, fills pockets that contain parts).</summary>
public static class OutlineBuilder
{
    private const double Tol = 20000;            // 20 µm in file units
    private const double Tol2 = Tol * Tol;

    private static double D2(Pt a, Pt b) => (a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y);
    private static bool Closed(List<Pt> l, int minCount) => l.Count > minCount && D2(l[0], l[^1]) <= Tol2;

    private static double Area(List<Pt> l)
    {
        double a = 0;
        for (int i = 0; i < l.Count - 1; i++) a += l[i].X * l[i + 1].Y - l[i + 1].X * l[i].Y;
        return Math.Abs(a / 2);
    }

    private static bool Inside(Pt p, List<Pt> l)
    {
        bool c = false;
        for (int i = 0, j = l.Count - 1; i < l.Count; j = i++)
        {
            var a = l[i]; var b = l[j];
            if ((a.Y > p.Y) != (b.Y > p.Y) && p.X < (b.X - a.X) * (p.Y - a.Y) / (b.Y - a.Y) + a.X) c = !c;
        }
        return c;
    }

    /// <summary>Closed loops of the board outline (no join lines between them).</summary>
    public static List<List<Pt>> BuildLoops(XzzBoard board, bool includeInner = false, bool fillCutouts = true)
    {
        var pins = new List<Pt>();
        foreach (var part in board.Parts) foreach (var pin in part.Pins) pins.Add(new Pt(pin.X, pin.Y));
        return BuildLoops(board.OutlinePieces, includeInner, pins, fillCutouts);
    }

    public static List<List<Pt>> BuildLoops(List<List<Pt>> items, bool includeInner, List<Pt> pins, bool fillCutouts)
    {
        var rest = items.Select(i => i.ToList()).ToList();
        var loops = new List<List<Pt>>();
        if (rest.Count == 0) return loops;

        // chain pieces: always continue with the nearest free end; new loop when the gap > 20 µm
        var cur = rest[0].ToList(); rest.RemoveAt(0);
        while (rest.Count > 0)
        {
            var e = cur[^1];
            int bk = 0, bf = 0; double bd = double.PositiveInfinity;
            for (int i = 0; i < rest.Count; i++)
            {
                var it = rest[i];
                double d0 = D2(e, it[0]), d1 = D2(e, it[^1]);
                if (d0 < bd) { bd = d0; bk = i; bf = 0; }
                if (d1 < bd) { bd = d1; bk = i; bf = 1; }
            }
            var piece = rest[bk]; rest.RemoveAt(bk);
            if (bf == 1) piece.Reverse();
            if (bd > Tol2) { loops.Add(cur); cur = piece.ToList(); }
            else cur.AddRange(piece);
        }
        loops.Add(cur);

        if (fillCutouts && pins.Count > 0) FillPartCutouts(loops, pins);

        if (loops.Count > 1)
        {
            // drop tiny closed shapes (< 2% of the biggest loop): chip / keep-out boxes, not board edges
            double big = loops.Max(l => Closed(l, 2) ? Area(l) : 0);
            var kept = loops.Where(l => !Closed(l, 2) || Area(l) >= 0.02 * big).ToList();
            if (kept.Count > 0) { loops.Clear(); loops.AddRange(kept); }
        }

        if (!includeInner && loops.Count > 1)
        {
            // drop closed loops that lie inside a larger closed loop (holes / cut-outs)
            var ar = loops.Select(l => Closed(l, 2) ? Area(l) : 0).ToList();
            var keep = new List<List<Pt>>();
            for (int i = 0; i < loops.Count; i++)
            {
                var l = loops[i];
                bool hole = Closed(l, 2) && Enumerable.Range(0, loops.Count)
                    .Any(j => j != i && Closed(loops[j], 2) && ar[j] > ar[i] && Inside(l[0], loops[j]));
                if (!hole) keep.Add(l);
            }
            if (keep.Count > 0) { loops.Clear(); loops.AddRange(keep); }
        }
        return loops;
    }

    /// <summary>Single polyline of the whole outline (loops joined by the shortest link) – what the .brd formats want.</summary>
    public static List<Pt> Join(List<List<Pt>> loopsIn)
    {
        var loops = loopsIn.Select(l => l.ToList()).ToList();
        if (loops.Count == 0) return new List<Pt>();

        if (loops.Count > 1 && Closed(loops[0], 2))
        {
            // rotate first loop to start at the point nearest any other loop
            var l0 = loops[0]; int bi = 0; double bd = double.PositiveInfinity;
            for (int i = 0; i < l0.Count - 1; i++)
                for (int j = 1; j < loops.Count; j++)
                    foreach (var q in loops[j]) { double d = D2(l0[i], q); if (d < bd) { bd = d; bi = i; } }
            var r = l0.Skip(bi).Take(l0.Count - 1 - bi).ToList();
            r.AddRange(l0.Take(bi + 1));
            loops[0] = r;
        }

        var pts = loops[0];
        for (int k = 1; k < loops.Count; k++)
        {
            var lp = loops[k];
            var e = pts[^1];
            if (Closed(lp, 2))
            {
                int bi = 0; double bd = double.PositiveInfinity;
                for (int i = 0; i < lp.Count - 1; i++) { double d = D2(e, lp[i]); if (d < bd) { bd = d; bi = i; } }
                var r = lp.Skip(bi).Take(lp.Count - 1 - bi).ToList();
                r.AddRange(lp.Take(bi + 1));
                lp = r;
            }
            else if (D2(e, lp[^1]) < D2(e, lp[0])) { lp = lp.ToList(); lp.Reverse(); }
            pts.AddRange(lp);
        }
        return pts;
    }

    /// <summary>Fill concave pockets (e.g. a notch) of a board loop when parts sit inside them, so every part ends up on the board.</summary>
    private static void FillPartCutouts(List<List<Pt>> loops, List<Pt> pins)
    {
        var ar = loops.Select(l => Closed(l, 3) ? Area(l) : 0).ToList();
        double maxA = ar.Count > 0 ? ar.Max() : 0;
        if (maxA <= 0) return;
        var big = ar.Select(a => a >= maxA * 0.05).ToList();
        var strays = pins.Where(p => !Enumerable.Range(0, loops.Count).Any(i => big[i] && Inside(p, loops[i]))).ToList();
        if (strays.Count == 0) return;

        for (int li = 0; li < loops.Count; li++)
        {
            if (!big[li]) continue;
            var L = loops[li].Take(loops[li].Count - 1).ToList();
            int n = L.Count;
            var idx = Enumerable.Range(0, n).OrderBy(i => L[i].X).ThenBy(i => L[i].Y).ToList();
            double Cr(int o, int a, int b) => (L[a].X - L[o].X) * (L[b].Y - L[o].Y) - (L[a].Y - L[o].Y) * (L[b].X - L[o].X);
            var lo = new List<int>(); var up = new List<int>();
            foreach (var i in idx) { while (lo.Count > 1 && Cr(lo[^2], lo[^1], i) <= 0) lo.RemoveAt(lo.Count - 1); lo.Add(i); }
            for (int k = idx.Count - 1; k >= 0; k--) { int i = idx[k]; while (up.Count > 1 && Cr(up[^2], up[^1], i) <= 0) up.RemoveAt(up.Count - 1); up.Add(i); }
            var hull = lo.Concat(up).Distinct().OrderBy(i => i).ToList();

            var drop = new HashSet<int>();
            for (int h = 0; h < hull.Count; h++)
            {
                int a = hull[h], b = hull[(h + 1) % hull.Count];
                var path = new List<Pt>();
                for (int i = a; i != b; i = (i + 1) % n) path.Add(L[i]);
                path.Add(L[b]);
                if (path.Count <= 2) continue;
                if (strays.Any(p => Inside(p, path)))
                    for (int i = (a + 1) % n; i != b; i = (i + 1) % n) drop.Add(i);
            }
            if (drop.Count > 0)
            {
                var F = new List<Pt>();
                for (int i = 0; i < n; i++) if (!drop.Contains(i)) F.Add(L[i]);
                F.Add(F[0]);
                loops[li] = F;
            }
        }

        // shapes now lying inside a board loop (e.g. the chip's outline) are no longer needed
        for (int i = loops.Count - 1; i >= 0; i--)
        {
            if (big[i]) continue;
            var l = loops[i];
            var c = new Pt(l.Average(p => p.X), l.Average(p => p.Y));
            bool inB = false;
            for (int j = 0; j < loops.Count; j++) if (big[j] && Inside(c, loops[j])) { inB = true; break; }
            if (inB) { loops.RemoveAt(i); big.RemoveAt(i); }
        }
    }
}
