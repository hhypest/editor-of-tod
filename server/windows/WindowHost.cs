using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Threading;
using System.Text;
using System.Windows.Forms;

internal static class WindowHost
{
    private const string Title = "Редактор схем ОДД";
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    private delegate bool WindowVisitor(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowVisitor visitor, IntPtr state);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder title, int size);

    // One profile may also own a separate PDF viewer. Track the editor page from index.html.
    private static IntPtr EditorWindow(int browserId)
    {
        IntPtr editor = IntPtr.Zero;
        EnumWindows(delegate(IntPtr window, IntPtr state) {
            int owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner != browserId) return true;
            var caption = new StringBuilder(128);
            GetWindowText(window, caption, caption.Capacity);
            if (caption.ToString() != "Редактор СОДД") return true;
            editor = window;
            return false;
        }, IntPtr.Zero);
        return editor;
    }

    private static void ShowError(string message)
    {
        MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    private static string Env(string key) { return Environment.GetEnvironmentVariable(key); }

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            if (args[0] == "error") { ShowError(Env("TOD_WINDOW_MESSAGE")); return 0; }
            string name = @"Local\editor-of-tod-window-" + args[1];
            if (args[0] == "open")
            {
                // The server can already answer while the first launcher is preparing its tray.
                for (int attempt = 0; attempt < 30; attempt++)
                {
                    EventWaitHandle existing;
                    if (EventWaitHandle.TryOpenExisting(name, out existing))
                    {
                        using (existing) existing.Set();
                        return 0;
                    }
                    Thread.Sleep(100);
                }
                ShowError("Эта база уже открыта в редакторе без значка в области уведомлений. Вернитесь в работающее окно.");
                return 1;
            }
            Application.EnableVisualStyles();
            using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, name))
            using (var parent = Process.GetProcessById(int.Parse(args[2])))
            {
                return Run(signal, parent);
            }
        }
        catch (Exception error) { ShowError("Не удалось открыть окно редактора.\n" + error.Message); return 1; }
    }

    private static string FindBrowser()
    {
        foreach (string app in new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" })
            foreach (var root in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData })
            {
                string path = Path.Combine(Environment.GetFolderPath(root), app);
                if (File.Exists(path)) return path;
            }
        throw new FileNotFoundException("Установите Microsoft Edge или Google Chrome и повторите запуск.");
    }

    // Chromium can hand an app launch to another browser process in the same profile.
    private static IntPtr FindProfileWindow(string browserName, string profile)
    {
        string query = "SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = '" + browserName + "'";
        using (var search = new ManagementObjectSearcher(query))
        using (var rows = search.Get())
        {
            foreach (ManagementObject row in rows)
            using (row)
            {
                string command = row["CommandLine"] as string;
                if (command == null || command.IndexOf("--type=", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    command.IndexOf(profile, StringComparison.OrdinalIgnoreCase) < 0) continue;
                IntPtr window = EditorWindow(Convert.ToInt32(row["ProcessId"]));
                if (window != IntPtr.Zero) return window;
            }
        }
        return IntPtr.Zero;
    }

    private static int Run(EventWaitHandle signal, Process parent)
    {
        string profile = Env("TOD_WINDOW_PROFILE");
        string url = Env("TOD_WINDOW_URL");
        string arguments = "--no-first-run --no-default-browser-check --disable-sync --disable-background-mode --disable-features=msEdgeStartupBoost --user-data-dir=\"" + profile + "\" --app=\"" + url + "\"";
        string browserPath = FindBrowser();
        if (!String.IsNullOrEmpty(Env("TOD_WINDOW_MESSAGE")))
            MessageBox.Show(Env("TOD_WINDOW_MESSAGE"), Title);
        using (var browser = Process.Start(new ProcessStartInfo(browserPath, arguments) { UseShellExecute = false }))
        using (var menu = new ContextMenuStrip())
        using (var icon = new NotifyIcon())
        using (var timer = new System.Windows.Forms.Timer())
        {
            IntPtr window = IntPtr.Zero;
            var startup = Stopwatch.StartNew();
            Action open = delegate {
                if (window == IntPtr.Zero) return;
                if (IsIconic(window)) ShowWindowAsync(window, 9);
                SetForegroundWindow(window);
            };
            menu.Items.Add("Открыть", null, delegate { open(); });
            menu.Items.Add("Папка данных", null, delegate {
                Process.Start(new ProcessStartInfo(Env("TOD_WINDOW_DATA")) { UseShellExecute = true });
            });
            menu.Items.Add("Выход", null, delegate {
                // A normal close lets the editor handle outstanding user input.
                if (window != IntPtr.Zero) PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
            });
            icon.Icon = SystemIcons.Application;
            icon.Text = Title;
            icon.ContextMenuStrip = menu;
            icon.DoubleClick += delegate { open(); };
            icon.Visible = true;
            bool failed = false;
            long nextProfileCheck = 2000;
            timer.Interval = 250;
            timer.Tick += delegate {
                browser.Refresh();
                if (parent.HasExited || (window != IntPtr.Zero && !IsWindow(window)))
                {
                    if (parent.HasExited && window != IntPtr.Zero) PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
                    Application.ExitThread();
                    return;
                }
                if (window == IntPtr.Zero)
                {
                    if (!browser.HasExited) window = EditorWindow(browser.Id);
                    if (window == IntPtr.Zero && startup.ElapsedMilliseconds >= nextProfileCheck)
                    {
                        nextProfileCheck = startup.ElapsedMilliseconds + 1000;
                        window = FindProfileWindow(Path.GetFileName(browserPath), profile);
                    }
                    if (window == IntPtr.Zero && startup.Elapsed.TotalSeconds > 60)
                    {
                        failed = true;
                        if (!browser.HasExited) browser.CloseMainWindow();
                        Application.ExitThread();
                        return;
                    }
                }
                if (signal.WaitOne(0)) open();
            };
            timer.Start();
            Application.Run();
            icon.Visible = false;
            if (failed) throw new InvalidOperationException("Браузер завершил запуск без окна. Проверьте доступность Edge или Chrome.");
        }
        return 0;
    }
}
