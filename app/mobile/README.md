# Cadovell 手机测试版

[打开播放器](https://tim1ent.github.io/Cadovell/mobile/)

用手机浏览器打开，先添加到主屏幕，再从主屏幕打开并导入本地音乐。音频和同名 LRC 可一起选择。逐词时间来自文件本身，逐行 LRC 保留原有时间。歌曲保存在当前浏览器或主屏幕应用的 IndexedDB 中，清除站点数据会删除导入的副本，请保留原文件。

首次联网安装完成后可离线打开并播放本地音乐。部分字体和封面文字识别资源需要联网加载。手机系统决定锁屏控制与后台播放行为。静态测试版不提供平台账号同步、远程音源、桌面悬浮窗、UVR 或 TIFA。

在 app 目录运行 npm ci 和 npm run build:mobile。将 dist/mobile 的内容发布到 gh-pages 分支的 mobile/。页面、服务工作线程与缓存仅用于 /Cadovell/mobile/ 路径。

## 同源账号测试构建

默认的 GitHub Pages 构建只提供本地曲库。账号构建部署在独立 HTTPS 域名根路径，由 mobile/worker.js 同源提供页面和授权接口。两者属于不同站点，设备本地曲库不会跨域自动迁移。

在 app 目录执行以下命令生成网易云账号构建。

~~~powershell
$env:VITE_MOBILE_ACCOUNTS='netease'
npm.cmd run build:mobile
~~~

使用 mobile/wrangler.json 部署。服务端设置 MOBILE_ORIGIN、NETEASE_H5_ORIGIN 为已获准的同一 HTTPS 来源，回调路径为 /api/netease/web/callback。仅在服务端配置 NETEASE_H5_APP_ID、NETEASE_H5_PRIVATE_KEY、NETEASE_H5_DEVICE 和平台要求的其他凭据。私钥不得写入仓库或 VITE_ 变量。授权、歌单、歌词和播放能力分别取决于平台授予的权限。

QQ 音乐和酷狗目前仅有客户端与服务绑定接口。取得相应权限并实现服务后，在 Worker 配置中分别绑定 QQ_ACCOUNT、KUGOU_ACCOUNT，将 qq、kugou 按需加入逗号分隔的构建变量。未绑定时不显示入口。

服务接口前缀为 /api/{provider}/，GET status 返回 available、loggedIn、library.playlists、library.updatedAt。POST web/start 返回 authorizationUrl，GET web/callback 由服务核验授权并回到站点根路径。会话使用按平台隔离的 __Host-cadovell-{provider}- 前缀、Secure、HttpOnly Cookie。POST sync 刷新歌单，GET playlists/{id}?offset=0 返回 songs、pageSize、total。POST web/play 和 web/lyrics 使用 remoteId 获取平台许可的播放结果与歌词，POST logout 注销会话。测试数据不可用于生产。
