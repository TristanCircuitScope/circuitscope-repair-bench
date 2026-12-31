using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace XzzPcb;

/// <summary>Reads XZZPCB boardview (.pcb) files.</summary>
public static class XzzParser
{
    // DES-ECB key used for the encrypted part blocks.
    private static readonly byte[] PartKey = { 0xDC, 0xFC, 0x12, 0xAC, 0, 0, 0, 0 };

    public static XzzBoard Load(string path) => Parse(File.ReadAllBytes(path));

    public static XzzBoard Load(Stream stream)
    {
        using var ms = new MemoryStream();
        stream.CopyTo(ms);
        return Parse(ms.ToArray());
    }

    public static XzzBoard Parse(byte[] raw)
    {
        if (raw.Length < 0x30) throw new InvalidDataException("File too small to be an XZZPCB boardview.");

        // 1. whole file is XOR-obfuscated; key = byte at 0x10 (0 = not obfuscated)
        byte key = raw[0x10];
        var x = new byte[raw.Length];
        for (int i = 0; i < raw.Length; i++) x[i] = (byte)(raw[i] ^ key);
        if (Encoding.ASCII.GetString(x, 0, 6) != "XZZPCB")
            throw new InvalidDataException("Not an XZZPCB boardview file (header check failed).");

        uint U32(byte[] b, int o) => BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(o, 4));
        int I32(byte[] b, int o) => BinaryPrimitives.ReadInt32LittleEndian(b.AsSpan(o, 4));

        int main = 0x20 + (int)U32(x, 0x20);
        int mainSize = (int)U32(x, main);
        int netOff = 0x20 + (int)U32(x, 0x28);

        var board = new XzzBoard();

        // 2. net table: [len][id][name...]
        int q = netOff + 4, nend = q + (int)U32(x, netOff);
        while (q + 8 <= nend)
        {
            int l = (int)U32(x, q);
            if (l < 8) break;
            uint id = U32(x, q + 4);
            board.Nets[id] = DecodeString(x, q + 8, l - 8).Replace("\0", "");
            q += l;
        }

        // 3. main block list: [type:1][len:4][payload]
        foreach (var (type, off, len) in Blocks(x, main + 4, main + 4 + mainSize))
        {
            var pb = new byte[len];
            Buffer.BlockCopy(x, off, pb, 0, len);

            if (type == 5 && U32(pb, 0) == 28)            // outline line segment
            {
                board.OutlinePieces.Add(new List<Pt> { new(I32(pb, 4), I32(pb, 8)), new(I32(pb, 12), I32(pb, 16)) });
            }
            else if (type == 1 && U32(pb, 0) == 28)       // outline arc: cx, cy, r, a1, a2 (deg * 1e4, CCW)
            {
                board.OutlinePieces.Add(ArcPoints(I32(pb, 4), I32(pb, 8), I32(pb, 12), I32(pb, 16), I32(pb, 20)));
            }
            else if (type == 7)                           // part
            {
                var p = DecryptParts(pb);
                int size = (int)U32(p, 0);
                var side = U32(p, 4) == 1 ? BoardSide.Top : BoardSide.Bottom;
                int nl = (int)U32(p, 22);
                string name = DecodeString(p, 26, nl);
                var xp = new XzzPart { Name = name, Side = side };
                foreach (var (tt, poff, plen) in Blocks(p, 26 + nl, 4 + size))
                {
                    if (tt != 9) continue;
                    var pp = new byte[plen];
                    Buffer.BlockCopy(p, poff, pp, 0, plen);
                    int pl = (int)U32(pp, 20);
                    xp.Pins.Add(new XzzPin
                    {
                        Name = DecodeString(pp, 24, pl),
                        X = I32(pp, 4),
                        Y = I32(pp, 8),
                        NetId = U32(pp, 24 + pl + 27 + 5),
                    });
                }
                board.Parts.Add(xp);
            }
        }
        return board;
    }

    private static IEnumerable<(int type, int off, int len)> Blocks(byte[] b, int o, int end)
    {
        while (o < end)
        {
            // some files pad between blocks with zero words: step over them
            if (o + 4 <= b.Length && BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(o, 4)) == 0) { o += 4; continue; }
            if (o + 5 > b.Length) throw new InvalidDataException($"Block overrun at {o} of {b.Length}.");
            int t = b[o];
            int l = (int)BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(o + 1, 4));
            if (l < 0 || o + 5 + l > b.Length) throw new InvalidDataException($"Block overrun at {o} of {b.Length}.");
            yield return (t, o + 5, l);
            o += 5 + l;
        }
    }

    private static byte[] DecryptParts(byte[] data)
    {
        // Single DES, ECB, no padding. Any trailing partial block is left as zeros (matches the original tool).
        var outp = new byte[data.Length];
        int full = data.Length / 8 * 8;
        if (full == 0) return outp;
        using var des = DES.Create();
        des.Mode = CipherMode.ECB;
        des.Padding = PaddingMode.None;
        using var dec = des.CreateDecryptor(PartKey, null);
        var plain = dec.TransformFinalBlock(data, 0, full);
        Buffer.BlockCopy(plain, 0, outp, 0, full);
        return outp;
    }

    private static List<Pt> ArcPoints(double cx, double cy, double r, double a1, double a2)
    {
        a1 /= 1e4; a2 /= 1e4;
        double sw = a2 - a1;
        if (sw <= 0) sw += 360;
        int n = Math.Max(2, (int)Math.Ceiling(sw / 10));
        var o = new List<Pt>(n + 1);
        for (int k = 0; k <= n; k++)
        {
            double a = (a1 + sw * k / n) * Math.PI / 180;
            o.Add(new Pt(cx + r * Math.Cos(a), cy + r * Math.Sin(a)));
        }
        return o;
    }

    private static Encoding? _gbk;
    private static string DecodeString(byte[] b, int off, int len)
    {
        if (len <= 0) return "";
        try { return new UTF8Encoding(false, true).GetString(b, off, len); } catch (DecoderFallbackException) { }
        try
        {
            if (_gbk == null)
            {
                Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
                _gbk = Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
            }
            return _gbk.GetString(b, off, len);
        }
        catch (Exception) { }
        return Encoding.Latin1.GetString(b, off, len);
    }
}
