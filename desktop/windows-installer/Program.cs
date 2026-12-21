using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

namespace BeunAcademy.Installer;

internal static class Program
{
    private const string AppName = "BEÜN Academy";
    private const string AppVersion = "0.1.3";
    private const string Publisher = "Zonguldak Bülent Ecevit Üniversitesi";
    private const string UninstallKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\BEUNAcademy";

    [STAThread]
    private static int Main(string[] args)
    {
        bool silent = Array.Exists(args, a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase) || string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase));
        bool uninstall = Array.Exists(args, a => string.Equals(a, "--uninstall", StringComparison.OrdinalIgnoreCase));
        bool check = Array.Exists(args, a => string.Equals(a, "--check", StringComparison.OrdinalIgnoreCase));

        if (check)
        {
            return RunPayloadCheck();
        }

        string installDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs",
            "BEUN Academy");
        string exePath = Path.Combine(installDir, "BEUN-Academy.exe");

        try
        {
            if (uninstall)
            {
                RunUninstall(installDir);
                if (!silent)
                {
                    MessageBox.Show("BEÜN Academy kaldırıldı.", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                return 0;
            }

            if (!silent)
            {
                var confirm = MessageBox.Show(
                    $"BEÜN Academy v{AppVersion} uygulamasını aşağıdaki konuma kurmak istiyor musunuz?\n\n{installDir}\n\n(Yönetici izni gerekmez.)",
                    $"{AppName} Kurulum",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                if (confirm != DialogResult.Yes) return 0;
            }

            Directory.CreateDirectory(installDir);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("BeunAcademy.Installer.payload.exe")
                ?? throw new InvalidOperationException("Kurulum paketi bulunamadı."))
            using (var output = File.Create(exePath))
            {
                stream.CopyTo(output);
            }

            string selfDest = Path.Combine(installDir, "BEUN-Academy-Uninstall.exe");
            string currentExe = Environment.ProcessPath ?? Application.ExecutablePath;
            if (!string.Equals(Path.GetFullPath(currentExe), Path.GetFullPath(selfDest), StringComparison.OrdinalIgnoreCase))
            {
                File.Copy(currentExe, selfDest, overwrite: true);
            }

            CreateShortcut(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "BEÜN Academy.lnk"),
                exePath,
                installDir);
            CreateShortcut(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "BEÜN Academy.lnk"),
                exePath,
                installDir);

            using (var key = Registry.CurrentUser.CreateSubKey(UninstallKeyPath))
            {
                key.SetValue("DisplayName", AppName);
                key.SetValue("DisplayVersion", AppVersion);
                key.SetValue("Publisher", Publisher);
                key.SetValue("InstallLocation", installDir);
                key.SetValue("DisplayIcon", exePath);
                key.SetValue("UninstallString", $"\"{selfDest}\" --uninstall");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }

            if (!silent)
            {
                var launch = MessageBox.Show(
                    "BEÜN Academy başarıyla kuruldu.\n\nUygulamayı şimdi başlatmak ister misiniz?",
                    $"{AppName} Kurulum",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Information);
                if (launch == DialogResult.Yes)
                {
                    Process.Start(new ProcessStartInfo(exePath) { UseShellExecute = true });
                }
            }

            return 0;
        }
        catch (Exception ex)
        {
            if (!silent)
            {
                MessageBox.Show($"Kurulum hatası: {ex.Message}", $"{AppName} Kurulum", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            return 1;
        }
    }

    private static int RunPayloadCheck()
    {
        try
        {
            using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("BeunAcademy.Installer.payload.exe");
            if (stream == null)
            {
                Console.Out.WriteLine("{\"ok\":false,\"error\":\"payload_missing\"}");
                return 1;
            }
            byte[] header = new byte[2];
            int read = stream.Read(header, 0, 2);
            bool hasMz = read == 2 && header[0] == (byte)'M' && header[1] == (byte)'Z';
            long size = stream.Length;
            bool ok = hasMz && size > 0;
            Console.Out.WriteLine($"{{\"ok\":{ok.ToString().ToLowerInvariant()},\"payloadBytes\":{size},\"peHeaderMz\":{hasMz.ToString().ToLowerInvariant()},\"version\":\"{AppVersion}\"}}");
            return ok ? 0 : 1;
        }
        catch (Exception ex)
        {
            string escaped = ex.Message.Replace("\\", "\\\\").Replace("\"", "\\\"");
            Console.Out.WriteLine($"{{\"ok\":false,\"error\":\"{escaped}\"}}");
            return 1;
        }
    }

    private static void RunUninstall(string installDir)
    {
        TryDelete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "BEÜN Academy.lnk"));
        TryDelete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "BEÜN Academy.lnk"));
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKeyPath, throwOnMissingSubKey: false);

        string exePath = Path.Combine(installDir, "BEUN-Academy.exe");
        TryDelete(exePath);
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
            // Ignore locked files on uninstall.
        }
    }

    private static void CreateShortcut(string linkPath, string targetPath, string workingDir)
    {
        Type? shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return;
        dynamic shell = Activator.CreateInstance(shellType)!;
        dynamic shortcut = shell.CreateShortcut(linkPath);
        shortcut.TargetPath = targetPath;
        shortcut.WorkingDirectory = workingDir;
        shortcut.Description = "BEÜN Academy";
        shortcut.IconLocation = targetPath;
        shortcut.Save();
    }
}
