using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length != 1 || !Uri.TryCreate(args[0], UriKind.Absolute, out var uri)
            || uri.Scheme != "http" || uri.Host != "127.0.0.1" || uri.AbsolutePath != "/floating.html"
            || !Guid.TryParse(uri.Fragment.TrimStart('#'), out _)) return;

        ApplicationConfiguration.Initialize();
        Application.Run(new FloatingDevice(uri));
    }
}

internal sealed class FloatingDevice : Form
{
    private readonly WebView2 view = new()
    {
        Dock = DockStyle.Fill,
        DefaultBackgroundColor = Color.FromArgb(32, 34, 36),
        AllowExternalDrop = false,
    };
    private readonly Uri address;
    private bool placed;
    private (int Width, int BodyHeight) layout;

    public FloatingDevice(Uri address)
    {
        this.address = address;
        Text = "Cadovell";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        Opacity = 0;
        BackColor = Color.FromArgb(32, 34, 36);
        Controls.Add(view);
        Shown += LoadDevice;
        DpiChanged += (_, _) => { if (placed) ResizeDevice(layout.Width, layout.BodyHeight); };
    }

    private async void LoadDevice(object? sender, EventArgs e)
    {
        try
        {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Cadovell", "FloatingWebView");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: data);
            await view.EnsureCoreWebView2Async(environment);
            var browser = view.CoreWebView2;
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.Settings.AreDevToolsEnabled = false;
            browser.NewWindowRequested += (_, request) => request.Handled = true;
            browser.NavigationStarting += (_, move) => move.Cancel = !SamePage(move.Uri);
            browser.WebMessageReceived += HandleMessage;
            browser.Navigate(address.AbsoluteUri);
            var startup = new System.Windows.Forms.Timer { Interval = 15000 };
            startup.Tick += (_, _) => { startup.Dispose(); if (!placed) Close(); };
            startup.Start();
        }
        catch { Close(); }
    }

    private bool SamePage(string value) => Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && uri.GetLeftPart(UriPartial.Path) == address.GetLeftPart(UriPartial.Path);

    private void HandleMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!SamePage(e.Source)) return;
        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            var data = message.RootElement;
            switch (data.GetProperty("type").GetString())
            {
                case "layout":
                    ResizeDevice(data.GetProperty("width").GetInt32(), data.GetProperty("bodyHeight").GetInt32());
                    break;
                case "drag" when MouseButtons == MouseButtons.Left:
                    var pointer = Cursor.Position;
                    var point = (pointer.X & 0xffff) | ((pointer.Y & 0xffff) << 16);
                    ReleaseCapture();
                    SendMessage(Handle, 0x00A1, (nint)2, point);
                    break;
                case "close":
                    Close();
                    break;
            }
        }
        catch (JsonException) { }
        catch (InvalidOperationException) { }
        catch (KeyNotFoundException) { }
    }

    private void ResizeDevice(int width, int bodyHeight)
    {
        if (width is < 130 or > 480 || bodyHeight is < 130 or > 480) return;
        layout = (width, bodyHeight);
        int Pixels(int value) => (int)Math.Round(value * DeviceDpi / 96.0);
        ClientSize = new Size(Pixels(width), Pixels(bodyHeight));

        using var outline = new GraphicsPath(FillMode.Winding);
        AddRoundedRectangle(outline, ClientRectangle, Pixels(2));
        var oldRegion = Region;
        Region = new Region(outline);
        oldRegion?.Dispose();

        var work = (placed ? Screen.FromControl(this) : Screen.FromPoint(Cursor.Position)).WorkingArea;
        var desired = placed ? Location : new Point(work.Right - Width - 20, work.Bottom - Height - 20);
        Location = new Point(
            Math.Clamp(desired.X, work.Left, Math.Max(work.Left, work.Right - Width)),
            Math.Clamp(desired.Y, work.Top, Math.Max(work.Top, work.Bottom - Height)));
        placed = true;
        Opacity = 1;
    }

    private static void AddRoundedRectangle(GraphicsPath path, Rectangle rect, int radius)
    {
        var d = radius * 2;
        path.StartFigure();
        path.AddArc(rect.Left, rect.Top, d, d, 180, 90);
        path.AddArc(rect.Right - d, rect.Top, d, d, 270, 90);
        path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
        path.AddArc(rect.Left, rect.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
    }

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern nint SendMessage(nint hwnd, uint msg, nint wParam, nint lParam);
}
