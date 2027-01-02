using System;
using System.Collections.Generic;
using System.Linq;

namespace XzzPcb;

public static class OutlineBuilder
{
    private const double Tol = 20000.0;

    private const double Tol2 = 400000000.0;

    private static double D2(Pt a, Pt b)
    {
        return (a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y);
    }

    private static bool Closed(List<Pt> l, int minCount)
    {
        if (l.Count > minCount)
        {
            return D2(l[0], l[l.Count - 1]) <= 400000000.0;
        }
        return false;
    }

    private static double Area(List<Pt> l)
    {
        double num = 0.0;
        for (int i = 0; i < l.Count - 1; i++)
        {
            num += l[i].X * l[i + 1].Y - l[i + 1].X * l[i].Y;
        }
        return Math.Abs(num / 2.0);
    }

    private static bool Inside(Pt p, List<Pt> l)
    {
        bool flag = false;
        int num = 0;
        int index = l.Count - 1;
        while (num < l.Count)
        {
            Pt pt = l[num];
            Pt pt2 = l[index];
            if (pt.Y > p.Y != pt2.Y > p.Y && p.X < (pt2.X - pt.X) * (p.Y - pt.Y) / (pt2.Y - pt.Y) + pt.X)
            {
                flag = !flag;
            }
            index = num++;
        }
        return flag;
    }

    public static List<List<Pt>> BuildLoops(XzzBoard board, bool includeInner = false, bool fillCutouts = true)
    {
        List<Pt> list = new List<Pt>();
        foreach (XzzPart part in board.Parts)
        {
            foreach (XzzPin pin in part.Pins)
            {
                list.Add(new Pt(pin.X, pin.Y));
            }
        }
        return BuildLoops(board.OutlinePieces, includeInner, list, fillCutouts);
    }

    public static List<List<Pt>> BuildLoops(List<List<Pt>> items, bool includeInner, List<Pt> pins, bool fillCutouts)
    {
        List<List<Pt>> list = items.Select((List<Pt> source) => source.ToList()).ToList();
        List<List<Pt>> loops = new List<List<Pt>>();
        if (list.Count == 0)
        {
            return loops;
        }
        List<Pt> list2 = list[0].ToList();
        list.RemoveAt(0);
        while (list.Count > 0)
        {
            List<Pt> list3 = list2;
            Pt a = list3[list3.Count - 1];
            int index = 0;
            int num = 0;
            double num2 = double.PositiveInfinity;
            for (int num3 = 0; num3 < list.Count; num3++)
            {
                List<Pt> list4 = list[num3];
                double num4 = D2(a, list4[0]);
                double num5 = D2(a, list4[list4.Count - 1]);
                if (num4 < num2)
                {
                    num2 = num4;
                    index = num3;
                    num = 0;
                }
                if (num5 < num2)
                {
                    num2 = num5;
                    index = num3;
                    num = 1;
                }
            }
            List<Pt> list5 = list[index];
            list.RemoveAt(index);
            if (num == 1)
            {
                list5.Reverse();
            }
            if (num2 > 400000000.0)
            {
                loops.Add(list2);
                list2 = list5.ToList();
            }
            else
            {
                list2.AddRange(list5);
            }
        }
        loops.Add(list2);
        if (fillCutouts && pins.Count > 0)
        {
            FillPartCutouts(loops, pins);
        }
        if (loops.Count > 1)
        {
            double big = loops.Max((List<Pt> l2) => (!Closed(l2, 2)) ? 0.0 : Area(l2));
            List<List<Pt>> list6 = loops.Where((List<Pt> l2) => !Closed(l2, 2) || Area(l2) >= 0.02 * big).ToList();
            if (list6.Count > 0)
            {
                loops.Clear();
                loops.AddRange(list6);
            }
        }
        if (!includeInner && loops.Count > 1)
        {
            List<double> ar = loops.Select((List<Pt> l2) => (!Closed(l2, 2)) ? 0.0 : Area(l2)).ToList();
            List<List<Pt>> list7 = new List<List<Pt>>();
            for (int i = 0; i < loops.Count; i++)
            {
                List<Pt> l = loops[i];
                if (!Closed(l, 2) || !Enumerable.Range(0, loops.Count).Any((int j) => j != i && Closed(loops[j], 2) && ar[j] > ar[i] && Inside(l[0], loops[j])))
                {
                    list7.Add(l);
                }
            }
            if (list7.Count > 0)
            {
                loops.Clear();
                loops.AddRange(list7);
            }
        }
        return loops;
    }

