using System.Text.Json.Serialization;

namespace RepairBench.Boards
{
    public class BoardLayout
    {
        [JsonPropertyName("v")] public int V { get; set; } = 1;
        [JsonPropertyName("outline")] public Dictionary<string, List<List<double[]>>> Outline { get; set; } = new();
        [JsonPropertyName("nets")] public List<string> Nets { get; set; } = new();
        [JsonPropertyName("pads")] public Dictionary<string, List<double[]>> Pads { get; set; } = new();

        [JsonPropertyName("mm")] public Dictionary<string, double>? Mm { get; set; }
        [JsonPropertyName("mmFrom")] public string? MmFrom { get; set; }
        [JsonPropertyName("mmRough")] public bool MmRough { get; set; }
        [JsonPropertyName("photo")] public Dictionary<string, double[]>? Photo { get; set; }

        [JsonPropertyName("copper")] public CopperLayout? Copper { get; set; }

        public bool IsEmpty => Outline.Count == 0 && Pads.Count == 0 && Copper == null;
    }

    public class CopperLayout
    {
        [JsonPropertyName("layers")] public List<CopperLayer> Layers { get; set; } = new();
        [JsonPropertyName("tracks")] public List<double[]> Tracks { get; set; } = new();
        [JsonPropertyName("vias")] public List<double[]> Vias { get; set; } = new();
        [JsonPropertyName("zones")] public List<CopperZone> Zones { get; set; } = new();
    }
    public class CopperLayer
    {
        [JsonPropertyName("n")] public string Name { get; set; } = "";
        [JsonPropertyName("s")] public int Side { get; set; }
    }
    public class CopperZone
    {
        [JsonPropertyName("l")] public int Layer { get; set; }
        [JsonPropertyName("net")] public int Net { get; set; } = -1;
        [JsonPropertyName("p")] public List<List<double[]>> Polys { get; set; } = new();
    }
}
