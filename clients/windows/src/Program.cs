using System;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace LyraClient
{
    internal static class Program
    {
        // Updated by build.ps1 from default-server.txt so a rebuilt client points at the current tunnel.
        public const string BuiltInServer = "https://bde059385950dcff-102-210-28-1.serveousercontent.com";

        private static readonly HttpClient Http = new HttpClient();

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; }
            catch { }

            string debugPort = Environment.GetEnvironmentVariable("LYRA_DEBUG_PORT");
            if (!string.IsNullOrEmpty(debugPort))
            {
                Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                    "--remote-debugging-port=" + debugPort);
            }

            string server = null;
            bool reset = false;
            bool explicitServer = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--reset", StringComparison.OrdinalIgnoreCase)) reset = true;
                else if (string.Equals(args[i], "--server", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    server = NormalizeServer(args[++i]);
                    explicitServer = true;
                }
            }

            if (server == null && !reset) server = Config.LoadServer();
            if (server == null) server = GetDefaultServer();

            bool firstRun = (!Config.HasServer() || reset) && !explicitServer;

            if (firstRun)
            {
                using (ServerDialog dialog = new ServerDialog(server, false))
                {
                    if (dialog.ShowDialog() != DialogResult.OK) return;
                    server = dialog.ServerUrl;
                    Config.SaveServer(server);
                }
            }

            Application.Run(new MainForm(server));
        }

        public static string GetDefaultServer()
        {
            try
            {
                string file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "default-server.txt");
                if (File.Exists(file))
                {
                    string value = File.ReadAllText(file).Trim();
                    if (value.Length > 0) return NormalizeServer(value) ?? BuiltInServer;
                }
            }
            catch { }
            return BuiltInServer;
        }

        public static string NormalizeServer(string input)
        {
            if (input == null) return null;
            input = input.Trim();
            if (input.Length == 0) return null;
            if (input.IndexOf("://", StringComparison.Ordinal) < 0) input = "https://" + input;

            Uri uri;
            if (!Uri.TryCreate(input, UriKind.Absolute, out uri)) return null;
            if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return null;
            if (uri.Host.Length == 0) return null;
            return uri.GetLeftPart(UriPartial.Authority);
        }

        public static async Task<bool> CheckHealthAsync(string serverUrl)
        {
            try
            {
                Http.Timeout = TimeSpan.FromSeconds(6);
                HttpResponseMessage response = await Http.GetAsync(serverUrl + "/api/health");
                string body = await response.Content.ReadAsStringAsync();
                return response.IsSuccessStatusCode && body.IndexOf("\"ok\":true", StringComparison.Ordinal) >= 0;
            }
            catch
            {
                return false;
            }
        }
    }

    internal static class Config
    {
        private static string ConfigPath
        {
            get
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Lyra");
                Directory.CreateDirectory(dir);
                return Path.Combine(dir, "client.ini");
            }
        }

        public static bool HasServer()
        {
            try
            {
                if (!File.Exists(ConfigPath)) return false;
                foreach (string line in File.ReadAllLines(ConfigPath))
                {
                    if (line.StartsWith("server=", StringComparison.OrdinalIgnoreCase) && line.Length > 7) return true;
                }
            }
            catch { }
            return false;
        }

        public static string LoadServer()
        {
            try
            {
                if (!File.Exists(ConfigPath)) return null;
                foreach (string line in File.ReadAllLines(ConfigPath))
                {
                    if (line.StartsWith("server=", StringComparison.OrdinalIgnoreCase))
                    {
                        string value = line.Substring(7).Trim();
                        if (value.Length > 0) return Program.NormalizeServer(value);
                    }
                }
            }
            catch { }
            return null;
        }

        public static void SaveServer(string serverUrl)
        {
            try
            {
                using (StreamWriter writer = new StreamWriter(ConfigPath, false))
                {
                    writer.WriteLine("server=" + serverUrl);
                }
            }
            catch { }
        }
    }

    internal static class DarkTitleBar
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        public static void Apply(IntPtr handle)
        {
            if (handle == IntPtr.Zero) return;
            try
            {
                int enabled = 1;
                // DWMWA_USE_IMMERSIVE_DARK_MODE is 20 on Windows 11 and 19 on older Windows 10 builds.
                if (DwmSetWindowAttribute(handle, 20, ref enabled, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(handle, 19, ref enabled, sizeof(int));
                }
            }
            catch { }
        }
    }

    internal sealed class ServerDialog : Form
    {
        private readonly TextBox urlBox;
        private readonly Label statusLabel;
        private readonly Button connectButton;
        private bool forceConnect;

        public string ServerUrl { get; private set; }

        public ServerDialog(string initialUrl, bool compact)
        {
            Text = "Lyra";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            BackColor = Color.FromArgb(11, 13, 19);
            ForeColor = Color.FromArgb(235, 238, 245);
            ClientSize = new Size(560, compact ? 330 : 342);
            Font = new Font("Segoe UI", 9f);
            AutoScaleMode = AutoScaleMode.Dpi;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }
            HandleCreated += delegate { DarkTitleBar.Apply(Handle); };

            Panel accent = new Panel();
            accent.Dock = DockStyle.Top;
            accent.Height = 4;
            accent.Paint += delegate(object sender, PaintEventArgs e)
            {
                using (System.Drawing.Drawing2D.LinearGradientBrush brush = new System.Drawing.Drawing2D.LinearGradientBrush(
                    accent.ClientRectangle, Color.FromArgb(139, 108, 255), Color.FromArgb(72, 214, 255), 0f))
                {
                    e.Graphics.FillRectangle(brush, accent.ClientRectangle);
                }
            };
            Controls.Add(accent);

            Label title = new Label();
            title.Text = "Connect to Lyra";
            title.Font = new Font("Segoe UI", 19f, FontStyle.Bold);
            title.ForeColor = Color.White;
            title.AutoSize = true;
            title.Location = new Point(28, 28);
            Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "Enter the address of your Lyra server. The same server works from anywhere.";
            subtitle.Font = new Font("Segoe UI", 9.5f);
            subtitle.ForeColor = Color.FromArgb(150, 156, 175);
            subtitle.AutoSize = false;
            subtitle.Location = new Point(30, 72);
            subtitle.Size = new Size(500, 38);
            Controls.Add(subtitle);

            Label fieldLabel = new Label();
            fieldLabel.Text = "Server address";
            fieldLabel.ForeColor = Color.FromArgb(180, 186, 205);
            fieldLabel.AutoSize = true;
            fieldLabel.Location = new Point(30, 112);
            Controls.Add(fieldLabel);

            urlBox = new TextBox();
            urlBox.Text = initialUrl ?? "";
            urlBox.Font = new Font("Segoe UI", 11f);
            urlBox.BackColor = Color.FromArgb(21, 24, 36);
            urlBox.ForeColor = Color.White;
            urlBox.BorderStyle = BorderStyle.FixedSingle;
            urlBox.Location = new Point(30, 134);
            urlBox.Size = new Size(500, 30);
            urlBox.TextChanged += delegate { forceConnect = false; connectButton.Text = "Connect"; };
            Controls.Add(urlBox);

            statusLabel = new Label();
            statusLabel.Text = "";
            statusLabel.ForeColor = Color.FromArgb(150, 156, 175);
            statusLabel.AutoSize = false;
            statusLabel.Location = new Point(30, 172);
            statusLabel.Size = new Size(500, 40);
            Controls.Add(statusLabel);

            Button localButton = new Button();
            localButton.Text = "Use local server";
            localButton.FlatStyle = FlatStyle.Flat;
            localButton.FlatAppearance.BorderSize = 0;
            localButton.BackColor = Color.FromArgb(24, 27, 40);
            localButton.ForeColor = Color.FromArgb(190, 196, 215);
            localButton.Location = new Point(30, 226);
            localButton.Size = new Size(140, 38);
            localButton.Cursor = Cursors.Hand;
            localButton.Click += delegate
            {
                urlBox.Text = "http://localhost:4322";
                connectButton.PerformClick();
            };
            Controls.Add(localButton);

            connectButton = new Button();
            connectButton.Text = "Connect";
            connectButton.FlatStyle = FlatStyle.Flat;
            connectButton.FlatAppearance.BorderSize = 0;
            connectButton.BackColor = Color.FromArgb(139, 108, 255);
            connectButton.ForeColor = Color.White;
            connectButton.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            connectButton.Location = new Point(400, 226);
            connectButton.Size = new Size(130, 38);
            connectButton.Cursor = Cursors.Hand;
            connectButton.Click += ConnectClicked;
            Controls.Add(connectButton);

            Button cancelButton = new Button();
            cancelButton.Text = "Cancel";
            cancelButton.FlatStyle = FlatStyle.Flat;
            cancelButton.FlatAppearance.BorderSize = 0;
            cancelButton.BackColor = Color.FromArgb(24, 27, 40);
            cancelButton.ForeColor = Color.FromArgb(190, 196, 215);
            cancelButton.Location = new Point(310, 226);
            cancelButton.Size = new Size(80, 38);
            cancelButton.Cursor = Cursors.Hand;
            cancelButton.Click += delegate { DialogResult = DialogResult.Cancel; Close(); };
            Controls.Add(cancelButton);

            Label hint = new Label();
            hint.Text = "You can change this later with Ctrl+Shift+U, or by right-clicking inside Lyra.";
            hint.ForeColor = Color.FromArgb(110, 116, 136);
            hint.AutoSize = false;
            hint.Location = new Point(30, 282);
            hint.Size = new Size(500, 30);
            Controls.Add(hint);

            AcceptButton = connectButton;
            CancelButton = cancelButton;
            ActiveControl = urlBox;
            urlBox.SelectAll();
        }

        private async void ConnectClicked(object sender, EventArgs e)
        {
            string url = Program.NormalizeServer(urlBox.Text);
            if (url == null)
            {
                statusLabel.ForeColor = Color.FromArgb(255, 120, 140);
                statusLabel.Text = "That doesn't look like a valid http:// or https:// address.";
                return;
            }

            if (forceConnect)
            {
                ServerUrl = url;
                DialogResult = DialogResult.OK;
                Close();
                return;
            }

            connectButton.Enabled = false;
            connectButton.Text = "Connecting...";
            statusLabel.ForeColor = Color.FromArgb(150, 156, 175);
            statusLabel.Text = "Checking " + url;
            bool ok = await Program.CheckHealthAsync(url);
            if (IsDisposed) return;
            connectButton.Enabled = true;

            if (ok)
            {
                ServerUrl = url;
                DialogResult = DialogResult.OK;
                Close();
                return;
            }

            forceConnect = true;
            connectButton.Text = "Connect anyway";
            statusLabel.ForeColor = Color.FromArgb(255, 190, 120);
            statusLabel.Text = "Couldn't reach that server. Check the address and the tunnel, or press Connect anyway.";
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly WebView2 webView;
        private string serverUrl;
        private string currentUrl;
        private bool showingError;
        private bool fullscreen;
        private FormBorderStyle oldBorder;
        private FormWindowState oldState;

        public MainForm(string server)
        {
            serverUrl = server;
            currentUrl = server;
            Text = "Lyra";
            BackColor = Color.FromArgb(11, 13, 19);
            ForeColor = Color.White;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1280, 840);
            MinimumSize = new Size(860, 580);
            Font = new Font("Segoe UI", 9f);
            AutoScaleMode = AutoScaleMode.Dpi;
            KeyPreview = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }
            HandleCreated += delegate { DarkTitleBar.Apply(Handle); };

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = Color.FromArgb(11, 13, 19);
            webView.NavigationCompleted += WebViewNavigationCompleted;
            Controls.Add(webView);

            Shown += async delegate { await InitializeAsync(); };
            KeyDown += MainFormKeyDown;
            FormClosing += delegate { Config.SaveServer(serverUrl); };
        }

        private async Task InitializeAsync()
        {
            Exception failure = null;
            try
            {
                string dataFolder = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Lyra", "WebView2");
                Directory.CreateDirectory(dataFolder);

                string debugPort = Environment.GetEnvironmentVariable("LYRA_DEBUG_PORT");
                if (!string.IsNullOrEmpty(debugPort))
                {
                    Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                        "--remote-debugging-port=" + debugPort);
                }

                CoreWebView2Environment environment;
                if (!string.IsNullOrEmpty(debugPort))
                {
                    CoreWebView2EnvironmentOptions options =
                        new CoreWebView2EnvironmentOptions("--remote-debugging-port=" + debugPort);
                    environment = await CoreWebView2Environment.CreateAsync(null, dataFolder, options);
                }
                else
                {
                    environment = await CoreWebView2Environment.CreateAsync(null, dataFolder, null);
                }
                await webView.EnsureCoreWebView2Async(environment);

                CoreWebView2 core = webView.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = !string.IsNullOrEmpty(debugPort);
                core.Settings.IsSwipeNavigationEnabled = false;
                core.Settings.IsZoomControlEnabled = true;
                core.Settings.AreDefaultScriptDialogsEnabled = true;
                core.Settings.IsWebMessageEnabled = true;

                core.PermissionRequested += CorePermissionRequested;
                core.NewWindowRequested += CoreNewWindowRequested;
                core.ContextMenuRequested += CoreContextMenuRequested;
                core.WebMessageReceived += CoreWebMessageReceived;
                core.ProcessFailed += CoreProcessFailed;

                core.Navigate(currentUrl);
            }
            catch (Exception ex)
            {
                failure = ex;
            }

            if (failure != null)
            {
                DialogResult result = MessageBox.Show(this,
                    "Lyra couldn't start its browser engine.\n\n" + failure.Message +
                    "\n\nInstall the Microsoft Edge WebView2 Runtime and try again.",
                    "Lyra", MessageBoxButtons.RetryCancel, MessageBoxIcon.Error);
                if (result == DialogResult.Retry) await InitializeAsync();
                else Close();
            }
        }

        private void CorePermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            // Voice, video, notifications, and clipboard are part of the Lyra experience.
            if (e.PermissionKind == CoreWebView2PermissionKind.Camera ||
                e.PermissionKind == CoreWebView2PermissionKind.Microphone ||
                e.PermissionKind == CoreWebView2PermissionKind.Notifications ||
                e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead)
            {
                e.State = CoreWebView2PermissionState.Allow;
            }
        }

        private void CoreNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            try { System.Diagnostics.Process.Start(e.Uri); }
            catch { }
        }

        private void CoreContextMenuRequested(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
        {
            try
            {
                CoreWebView2ContextMenuItem item = webView.CoreWebView2.Environment.CreateContextMenuItem(
                    "Change Lyra server...", null, CoreWebView2ContextMenuItemKind.Command);
                item.CustomItemSelected += delegate { BeginInvoke(new Action(ChangeServer)); };
                e.MenuItems.Add(item);
            }
            catch { }
        }

        private void CoreWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string message;
            try { message = e.TryGetWebMessageAsString(); }
            catch { return; }

            if (message == "retry")
            {
                showingError = false;
                webView.CoreWebView2.Navigate(currentUrl);
            }
            else if (message == "change")
            {
                ChangeServer();
            }
        }

        private void CoreProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                DialogResult result = MessageBox.Show(this,
                    "The Lyra renderer stopped unexpectedly. Reload it?", "Lyra",
                    MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (result == DialogResult.Yes) webView.CoreWebView2.Reload();
                else Close();
            }
        }

        private void WebViewNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (e.IsSuccess)
            {
                showingError = false;
                Text = "Lyra";
                return;
            }
            if (showingError) return;
            showingError = true;
            Text = "Lyra - offline";
            webView.NavigateToString(BuildErrorPage(currentUrl, e.WebErrorStatus.ToString()));
        }

        private static string BuildErrorPage(string url, string detail)
        {
            string safeUrl = (url ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
            string safeDetail = (detail ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
            return "<!doctype html><html><head><meta charset=\"utf-8\"><style>" +
                "html,body{height:100%;margin:0;background:#0b0d13;color:#e8ebf5;font-family:'Segoe UI',system-ui,sans-serif;}" +
                "body{display:flex;align-items:center;justify-content:center;}" +
                ".card{width:520px;max-width:calc(100% - 48px);padding:36px 38px;border:1px solid #232737;border-radius:18px;background:#12141f;box-shadow:0 24px 80px rgba(0,0,0,.45);}" +
                ".mark{width:46px;height:46px;border-radius:13px;background:linear-gradient(135deg,#8b6cff,#48d6ff);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:24px;color:#fff;margin-bottom:20px;}" +
                "h1{font-size:24px;margin:0 0 10px;}p{color:#9aa1b8;line-height:1.6;margin:0 0 10px;font-size:14px;}" +
                "b{color:#dfe3f0;font-weight:600;word-break:break-all;}.detail{color:#697089;font-size:12px;}" +
                ".row{display:flex;gap:10px;margin-top:22px;}button{border:0;border-radius:9px;padding:11px 18px;font-size:13px;font-weight:600;cursor:pointer;background:#8b6cff;color:#fff;}" +
                ".ghost{background:#1b1e2c;color:#c9cee0;}.hint{margin-top:20px;font-size:12px;color:#697089;}" +
                "</style></head><body><div class=\"card\"><div class=\"mark\">L</div><h1>Can't reach Lyra</h1>" +
                "<p>The app couldn't load <b>" + safeUrl + "</b>.</p><p class=\"detail\">" + safeDetail + "</p>" +
                "<div class=\"row\"><button onclick=\"chrome.webview.postMessage('retry')\">Try again</button>" +
                "<button class=\"ghost\" onclick=\"chrome.webview.postMessage('change')\">Change server</button></div>" +
                "<p class=\"hint\">Make sure the Lyra server and its public tunnel are running, then try again.</p>" +
                "</div></body></html>";
        }

        private void ChangeServer()
        {
            using (ServerDialog dialog = new ServerDialog(currentUrl, true))
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                serverUrl = dialog.ServerUrl;
                currentUrl = serverUrl;
                Config.SaveServer(serverUrl);
                showingError = false;
                Text = "Lyra";
                webView.CoreWebView2.Navigate(currentUrl);
            }
        }

        private void MainFormKeyDown(object sender, KeyEventArgs e)
        {
            if (e.Control && e.Shift && e.KeyCode == Keys.U)
            {
                e.Handled = true;
                ChangeServer();
                return;
            }
            if (e.KeyCode == Keys.F5)
            {
                e.Handled = true;
                showingError = false;
                webView.CoreWebView2.Reload();
                return;
            }
            if (e.KeyCode == Keys.F11)
            {
                e.Handled = true;
                ToggleFullscreen();
                return;
            }
            if (e.KeyCode == Keys.Escape && fullscreen)
            {
                e.Handled = true;
                ToggleFullscreen();
                return;
            }
            if (e.Control && e.KeyCode == Keys.D0)
            {
                e.Handled = true;
                webView.ZoomFactor = 1.0;
                return;
            }
            if (e.Control && (e.KeyCode == Keys.Oemplus || e.KeyCode == Keys.Add))
            {
                e.Handled = true;
                webView.ZoomFactor = Math.Min(2.0, webView.ZoomFactor + 0.1);
                return;
            }
            if (e.Control && (e.KeyCode == Keys.OemMinus || e.KeyCode == Keys.Subtract))
            {
                e.Handled = true;
                webView.ZoomFactor = Math.Max(0.5, webView.ZoomFactor - 0.1);
            }
        }

        private void ToggleFullscreen()
        {
            if (!fullscreen)
            {
                oldBorder = FormBorderStyle;
                oldState = WindowState;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
                fullscreen = true;
            }
            else
            {
                FormBorderStyle = oldBorder;
                WindowState = oldState;
                fullscreen = false;
            }
        }
    }
}
