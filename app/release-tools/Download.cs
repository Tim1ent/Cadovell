using System;
using System.IO;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Drawing;
using System.Windows.Forms;

class Download : Form {
    readonly Label status = new Label {Left=25,Top=69,Width=435,Height=36};
    readonly ProgressBar bar = new ProgressBar {Left=25,Top=115,Width=428,Height=9,Maximum=1000};
    readonly Button action = new Button {Text="重试",Left=330,Top=151,Width=120,Height=34,Enabled=false};
    readonly string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Cadovell","Downloads",Info.Version);
    string target;
    long done;
    volatile string phase;
    volatile Uri mirror;
    readonly Stopwatch elapsed=new Stopwatch();
    long initial;
    static string Hash(Stream stream){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static bool Valid(string path){
        if(!File.Exists(path)||new FileInfo(path).Length!=Info.Size)return false;
        using(var src=File.OpenRead(path))return Hash(src)==Info.Hash;
    }
    public Download(){
        Font=new Font("Microsoft YaHei UI",10);
        ClientSize=new Size(478,208);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;Text="Cadovell · Windows x64";BackColor=Color.White;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var title=new Label {Text="Cadovell",Font=new Font("Segoe UI",20,FontStyle.Bold),Left=22,Top=15,Width=400,Height=45};
        var direct=new LinkLabel {Text="浏览器直接下载",Left=25,Top=158,AutoSize=true};
        direct.LinkClicked+=(s,e)=>Process.Start(Info.Url);
        Controls.AddRange(new Control[]{title,status,bar,action,direct});
        target=Path.Combine(folder,"Cadovell-Full-x64.exe");
        var timer=new System.Windows.Forms.Timer{Interval=300};
        timer.Tick+=(s,e)=>{
            long n=Interlocked.Read(ref done);
            bar.Value=(int)Math.Min(1000,n*1000/Info.Size);
            status.Text=phase??String.Format("下载中   {0:P1}    ·    {1:F2} MB/s    ·    关闭后可续传",n/(double)Info.Size,Math.Max(0,n-initial)/1e6/Math.Max(1,elapsed.Elapsed.TotalSeconds));
        };
        timer.Start();
        Shown+=(s,e)=>Begin();
        action.Click+=(s,e)=>{
            if(action.Text=="开始安装"){
                try{if(!Valid(target))throw new IOException();Process.Start(target);Close();}
                catch{phase="安装包未能打开，请重试";action.Text="重试";}
            } else Begin();
        };
    }
    async void Begin(){
        action.Enabled=false;action.Text="请稍候";phase="检查上次下载的进度…";
        try{
            await Task.Run((Action)Run);
            phase="完整安装包已通过 SHA-256 校验";action.Text="开始安装";
        } catch(Exception e){
            phase=e.GetBaseException() is IOException?"读写失败，请检查磁盘空间后重试":"连接中断，已保留下载进度，请重试";
            action.Text="重试";
        }
        action.Enabled=true;
    }
    void Run(){
        Directory.CreateDirectory(folder);
        if(Valid(target)){done=Info.Size;return;}
        string temp=target+".part";
        bool[] have=new bool[Info.Parts.Length];
        done=0;
        using(var f=new FileStream(temp,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
            long old=f.Length;
            f.SetLength(Info.Size);
            byte[] data=new byte[Info.Block];
            for(int i=0;i<have.Length;i++){
                int n=Math.Min(Info.Block,Info.Size-i*Info.Block);
                if(old<i*Info.Block+n)break;
                if(f.Read(data,0,n)!=n)throw new IOException();
                if(Hash(new MemoryStream(data,0,n))==Info.Parts[i]){have[i]=true;done+=n;}
            }
            initial=done;elapsed.Restart();phase=null;
            Parallel.For(0,have.Length,new ParallelOptions{MaxDegreeOfParallelism=4},i=>{
                if(have[i])return;
                for(int attempt=0;;attempt++){
                    try{
                        var piece=Fetch(i);
                        lock(f){f.Position=i*Info.Block;f.Write(piece,0,piece.Length);}
                        break;
                    }catch(WebException ex){
                        if(ex.Response!=null)ex.Response.Close();
                        mirror=null;
                        if(attempt>=4)throw;
                        Thread.Sleep(600<<attempt);
                    }
                }
            });
            f.Flush(true);
        }
        phase="正在校验完整安装包…";
        if(!Valid(temp))throw new InvalidDataException();
        if(File.Exists(target))File.Replace(temp,target,null);else File.Move(temp,target);
    }
    byte[] Fetch(int i){
        int start=i*Info.Block,length=Math.Min(Info.Block,Info.Size-start),n=0;
        var req=(HttpWebRequest)WebRequest.Create(mirror??new Uri(Info.Url));
        req.UserAgent="Cadovell-Download";req.Timeout=22000;req.ReadWriteTimeout=20000;
        req.AddRange(start,start+length-1);
        byte[] data=new byte[length];
        try{
            using(var r=(HttpWebResponse)req.GetResponse()){
                if(r.ResponseUri.Scheme!="https"||r.StatusCode!=HttpStatusCode.PartialContent||
                   r.Headers["Content-Range"]!="bytes "+start+"-"+(start+length-1)+"/"+Info.Size)throw new WebException();
                mirror=r.ResponseUri;
                using(var src=r.GetResponseStream()){
                    while(n<length){
                        int count=src.Read(data,n,length-n);
                        if(count==0)throw new WebException();
                        n+=count;Interlocked.Add(ref done,count);
                    }
                }
            }
            if(Hash(new MemoryStream(data))!=Info.Parts[i])throw new WebException();
            return data;
        }catch(Exception ex){
            Interlocked.Add(ref done,-n);
            if(ex is IOException)throw new WebException("Incomplete range",ex);
            throw;
        }
    }
    [STAThread] static void Main(){
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        ServicePointManager.DefaultConnectionLimit=6;
        bool first;
        using(var mutex=new Mutex(true,"Local\\Cadovell.Download."+Info.Version,out first)){
            if(!first)return;
            Application.EnableVisualStyles();
            Application.Run(new Download());
        }
    }
}