    public static List<Pt> Join(List<List<Pt>> loopsIn)
    {
        List<List<Pt>> list = loopsIn.Select((List<Pt> l) => l.ToList()).ToList();
        if (list.Count == 0)
        {
            return new List<Pt>();
        }
        if (list.Count > 1 && Closed(list[0], 2))
        {
            List<Pt> list2 = list[0];
            int num = 0;
            double num2 = double.PositiveInfinity;
            for (int num3 = 0; num3 < list2.Count - 1; num3++)
            {
                for (int num4 = 1; num4 < list.Count; num4++)
                {
                    foreach (Pt item in list[num4])
                    {
                        double num5 = D2(list2[num3], item);
                        if (num5 < num2)
                        {
                            num2 = num5;
                            num = num3;
                        }
                    }
                }
            }
            List<Pt> list3 = list2.Skip(num).Take(list2.Count - 1 - num).ToList();
            list3.AddRange(list2.Take(num + 1));
            list[0] = list3;
        }
        List<Pt> list4 = list[0];
        for (int num6 = 1; num6 < list.Count; num6++)
        {
            List<Pt> list5 = list[num6];
            Pt a = list4[list4.Count - 1];
            if (Closed(list5, 2))
            {
                int num7 = 0;
                double num8 = double.PositiveInfinity;
                for (int num9 = 0; num9 < list5.Count - 1; num9++)
                {
                    double num10 = D2(a, list5[num9]);
                    if (num10 < num8)
                    {
                        num8 = num10;
                        num7 = num9;
                    }
                }
                List<Pt> list6 = list5.Skip(num7).Take(list5.Count - 1 - num7).ToList();
                list6.AddRange(list5.Take(num7 + 1));
                list5 = list6;
            }
            else
            {
                List<Pt> list7 = list5;
                if (D2(a, list7[list7.Count - 1]) < D2(a, list5[0]))
                {
                    list5 = list5.ToList();
                    list5.Reverse();
                }
            }
            list4.AddRange(list5);
        }
        return list4;
    }

    private static void FillPartCutouts(List<List<Pt>> loops, List<Pt> pins)
    {
        List<double> list = loops.Select((List<Pt> l) => (!Closed(l, 3)) ? 0.0 : Area(l)).ToList();
        double maxA = ((list.Count > 0) ? list.Max() : 0.0);
        if (maxA <= 0.0)
        {
            return;
        }
        List<bool> big = list.Select((double a) => a >= maxA * 0.05).ToList();
        List<Pt> list2 = pins.Where((Pt p2) => !Enumerable.Range(0, loops.Count).Any((int i) => big[i] && Inside(p2, loops[i]))).ToList();
        if (list2.Count == 0)
        {
            return;
        }
        for (int num = 0; num < loops.Count; num++)
        {
            if (!big[num])
            {
                continue;
            }
            List<Pt> L = loops[num].Take(loops[num].Count - 1).ToList();
            int count = L.Count;
            List<int> list3 = (from i in Enumerable.Range(0, count)
                orderby L[i].X, L[i].Y
                select i).ToList();
            List<int> list4 = new List<int>();
            List<int> list5 = new List<int>();
            foreach (int item in list3)
            {
                while (list4.Count > 1)
                {
                    if (!(Cr(list4[list4.Count - 2], list4[list4.Count - 1], item) <= 0.0))
                    {
                        break;
                    }
                    list4.RemoveAt(list4.Count - 1);
                }
                list4.Add(item);
            }
            for (int num2 = list3.Count - 1; num2 >= 0; num2--)
            {
                int num3 = list3[num2];
                while (list5.Count > 1)
                {
                    if (!(Cr(list5[list5.Count - 2], list5[list5.Count - 1], num3) <= 0.0))
                    {
                        break;
                    }
                    list5.RemoveAt(list5.Count - 1);
                }
                list5.Add(num3);
            }
            List<int> list6 = (from i in list4.Concat(list5).Distinct()
                orderby i
                select i).ToList();
            HashSet<int> hashSet = new HashSet<int>();
            for (int num4 = 0; num4 < list6.Count; num4++)
            {
                int num5 = list6[num4];
                int num6 = list6[(num4 + 1) % list6.Count];
                List<Pt> path = new List<Pt>();
                for (int num7 = num5; num7 != num6; num7 = (num7 + 1) % count)
                {
                    path.Add(L[num7]);
                }
                path.Add(L[num6]);
                if (path.Count > 2 && list2.Any((Pt p2) => Inside(p2, path)))
                {
                    for (int num8 = (num5 + 1) % count; num8 != num6; num8 = (num8 + 1) % count)
                    {
                        hashSet.Add(num8);
                    }
                }
            }
            if (hashSet.Count <= 0)
            {
                continue;
            }
            List<Pt> list7 = new List<Pt>();
            for (int num9 = 0; num9 < count; num9++)
            {
                if (!hashSet.Contains(num9))
                {
                    list7.Add(L[num9]);
                }
            }
            list7.Add(list7[0]);
            loops[num] = list7;
            double Cr(int o, int a, int b)
            {
                return (L[a].X - L[o].X) * (L[b].Y - L[o].Y) - (L[a].Y - L[o].Y) * (L[b].X - L[o].X);
            }
        }
        for (int num10 = loops.Count - 1; num10 >= 0; num10--)
        {
            if (!big[num10])
            {
                List<Pt> source = loops[num10];
                Pt p = new Pt(source.Average((Pt pt) => pt.X), source.Average((Pt pt) => pt.Y));
                bool flag = false;
                for (int num11 = 0; num11 < loops.Count; num11++)
                {
                    if (big[num11] && Inside(p, loops[num11]))
                    {
                        flag = true;
                        break;
                    }
                }
                if (flag)
                {
                    loops.RemoveAt(num10);
                    big.RemoveAt(num10);
                }
            }
        }
    }
}
