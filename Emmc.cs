using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace RepairBench;

public sealed class Emmc(Store store)
{
    public record Disk(int Number, string Path, string Name, string Bus, long Size, int Sector, string Letters = "");
    const long BiggestChip = 300_000_000_000;
    sealed record Job(string Rel, string Progress, long Repair, string Label, Disk Disk) { public bool Done, Write; public string Source = ""; public string? Error; public JsonObject? File; }

    Job? _job;

    public static List<Disk> Disks()
    {
        var test = Environment.GetEnvironmentVariable("BENCH_TEST_DISK");
        if (!OperatingSystem.IsWindows()) return test != null && File.Exists(test) ? [new(9, test, "Test eMMC reader", "USB", new FileInfo(test).Length, 512)] : [];
        var ps = new ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
        foreach (var a in new[] { "-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; @(Get-Disk | Select-Object Number,FriendlyName,@{n='Bus';e={[string]$_.BusType}},Size,LogicalSectorSize,IsBoot,IsSystem,@{n='Letters';e={@(Get-Partition -DiskNumber $_.Number -ErrorAction SilentlyContinue | Where-Object DriveLetter | ForEach-Object { [string]$_.DriveLetter }) -join ', '}}) | ConvertTo-Json -Compress" }) ps.ArgumentList.Add(a);
        using var p = Process.Start(ps)!;
        var text = p.StandardOutput.ReadToEnd();
        p.WaitForExit();
        if (string.IsNullOrWhiteSpace(text)) return [];
        var node = JsonNode.Parse(text);
        var rows = node is JsonArray arr ? arr.OfType<JsonObject>() : [(JsonObject)node!];
        return rows.Where(d => (bool?)d["IsBoot"] != true && (bool?)d["IsSystem"] != true && (string?)d["Bus"] is "USB" or "SD" or "MMC")
            .Where(d => ((long?)d["Size"] ?? 0) > 0)
            .Select(d => new Disk((int)d["Number"]!, $@"\\.\PhysicalDrive{(int)d["Number"]!}", (string?)d["FriendlyName"] ?? "Disk", (string)d["Bus"]!, (long)d["Size"]!, Math.Max(512, (int?)d["LogicalSectorSize"] ?? 512), (string?)d["Letters"] ?? "")).ToList();
    }

    public JsonObject Status()
    {
        var j = _job;
        if (j == null) return new JsonObject { ["state"] = "idle" };
        var o = new JsonObject { ["state"] = j.Done ? j.Error == null ? "done" : "failed" : "reading", ["name"] = j.Write ? j.Source : Path.GetFileName(j.Rel), ["write"] = j.Write, ["size"] = j.Disk.Size, ["error"] = j.Error, ["file"] = j.File?.DeepClone() };
        try
        {
            if (File.Exists(j.Progress) && JsonNode.Parse(ReadShared(j.Progress)) is JsonObject p) foreach (var kv in p) o[kv.Key] ??= kv.Value?.DeepClone();
        }
        catch (Exception e) when (e is IOException or JsonException) { }
        return o;
    }

    static string ReadShared(string path)
    {
        using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var r = new StreamReader(f);
        return r.ReadToEnd();
    }

    const string NotHere = "Apps from the Microsoft Store are not allowed to read or write whole disks. Use the version from the CircuitScope website for this tool.";

