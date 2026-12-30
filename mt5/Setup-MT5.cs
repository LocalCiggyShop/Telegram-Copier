using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class SetupMt5
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var window = new Form {
            Text = "Telegram Copier MT5 Setup",
            ClientSize = new Size(610, 300),
            MinimumSize = new Size(625, 340),
            StartPosition = FormStartPosition.CenterScreen
        };
        var instructions = new Label {
            Text = "In MT5, open File > Open Data Folder. Select or paste that folder below.",
            Location = new Point(16, 16), AutoSize = true
        };
        var folder = new TextBox {
            AccessibleName = "MT5 data folder",
            Location = new Point(16, 44), Width = 478,
            Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right
        };
        var browse = new Button {
            Text = "Browse", Location = new Point(502, 42), Width = 92,
            Anchor = AnchorStyles.Top | AnchorStyles.Right
        };
        var output = new TextBox {
            AccessibleName = "Setup result", Location = new Point(16, 83),
            Size = new Size(578, 165), Multiline = true, ReadOnly = true,
            ScrollBars = ScrollBars.Vertical,
            Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right
        };
        var install = new Button {
            Text = "Set up MT5", Location = new Point(484, 262), Width = 110,
            Anchor = AnchorStyles.Bottom | AnchorStyles.Right
        };
        window.Controls.AddRange(new Control[] {instructions, folder, browse, output, install});
        window.AcceptButton = install;

        browse.Click += delegate {
            using (var picker = new FolderBrowserDialog()) {
                picker.Description = "Select the folder opened by MT5.";
                picker.ShowNewFolderButton = false;
                if (Directory.Exists(folder.Text)) picker.SelectedPath = folder.Text;
                if (picker.ShowDialog(window) == DialogResult.OK) folder.Text = picker.SelectedPath;
            }
        };

        install.Click += async delegate {
            var selected = folder.Text.Trim().Trim('"');
            if (!Directory.Exists(selected)) {
                output.Text = "Select the directory MT5 opens from File > Open Data Folder.";
                return;
            }

            install.Enabled = browse.Enabled = folder.Enabled = false;
            output.Text = "Connecting the MT5 folder...";
            try {
                var fullPath = Path.GetFullPath(selected);
                output.Text = await Task.Run(() => RunSetup(fullPath));
            } catch (Exception error) {
                output.Text = error.Message;
            } finally {
                install.Enabled = browse.Enabled = folder.Enabled = true;
            }
        };

        Application.Run(window);
    }

    private static string QuotePath(string path)
    {
        int trailing = path.Length - path.TrimEnd('\\').Length;
        return "\"" + path + new string('\\', trailing) + "\"";
    }

    private static string RunSetup(string folder)
    {
        var script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "mt5", "Setup-MT5-Folder.ps1");
        if (!File.Exists(script))
            throw new FileNotFoundException("Extract the complete Telegram Copier ZIP before running setup.");

        var powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
        var start = new ProcessStartInfo {
            FileName = powershell,
            Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File " +
                        QuotePath(script) + " -DataFolder " + QuotePath(folder),
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        using (var process = Process.Start(start)) {
            var output = process.StandardOutput.ReadToEndAsync();
            var errors = process.StandardError.ReadToEndAsync();
            process.WaitForExit();
            Task.WaitAll(output, errors);
            if (process.ExitCode != 0)
                throw new InvalidOperationException(errors.Result.Trim().Length > 0
                    ? errors.Result.Trim() : "MT5 setup could not complete.");
            return output.Result.Trim();
        }
    }
}
