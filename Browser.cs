using System.Diagnostics;
using System.Runtime.Versioning;
using Microsoft.Win32;

namespace RepairBench;

public static class Browser
{
    static string? _path;

    public static string? Find()
    {
        if (_path != null) return _path;
        var list = new List<string>();
        if (OperatingSystem.IsWindows())
        {
            if (Default() is string mine) list.Add(mine);
            foreach (var exe in new[] { "chrome.exe", "msedge.exe" })
                foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
                    if (hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe)?.GetValue(null) is string p) list.Add(p.Trim('"'));
            foreach (var root in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData })
                list.Add(Path.Combine(Environment.GetFolderPath(root), @"Google\Chrome\Application\chrome.exe"));
            foreach (var root in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData })
                list.Add(Path.Combine(Environment.GetFolderPath(root), @"Microsoft\Edge\Application\msedge.exe"));
        }
        else list.AddRange(["/usr/bin/google-chrome", "/usr/bin/microsoft-edge", "/usr/bin/chromium"]);
        return _path = list.FirstOrDefault(File.Exists);
    }

    [SupportedOSPlatform("windows")]
    static string? Default()
    {
        const string key = @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\";
        foreach (var name in new[] { @"UserChoiceLatest\ProgId", "UserChoiceLatest", "UserChoice" })
        {
            using var choice = Registry.CurrentUser.OpenSubKey(key + name);
            if (choice?.GetValue("ProgId") is not string id || id == "") continue;
            using var open = Registry.ClassesRoot.OpenSubKey(id + @"\shell\open\command");
            var command = (open?.GetValue(null) as string)?.Trim() ?? "";
            var end = command.StartsWith('"') ? command.IndexOf('"', 1) : command.IndexOf(".exe", StringComparison.OrdinalIgnoreCase) + 4;
            if (end < 5) continue;
            var path = command[..end].Trim('"');
            return Path.GetFileName(path).ToLowerInvariant() is "chrome.exe" or "msedge.exe" or "brave.exe" or "vivaldi.exe" && File.Exists(path) ? path : null;
        }
        return null;
    }

    public static void Show(string url)
    {
        if (Environment.GetEnvironmentVariable("BENCH_NO_BROWSER") == "1") return;
        var exe = Find();
        if (exe != null) Process.Start(new ProcessStartInfo(exe) { ArgumentList = { "--app=" + url } });
        else Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    public static async Task Pdf(string url, string output)
    {
        var exe = Find() ?? throw new InvalidOperationException("Making a PDF needs Microsoft Edge or Google Chrome on this PC.");
        var profile = Path.Combine(Path.GetTempPath(), "repair-bench-" + Guid.NewGuid().ToString("N"));
        try
        {
            var info = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
            foreach (var a in new[] { "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--user-data-dir=" + profile, "--virtual-time-budget=8000", "--no-pdf-header-footer", "--print-to-pdf=" + output, url }) info.ArgumentList.Add(a);
            if (!OperatingSystem.IsWindows()) info.ArgumentList.Insert(0, "--no-sandbox");
            using var p = Process.Start(info)!;
            var err = p.StandardError.ReadToEndAsync();
            _ = p.StandardOutput.ReadToEndAsync();
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            try { await p.WaitForExitAsync(cts.Token); }
            catch (OperationCanceledException) { p.Kill(true); throw new InvalidOperationException("Making the PDF took too long. Try again."); }
            if (!File.Exists(output) || new FileInfo(output).Length < 500) throw new InvalidOperationException("The PDF could not be made. " + Store.Cut(await err, 200));
        }
        finally { try { Directory.Delete(profile, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    }
}
