# Cadovell 手机测试版

[打开播放器](https://tim1ent.github.io/Cadovell/mobile/)

用手机浏览器打开，先添加到主屏幕，再从主屏幕打开并导入本地音乐。音频和同名 LRC 可一起选择。逐词时间来自文件本身，逐行 LRC 保留原有时间。歌曲保存在当前浏览器或主屏幕应用的 IndexedDB 中，清除站点数据会删除导入的副本，请保留原文件。

首次联网安装完成后可离线打开并播放本地音乐。部分字体和封面文字识别资源需要联网加载。手机系统决定锁屏控制与后台播放行为。静态测试版不提供平台账号同步、远程音源、桌面悬浮窗、UVR 或 TIFA。

在 app 目录运行 npm ci 和 npm run build:mobile。将 dist/mobile 的内容发布到 gh-pages 分支的 mobile/。页面、服务工作线程与缓存仅用于 /Cadovell/mobile/ 路径。
