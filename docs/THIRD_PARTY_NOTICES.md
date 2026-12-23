# 第三方组件与素材

本清单供发布前核对来源。各许可证以随附原文及对应版本为准。

| 内容 | 来源及说明 |
| --- | --- |
| React、Motion、Phosphor、music-metadata、Vite、tinyld | npm 包元数据标注 MIT，版本见 package-lock.json |
| Playwright、jsQR、Transformers.js | Apache-2.0，版本见锁文件 |
| Electron、.NET、WebView2 | 桌面运行时。需保留发行包附带的许可证和 Chromium notices |
| 网易云接口依赖 | @neteasecloudmusicapienhanced/api 4.41.1，包元数据 MIT。接口库的许可与使用平台服务、分发歌曲的权限相互独立 |
| 字体 | DM Sans、Goldman、Anton、Roboto Condensed、Six Caps、Archivo Black、汇文明朝、缝合像素等，见 public/fonts 下的 OFL、LICENSE 和 LICENSES |
| 封面文字识别 | Tesseract、PaddleOCR、ONNX Runtime 与匹配字体，见 public/cover-fonts/NOTICE.txt 及各 license 文件 |
| 动效 | 见 public/licenses/animate-css-MIT.txt 和代码中的来源注记 |

[依赖声明汇总](public/licenses/dependencies.txt) 根据构建机已安装的 npm 包生成，另需检查二进制及传递依赖中未附许可文本的部分。不得移除原有声明。

## 内置音频组件

- Lyric2TTML 相关代码随上游 MIT 声明。TIFA 运行库和模型许可有区别。模型目录的 MODEL_LICENSE.txt 标明 TIFA-1.0-ST 模型及相关资源适用 CC BY-NC-SA 4.0，上游为 openvpi/TIFA。商业使用前需另行确认授权。
- UVR5 源码来自 Anjok07/ultimatevocalremovergui。UVR-MDX-NET Main 权重、Demucs 权重与附带词典应逐项核实使用和再分发范围。
- 组件包含 Python、PyTorch、ONNX Runtime、DirectML、FFmpeg 及依赖。公开分发前应核查具体构建的许可、源码提供义务和可分发文件范围。当前安装包仅供本地验证。

## 不随源码打包

宣传片中的 Runaway 录音、唱片封面、系统桌面图片、截图及宣传片母版保留在独立的本地演示资料中。正式上线前需确认使用权限或替换。发布者还需复核播放器外观、第三方组件和品牌使用范围。
## Windows 完整版补充清单

感谢 Anjok07、Ultimate Vocal Remover GUI 团队及模型贡献者。适配器读取的 [UVR 上游版本](https://github.com/Anjok07/ultimatevocalremovergui/tree/a5f88453bfb2b38b05a965bcf67727243e0cbf19) 见 scripts/uvr5-engine.py。使用的权重为 UVR_MDXNET_Main.onnx。

- [Lyric2TTML](public/licenses/Lyric2TTML-MIT.txt) 与 [TIFA 运行库](public/licenses/TIFA-runtime.txt)
- [TIFA 模型说明](public/licenses/TIFA-model.txt)，含来源和 CC BY-NC-SA 4.0 条款链接
- [Python](public/licenses/Python.txt)、[ONNX Runtime DirectML](public/licenses/ORT-DirectML.txt)、[FFmpeg 构建声明](public/licenses/FFmpeg-build.txt)
- 内置音频包摘要见 shell/engines.json。Python 包的许可证和版本元数据随包保留。完整安装版使用 CPU PyTorch 和 DirectML，不另附旧版 CUDA 分卷。

