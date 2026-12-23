# Cadovell Windows 发布与自动更新

## 首次配置

在 app 目录下执行命令。当前更新源为 Tim1ent/Cadovell。内部测试可保留 release.json 的 repo 为空。不要把测试仓库地址用于正式分发。

- 推荐在正式打包前将 repo 设为实际公开仓库的「用户名/仓库名」，并保持 onlineEngines 为 false。打包后会把地址写入程序。使用者不需要 GitHub 账号或令牌。
- 已分发的无源 Beta 14 也支持后续启用。在原签名电脑上执行下列命令，将示例参数替换成真实仓库。把生成的 cadovell-source.json 提供给使用者，在托盘「检查更新 → 导入更新源」选中该文件。客户端会校验签名并显示目标仓库，用户确认后才会连接。仅需导入一次。

~~~powershell
./release-tools/sign-update.ps1 -Assets ../../assets -SourceRepo 'OWNER/Cadovell'
~~~

## 每次发版

1. 同步 package.json、shell/package.json、shell/app.json、依赖锁文件版本及 release.json 的 tag。版本格式为 x.y.z 或 x.y.z-beta.n。仓库中已有的版本必须递增。更新 CHANGELOG.md、README.md 与下载页。
2. 按 WINDOWS.md 构建。先完成 Windows 发行者签名（如有），再计算摘要并签署更新清单。任何重新打包或签名操作之后都要重新执行以下步骤。

~~~powershell
node release-tools/checksums.cjs beta14-auto
./release-tools/sign-update.ps1 -Assets beta14-auto
node release-tools/verify-update.cjs beta14-auto
~~~

3. 将 Cadovell-Full-x64.exe、cadovell-update.json 和 SHA256SUMS.txt 放到同一个公开 Release，标签须为 v 加完整版本号。用户手动安装只需 EXE。草稿、附件不全、版本不高于当前版本的发布会跳过。正式版忽略预发布版。不要上传密钥、构建缓存、用户资料或测试日志。构建脚本使用 publish:never。
4. 在独立 Windows 环境验证安装、升级、保留用户数据和卸载，确认媒体、第三方依赖、平台接口和权重的发布条件后再开放下载。

## 检查与安装

接入更新源后，启动 20 秒后首次检查，此后每 6 小时检查一次。托盘菜单也可手动检查。检查使用公开 GitHub Releases 接口，读取最近 30 条发布记录。用户同意后才下载完整版，托盘显示百分比。下载后校验签名清单中的版本、大小和 SHA-256，准备安装时再次校验文件。选择「稍后」可继续播放，托盘可再次启动安装。确认重启时会停止播放和本机任务。升级沿用当前用户的安装位置。

## 维护密钥

更新清单采用 RSA-PSS / SHA-256。客户端仅内置 shell/update-public.json。私钥由 Windows DPAPI 保护，默认位于维护者电脑的 %LOCALAPPDATA%\Cadovell-Publisher\update-key.dpapi。当前用户与原 Windows 密钥环境不可丢失。切换机器前须安排安全迁移与验证，仅复制该文件可能无法恢复。切勿把私钥传到 GitHub、聊天或分发包中。不要重新初始化已分发客户端的密钥。更新清单签名与 Windows Authenticode 发行者签名独立。
