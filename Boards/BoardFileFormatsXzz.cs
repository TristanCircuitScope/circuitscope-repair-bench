using System.Text;

namespace RepairBench.Boards
{
    public partial class BoardViewImportService
    {
        private ImportResult ParseXzz(byte[] data)
        {
            const string bad = "This XZZ .pcb file couldn't be read (it may be damaged, or a version that isn't supported).";
            try
            {
                var board = XzzPcb.XzzParser.Parse(data);

                // .brd is split on spaces, so a part with no name (or a tab / line break in it) would shift every pin
                for (int i = 0; i < board.Parts.Count; i++)
                {
                    var old = board.Parts[i];
                    var name = string.Join("_", old.Name.Replace("\0", "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
                    var part = new XzzPcb.XzzPart { Name = name.Length > 0 ? name : "PART" + (i + 1), Side = old.Side };
                    part.Pins.AddRange(old.Pins);
                    board.Parts[i] = part;
                }

                var brd = XzzPcb.BoardExporter.Export(board, XzzPcb.ExportFormat.Brd);
                var r = ParseText("board.brd", brd);
                if (!r.Success) return Fail("xzz", $"{bad} Detail: read {board.Parts.Count} parts and {board.Nets.Count} nets. {r.Error}");
                r.Format = "xzz";
                r.FormatName = "XZZ .pcb";
                for (int i = 0; i < r.Warnings.Count; i++) r.Warnings[i] = r.Warnings[i].Replace("BRD boardview file", "XZZ .pcb file");
                return r;
            }
            catch (Exception ex) when (ex is not OutOfMemoryException) { return Fail("xzz", $"{bad} Detail: {ex.GetType().Name}: {ex.Message}"); }
        }
    }
}
