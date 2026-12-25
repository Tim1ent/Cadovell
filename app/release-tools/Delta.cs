using System;
using System.IO;
using System.Text;
using System.IO.Compression;
using System.Diagnostics;
using System.Reflection;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Windows.Forms;
using System.Threading;

class Delta {
    static string Read(BinaryReader r) {
        int n=r.ReadInt32();
        if(n<0 || n>4096) throw new InvalidDataException();
        return Encoding.UTF8.GetString(r.ReadBytes(n));
    }
    static string Hash(string path) {
        if(!File.Exists(path)) return "";
        using(var sha=SHA256.Create())
        using(var stream=File.OpenRead(path))
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static void Rebuild(BinaryReader r, string old, string temp) {
        using(var source=File.Exists(old)?File.OpenRead(old):null)
        using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){
            byte[] buf=new byte[65536];
            while(true){
                int pos=r.ReadInt32();
                if(pos==-2) break;
                int n=r.ReadInt32();
                if(n<=0 || n>buf.Length) throw new InvalidDataException();
                if(pos==-1) output.Write(r.ReadBytes(n),0,n);
                else {
                    source.Position=pos;
                    if(source.Read(buf,0,n)!=n) throw new EndOfStreamException();
                    output.Write(buf,0,n);
                }
            }
        }
    }
    static void WaitForExit(string exe) {
        for(int i=0;i<60;i++){
            bool busy=false;
            foreach(var p in Process.GetProcessesByName("Cadovell")){
                try{if(String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)) busy=true;}
                catch(InvalidOperationException){}
                finally{p.Dispose();}
            }
            if(!busy) return;
            Thread.Sleep(250);
        }
        throw new IOException("请先从系统托盘退出 Cadovell，再运行补丁");
    }
    [STAThread] static int Main(string[] args) {
        bool test=args.Length==2 && args[0]=="--test-copy";
        string root=test?Path.GetFullPath(args[1]):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Cadovell");
        string exe=Path.Combine(root,"Cadovell.exe");
        string suffix="."+Guid.NewGuid().ToString("N");
        var staged=new List<string>();
        var applied=new List<string>();
        var created=new HashSet<string>();
        using(var mutex=new Mutex(false,"Local\\CadovellDeltaInstall")){
        if(!mutex.WaitOne(0))return 3;
        try{
            using(var r=new BinaryReader(new GZipStream(Assembly.GetExecutingAssembly().GetManifestResourceStream("delta"),CompressionMode.Decompress))){
                string from=Read(r),to=Read(r);
                if(!test && Array.IndexOf(args,"/S")<0 && MessageBox.Show("请先从托盘退出播放器。将从 "+from+" 更新到 "+to+"，保留你的音乐和设置。","Cadovell",MessageBoxButtons.OKCancel)!=DialogResult.OK)return 1;
                WaitForExit(exe);
                int count=r.ReadInt32();
                for(int i=0;i<count;i++){
                    string file=Path.GetFullPath(Path.Combine(root,Read(r)));
                    if(!file.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
                    string before=Read(r),after=Read(r);
                    if(Hash(file)!=before)throw new IOException("现有文件与 "+from+" 不一致，请使用完整安装包");
                    if(before==after)continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    if(before=="")created.Add(file);
                    staged.Add(file);
                    Rebuild(r,file,file+suffix);
                    if(Hash(file+suffix)!=after)throw new InvalidDataException("还原后的文件校验失败");
                }
            }
            WaitForExit(exe);
            foreach(string f in staged){
                if(created.Contains(f))File.Move(f+suffix,f);
                else File.Replace(f+suffix,f,f+suffix+".bak");
                applied.Add(f);
            }
            if(!test)Process.Start(exe,"--updated");
            foreach(string f in applied)try{File.Delete(f+suffix+".bak");}catch{}
            return 0;
        }catch(Exception e){
            applied.Reverse();
            foreach(string f in applied)try{
                if(created.Contains(f))File.Delete(f);
                else File.Replace(f+suffix+".bak",f,null);
            }catch{}
            if(!test)MessageBox.Show(e.Message+"。可使用完整版更新。","Cadovell");
            return 2;
        }finally{
            foreach(string f in staged)try{File.Delete(f+suffix);}catch{}
            mutex.ReleaseMutex();
        }}
    }
}
