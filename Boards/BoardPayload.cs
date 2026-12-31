namespace RepairBench.Boards
{
    public static class BoardPayload
    {
        public static object From(string fileName, BoardViewImportService.ImportResult r)
        {
            var comps = new List<object>(r.Components.Count);
            var layout = new BoardLayout();
            if (r.MmPerUnit.Count > 0) { layout.Mm = r.MmPerUnit; layout.MmFrom = r.MmFrom; layout.MmRough = r.MmRough; }
            if (r.Outline.Count > 0)
                layout.Outline = r.Outline.ToDictionary(kv => kv.Key, kv => kv.Value.Select(poly => poly.Select(pt =>
                    kv.Key == "1" && r.TopViewCoordinates ? new[] { Math.Round(1000 - pt[0], 1), pt[1] } : pt).ToList()).ToList());
            layout.Nets = r.Nets;
            layout.Copper = r.Copper;   // tracks, vias and copper areas from KiCad / Eagle files
            int id = 0;
            foreach (var pc in r.Components)
            {
                id++;
                bool bottom = string.Equals(pc.Side, "Bottom", StringComparison.OrdinalIgnoreCase);
                bool m = bottom && r.TopViewCoordinates;
                if (pc.Pads.Count > 0) layout.Pads[id.ToString()] = pc.Pads.Select(pd => new[] { m ? -pd[0] : pd[0], pd[1], pd[2] }).ToList();
                comps.Add(new
                {
                    componentId = id, refDesignator = Clip(pc.RefDesignator, 40), componentType = Clip(pc.ComponentType, 40),
                    partNumber = Clip(pc.PartNumber, 100), value = Clip(pc.Value, 100), package = Clip(pc.Package, 100),
                    shortDescription = Clip(pc.Description, 480), netName = Clip(pc.NetName, 80),
                    positionX = m ? 1 - pc.PositionX : pc.PositionX, positionY = pc.PositionY, width = pc.Width, height = pc.Height,
                    side = bottom ? 1 : 0, rotation = pc.Rotation != null && m ? -pc.Rotation : pc.Rotation,
                });
            }
            return new
            {
                ok = true, success = true,
                name = fileName, format = r.FormatName.Length > 0 ? r.FormatName : r.Format, warnings = r.Warnings.Take(8), sizeMm = r.SizeMm,
                layout = layout.IsEmpty && layout.Mm == null ? null : layout,
                board = new { boardId = 0, boardName = Path.GetFileNameWithoutExtension(fileName), dimensionsMm = r.SizeMm },
                components = comps,
                knowledge = (object?)null,
            };
        }

        private static string? Clip(string? s, int max) => string.IsNullOrWhiteSpace(s) ? null : (s.Length > max ? s[..max] : s);
    }
}