    public string? Start(int number, long repair, string label, bool verify)
    {
        if (Updates.FromStore) return NotHere;
        if (_job is { Done: false }) return "A backup is already running.";
        var disk = Disks().FirstOrDefault(d => d.Number == number);
        if (disk == null) return "That reader is no longer connected.";
        if (store.RepairRow(repair) == null) return "Open a repair first.";
        var drive = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(store.Root))!);
        if (drive.AvailableFreeSpace < disk.Size + (200L << 20)) return $"There is not enough space. The backup needs {disk.Size / 1e9:0.0} GB and this drive has {drive.AvailableFreeSpace / 1e9:0.0} GB free.";
        var rel = store.NewPath(repair, "dump", (label == "" ? "eMMC" : label) + " " + DateTime.Now.ToString("yyyy-MM-dd HHmm") + ".bin");
        var job = new Job(rel, Path.Combine(Path.GetTempPath(), "bench-emmc-" + Guid.NewGuid().ToString("N") + ".json"), repair, label, disk);
        var info = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = OperatingSystem.IsWindows(), WindowStyle = ProcessWindowStyle.Hidden };
        if (OperatingSystem.IsWindows()) info.Verb = "runas";
        else if (Path.GetFileNameWithoutExtension(Environment.ProcessPath) == "dotnet") info.ArgumentList.Add(typeof(Emmc).Assembly.Location);
        foreach (var a in new[] { "--read-disk", disk.Path, Path.Combine(store.Root, rel), job.Progress, disk.Size.ToString(), disk.Sector.ToString(), verify ? "1" : "0" }) info.ArgumentList.Add(a);
        Process p;
        try { p = Process.Start(info)!; }
        catch (Win32Exception) { return "Windows needs your permission to read the chip. Press Yes when it asks."; }
        _job = job;
        _ = Finish(job, p);
        return null;
    }

    public string? StartWrite(int number, long repair, string source, bool noBackup)
    {
        if (Updates.FromStore) return NotHere;
        if (_job is { Done: false }) return "The reader is already busy.";
        var disk = Disks().FirstOrDefault(d => d.Number == number);
        if (disk == null) return "That reader is no longer connected.";
        if (disk.Size > BiggestChip) return "That disk is too big to be an eMMC chip, so it will not be written to.";
        if (!Path.IsPathFullyQualified(source) || source.StartsWith(@"\\") || !File.Exists(source)) return "That image file is not on this PC.";
        var used = disk.Letters.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        foreach (var path in new[] { source, store.Root, AppContext.BaseDirectory })
            if (OperatingSystem.IsWindows() && used.Any(l => Path.GetPathRoot(Path.GetFullPath(path))!.StartsWith(l, StringComparison.OrdinalIgnoreCase))) return "That disk holds the image file or your repairs, so it will not be written to.";
        var size = new FileInfo(source).Length;
        if (size == 0 || size % disk.Sector != 0) return "That file is not a whole chip image. Its size is not a multiple of " + disk.Sector + " bytes.";
        if (size > disk.Size) return $"The image is bigger than the chip. The image is {size:N0} bytes and the chip is {disk.Size:N0}.";
        if (!noBackup && !HasBackup(repair, disk.Size)) return "Back this chip up first, with Read twice ticked, or tick the box to say you do not need a backup.";
        var job = new Job("", Path.Combine(Path.GetTempPath(), "bench-emmc-" + Guid.NewGuid().ToString("N") + ".json"), repair, "", disk) { Write = true, Source = Path.GetFileName(source) };
        var info = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = OperatingSystem.IsWindows(), WindowStyle = ProcessWindowStyle.Hidden };
        if (OperatingSystem.IsWindows()) info.Verb = "runas";
        foreach (var a in new[] { "--write-disk", disk.Path, source, job.Progress, disk.Size.ToString(), disk.Sector.ToString() }) info.ArgumentList.Add(a);
        Process p;
        try { p = Process.Start(info)!; }
        catch (Win32Exception) { return "Windows needs your permission to write to the chip. Press Yes when it asks."; }
        _job = job;
        _ = Finish(job, p);
        return null;
    }

    bool HasBackup(long repair, long size) => store.Entries(repair).OfType<JsonObject>().Any(e => (string?)e["tool"] == "emmc" && e["data"] is JsonObject d && (bool?)d["ok"] == true && d["write"] == null && (bool?)d["verified"] == true && ((long?)d["badBytes"] ?? 0) == 0 && (long?)d["done"] == size);

    async Task Finish(Job j, Process p)
    {
        try
        {
            await p.WaitForExitAsync();
            var r = File.Exists(j.Progress) ? JsonNode.Parse(ReadShared(j.Progress)) as JsonObject : null;
            if (r == null || (bool?)r["ok"] != true) { j.Error = (string?)r?["message"] ?? (j.Write ? "Writing stopped before it finished. The chip is not usable until an image is written in full." : "The backup stopped before it finished."); return; }
            if (j.Write)
            {
                r["write"] = true;
                store.AddEntry(j.Repair, null, null, "emmc", "eMMC written, " + ((long)r["length"]! / 1e9).ToString("0.0") + " GB", $"{j.Source} written to {j.Disk.Name}, read back and matched. SHA-256 {(string)r["sha256"]!}", r.DeepClone(), null);
                return;
            }
            var bad = (long?)r["badBytes"] ?? 0;
            var note = (j.Label == "" ? "eMMC" : j.Label) + " backup from " + j.Disk.Name + (bad > 0 ? $". {bad:N0} bytes could not be read and are zeros." : (bool?)r["verified"] == true ? ". Read twice and both reads match." : (bool?)r["verified"] == false ? ". A second read did NOT match." : ".");
            j.File = await store.Register(j.Repair, "dump", j.Rel, note, false, (string)r["sha256"]!);
            store.AddEntry(j.Repair, null, null, "emmc", "eMMC backup, " + (j.Disk.Size / 1e9).ToString("0.0") + " GB", note + " SHA-256 " + (string)r["sha256"]!, r.DeepClone(), (long)j.File["id"]!);
        }
        catch (Exception e) { j.Error = e.Message; }
        finally { j.Done = true; p.Dispose(); }
    }

    public void Cancel() { if (_job is { Done: false } j) File.WriteAllText(j.Progress + ".stop", ""); }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFileW(string name, uint access, uint share, nint sec, uint disp, uint flags, nint tpl);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadFile(SafeFileHandle h, byte[] buf, uint n, out uint got, nint ov);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetFilePointerEx(SafeFileHandle h, long pos, out long now, uint method);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool WriteFile(SafeFileHandle h, byte[] buf, uint n, out uint put, nint ov);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool FlushFileBuffers(SafeFileHandle h);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle h, uint code, nint inBuf, uint inLen, byte[]? outBuf, uint outLen, out uint got, nint ov);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern nint FindFirstVolumeW(System.Text.StringBuilder name, uint len);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool FindNextVolumeW(nint h, System.Text.StringBuilder name, uint len);
    [DllImport("kernel32.dll")]
    static extern bool FindVolumeClose(nint h);

    static List<SafeFileHandle> LockVolumes(int disk)
    {
        var names = new List<string>();
        var sb = new System.Text.StringBuilder(260);
        var find = FindFirstVolumeW(sb, 260);
        if (find == -1) throw new Win32Exception(Marshal.GetLastWin32Error());
        do names.Add(sb.ToString().TrimEnd('\\')); while (FindNextVolumeW(find, sb, 260));
        FindVolumeClose(find);
        var held = new List<SafeFileHandle>();
        try
        {
            foreach (var n in names)
            {
                using (var q = CreateFileW(n, 0, 3, 0, 3, 0, 0))
                {
                    var b = new byte[1024];
                    if (q.IsInvalid || !DeviceIoControl(q, 0x560000, 0, 0, b, (uint)b.Length, out _, 0)) continue;
                    var on = false;
                    for (var i = 0; i < Math.Min(BitConverter.ToInt32(b, 0), 40); i++) on |= BitConverter.ToInt32(b, 8 + i * 24) == disk;
                    if (!on) continue;
                }
                var h = CreateFileW(n, 0xC0000000, 3, 0, 3, 0, 0);
                if (h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
                held.Add(h);
                var locked = false;
                for (var i = 0; i < 20 && !locked; i++) { locked = DeviceIoControl(h, 0x90018, 0, 0, null, 0, out _, 0); if (!locked) Thread.Sleep(250); }
                if (!locked) throw new IOException("Windows is still using the chip. Close any folder or program that has it open, then try again. Nothing was written.");
                if (!DeviceIoControl(h, 0x90020, 0, 0, null, 0, out _, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            return held;
        }
        catch { held.ForEach(h => h.Dispose()); throw; }
    }

    interface IWriter : IDisposable { bool Write(long pos, byte[] buf, int n); void Flush(); }

    sealed class WinWriter : IWriter
    {
        readonly SafeFileHandle _h;
        public WinWriter(string path) { _h = CreateFileW(path, 0xC0000000, 3, 0, 3, 0x80000000, 0); if (_h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error()); }
        public bool Write(long pos, byte[] buf, int n) => SetFilePointerEx(_h, pos, out _, 0) && WriteFile(_h, buf, (uint)n, out var put, 0) && put == n;
        public void Flush() => FlushFileBuffers(_h);
        public void Dispose() => _h.Dispose();
    }

    sealed class FileWriter(string path) : IWriter
    {
        readonly FileStream _f = new(path, FileMode.Open, FileAccess.Write, FileShare.ReadWrite);
        public bool Write(long pos, byte[] buf, int n) { _f.Position = pos; _f.Write(buf, 0, n); return true; }
        public void Flush() => _f.Flush(true);
        public void Dispose() => _f.Dispose();
    }

    public static int WriteHelper(string[] a)
    {
        var (disk, input, progress) = (a[1], a[2], a[3]);
        var size = long.Parse(a[4]); var sector = int.Parse(a[5]);
        var state = new JsonObject { ["ok"] = false, ["done"] = 0L, ["pass"] = 1, ["passes"] = 2 };
        void Save() { File.WriteAllText(progress + ".tmp", state.ToJsonString()); File.Move(progress + ".tmp", progress, true); }
        var held = new List<SafeFileHandle>();
        var began = false;
        try
        {
            if (OperatingSystem.IsWindows() && (!Regex.IsMatch(disk, @"^\\\\\.\\PhysicalDrive\d{1,3}$") || !Disks().Any(d => d.Path == disk && d.Size == size && size <= BiggestChip))) throw new InvalidOperationException("That is not a removable reader.");
            using var f = new FileStream(input, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20);
            var length = f.Length;
            if (length == 0 || length > size || length % sector != 0) throw new InvalidOperationException("That image does not fit the chip.");
            state["length"] = length;
            Save();
            if (OperatingSystem.IsWindows()) held = LockVolumes(int.Parse(disk[17..]));
            var buf = new byte[1 << 20];
            var back = new byte[1 << 20];
            var last = Environment.TickCount64;
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            void Step(long pos)
            {
                state["done"] = pos;
                if (Environment.TickCount64 - last > 400) { last = Environment.TickCount64; Save(); }
                if (File.Exists(progress + ".stop")) { File.Delete(progress + ".stop"); throw new OperationCanceledException(); }
            }
            using (IWriter w = OperatingSystem.IsWindows() ? new WinWriter(disk) : new FileWriter(disk))
            {
                for (long pos = 0; pos < length;)
                {
                    var n = f.ReadAtLeast(buf, (int)Math.Min(buf.Length, length - pos));
                    hash.AppendData(buf, 0, n);
                    began = true;
                    var put = false;
                    for (var t = 0; t < 3 && !put; t++) put = w.Write(pos, buf, n);
                    if (!put) throw new IOException($"The chip refused the data at {pos:N0} bytes. Check the reader's write-protect switch and the chip's connections.");
                    pos += n;
                    Step(pos);
                }
                w.Flush();
            }
            state["pass"] = 2;
            f.Position = 0;
            using (IReader r = OperatingSystem.IsWindows() ? new WinReader(disk) : new FileReader(disk))
                for (long pos = 0; pos < length;)
                {
                    var n = f.ReadAtLeast(buf, (int)Math.Min(buf.Length, length - pos));
                    if (!r.Read(pos, back, n)) throw new IOException($"The chip could not be read back at {pos:N0} bytes.");
                    if (!buf.AsSpan(0, n).SequenceEqual(back.AsSpan(0, n))) throw new IOException($"The chip does not hold what was written, from {pos + buf.AsSpan(0, n).CommonPrefixLength(back.AsSpan(0, n)):N0} bytes. The chip may be worn out or the connection poor.");
                    pos += n;
                    Step(pos);
                }
            state["sha256"] = Convert.ToHexStringLower(hash.GetHashAndReset());
            state["verified"] = true;
            state["done"] = length;
            state["ok"] = true;
            Save();
            return 0;
        }
        catch (Exception e)
        {
            state["message"] = (e is OperationCanceledException ? "Stopped." : e.Message) + ((int)state["pass"]! == 2 ? " Do not trust this chip until a write finishes and checks out." : began ? " The chip is only part written, so write a full image before using it." : "");
            Save();
            return 1;
        }
        finally { held.ForEach(h => h.Dispose()); }
    }

    interface IReader : IDisposable { bool Read(long pos, byte[] buf, int n); }

    sealed class WinReader : IReader
    {
        readonly SafeFileHandle _h;
        public WinReader(string path) { _h = CreateFileW(path, 0x80000000, 3, 0, 3, 0, 0); if (_h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error()); }
        public bool Read(long pos, byte[] buf, int n) => SetFilePointerEx(_h, pos, out _, 0) && ReadFile(_h, buf, (uint)n, out var got, 0) && got == n;
        public void Dispose() => _h.Dispose();
    }

    sealed class FileReader(string path) : IReader
    {
        readonly FileStream _f = File.OpenRead(path);
        public bool Read(long pos, byte[] buf, int n) { _f.Position = pos; return _f.ReadAtLeast(buf.AsSpan(0, n), n, false) == n; }
        public void Dispose() => _f.Dispose();
    }

    public static int Helper(string[] a)
    {
        var (disk, output, progress) = (a[1], a[2], a[3]);
        var size = long.Parse(a[4]); var sector = int.Parse(a[5]); var verify = a[6] == "1";
        var state = new JsonObject { ["ok"] = false, ["done"] = 0L, ["pass"] = 1, ["passes"] = verify ? 2 : 1, ["badBytes"] = 0L };
        void Save() { File.WriteAllText(progress + ".tmp", state.ToJsonString()); File.Move(progress + ".tmp", progress, true); }
        try
        {
            if (OperatingSystem.IsWindows() && (!Regex.IsMatch(disk, @"^\\\\\.\\PhysicalDrive\d{1,3}$") || !Disks().Any(d => d.Path == disk && d.Size == size))) throw new InvalidOperationException("That is not a removable reader.");
            if (File.Exists(output)) throw new InvalidOperationException("The backup file already exists.");
            using IReader r = OperatingSystem.IsWindows() ? new WinReader(disk) : new FileReader(disk);
            Save();
            var first = Pass(r, output);
            state["sha256"] = first;
            if (verify)
            {
                state["pass"] = 2;
                try { state["verified"] = Pass(r, null) == first; }
                catch (OperationCanceledException) { state["verified"] = null; }
                state["done"] = size;
            }
            state["ok"] = true;
            Save();
            return 0;
        }
        catch (Exception e)
        {
            state["message"] = e is OperationCanceledException ? "Stopped. The unfinished backup was removed." : e.Message;
            Save();
            if (File.Exists(output) && (long)state["done"]! < size) File.Delete(output);
            return 1;
        }

        string Pass(IReader r, string? to)
        {
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            using var f = to == null ? null : new FileStream(to, FileMode.CreateNew, FileAccess.Write, FileShare.Read, 1 << 20);
            var buf = new byte[4 << 20];
            long bad = 0;
            var last = Environment.TickCount64;
            for (long pos = 0; pos < size;)
            {
                if (File.Exists(progress + ".stop")) { File.Delete(progress + ".stop"); throw new OperationCanceledException(); }
                var n = (int)Math.Min(buf.Length, size - pos);
                if (!r.Read(pos, buf, n))
                {
                    var one = new byte[sector];
                    for (var i = 0; i < n; i += sector)
                    {
                        var k = Math.Min(sector, n - i);
                        if (r.Read(pos + i, one, k)) Array.Copy(one, 0, buf, i, k);
                        else { Array.Clear(buf, i, k); bad += k; }
                        if (bad >= 64 << 20) throw new IOException("Too much of the chip cannot be read. Check the reader and the chip's connections.");
                    }
                }
                f?.Write(buf, 0, n);
                hash.AppendData(buf, 0, n);
                pos += n;
                state["done"] = pos;
                if (to != null) state["badBytes"] = bad;
                if (Environment.TickCount64 - last > 400) { last = Environment.TickCount64; Save(); }
            }
            return Convert.ToHexStringLower(hash.GetHashAndReset());
        }
    }
}
