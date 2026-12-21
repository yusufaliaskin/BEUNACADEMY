using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace BeunAcademy.Desktop;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        bool smokeCheck = args.Any(a => string.Equals(a, "--smoke-check", StringComparison.OrdinalIgnoreCase));

        ApplicationConfiguration.Initialize();

        using var form = new MainForm(smokeCheck);
        Application.Run(form);
        return form.ExitCode;
    }
}
