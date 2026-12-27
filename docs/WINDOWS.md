# Windows 使用与构建

## 安装

仅提供 Windows x64 完整安装包。请从维护者发布的版本获取 Cadovell-Full-x64.exe 和 SHA256SUMS.txt。在同一文件夹中打开 PowerShell 执行以下校验，结果应为 True。

~~~powershell
(Get-FileHash .\Cadovell-Full-x64.exe -Algorithm SHA256).Hash -eq ((Get-Content .\SHA256SUMS.txt -First 1) -split '\s+')[0]
~~~

校验不符请停止安装。当前候选包没有数字签名。保留系统防护，不要使用来源不明的重新打包版本。

- 初始曲库为空。点击「＋」导入有权使用的本地音乐，支持一起选中配套歌词。
- 首次使用音频组件需要展开约 2 GB 数据。安装前建议预留 5 GB 以上空间，音频副本及分离结果另占空间。
- 支持的设备可使用 GPU 加速，实际执行方式取决于硬件、驱动及任务。遇到逐词失败时先核对歌曲版本、原歌词和音频是否完整。
- 空格切换播放，默认 R 键旋转机身。设置 → 操作可开启悬浮窗。关闭窗口后可从托盘恢复或彻底退出。
- 平台功能需要网络和相应账号。桌面悬浮窗使用 WebView2，部分登录流程依赖 Edge。个人数据见 [隐私说明](PRIVACY.md)。

## 开发者

使用 Windows x64、PowerShell 7、Node.js 24、.NET 9 SDK 或兼容 SDK。前端和单元测试不需要模型。

~~~powershell
Set-Location app
npm.cmd ci
npm.cmd test
npm.cmd run dev
~~~

完整 Windows 构建还需要维护者核验的 Cadovell-CPU-win64-01.zip。文件不纳入 Git，放在 stage/engines 下。名称、字节数及 SHA-256 见 shell/engines.json。脚本会校验组件并获取固定版本的 DirectML 运行时。需要访问 npm、NuGet 和 Python 包源或准备对应缓存。

~~~powershell
./build-windows.ps1
node release-tools/checksums.cjs beta14-auto
npm.cmd run build:site
node site/preview.cjs 4186
~~~

输出位于 beta14-auto。介绍页只监听 127.0.0.1。从仓库根目录执行 git restore --source=origin/gh-pages --worktree -- media 可取回演示资源，移至 app/site/media 后重新构建。未提供 site/media 时构建简洁下载页，有完整演示素材时构建交互站。可用 CADOVELL_INSTALLER 指定本地完整安装包路径。仓库名配置见 [发布说明](RELEASE.md)。

### 无损压缩版

在 app 目录运行 `./build-windows.ps1 -Compact`。构建机需要 7za.exe，可通过环境变量 SEVEN_ZIP 指定路径。构建过程校验原版 ZIP 和两份模型，压缩后用 Windows tar.exe 解包并逐文件比对。输出为 `stage/compact-dist/Cadovell-Compact-x64.exe`，保留原版构建目录。用户端需要支持 7z 和 LZMA2 的系统 tar.exe，无需另装 7-Zip。

运行 `node release-tools/test-compact.cjs` 检查离线引擎和播放器。压缩版的文件摘要与原版不同，发布时需单独生成校验信息，不能直接替换原版更新包。

## 安装与升级

首次打开安装包，点击「一键安装」后会创建桌面快捷方式并自动打开播放器。默认仅为当前用户安装，首次安装可点「更改位置」。覆盖升级沿用原位置。

右键托盘图标可「检查更新」。本地测试版在没有配置更新源时不会访问更新服务。配置后自动检测新版本，确认下载后可继续听歌。等播放或分离完成后再选择「安装并重启」。详见 [更新说明](RELEASE.md)。
