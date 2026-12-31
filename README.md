# PianoStudio · 键上练习室

在浏览器里打开乐谱，接上电钢琴就能练习。跟弹时谱面按节拍往前走，遇到难弹的和弦，可以切到「输入等待」，弹齐再继续。

An offline piano practice app for MuseScore and MIDI files, with live MIDI input and rhythm feedback.

![五指练习，蓝色描边标出模拟 MIDI 输入](docs/preview.png)

## 快速开始

使用 Python 3.10+ 和桌面版 Chrome 或 Edge。在仓库根目录运行

```sh
python setup.py
python local_midi.py
```

首次安装会下载并校验 Verovio，之后可以离线使用。Windows 下双击 `Launcher.cmd` 直接打开页面。浏览器限制 MIDI 权限时，改用 `Launch-MIDI.cmd` 启动仅本机可访问的服务。

内置三小节五指练习，无需接琴即可听谱。点击「打开乐谱」或拖入自己的文件。

- **MuseScore 3/4 文件**（`.mscz`）显示五线谱和歌词。复杂反复建议先在制谱软件中展开。
- **标准 MIDI 0/1 型文件**（`.mid`、`.midi`）显示键位。分手练习前，在「轨道与音色」里确认左右手对应的轨道。

接琴后点击「连接电钢琴」，允许浏览器读取 MIDI。切到跟弹或输入等待后，在「练习设置」中选择左手、右手或双手。

## 练习判定

**跟弹**时软件静音。程序用 MIDI 起音时间与目标时间的差值判断早晚，分别记录漏音和额外音。正常档偏差在 ±100 ms 内算准时，±250 ms 内仍可配对。宽松档分别为 ±200 和 ±450 ms。减速练习时，这两个时间窗口保持不变。

**输入等待**只检查音高。以右手练习的最后一个和弦为例，C、E、G 可以依次按下。已经松开的音在 500 ms 内仍可参与匹配，宽松档为 600 ms。踏板不会触发新的起音。

```mermaid
flowchart LR
  A[MSCZ] --> B[谱表解析] --> C[MusicXML 与 Verovio 排版]
  B --> D[音符时间轴]
  E[MIDI 文件] --> D
  D --> F[Web Audio 听谱]
  D --> G[练习时钟]
  H[Web MIDI 输入] --> I[起音匹配]
  G --> I --> J[键位与节奏反馈]
```

谱面解析和定位见 [parser.js](lib/parser.js) 与 [score-ui.js](lib/score-ui.js)，采样播放见 [engine_v2.js](lib/engine_v2.js)，设备路由和判定逻辑集中在 [practice.js](lib/practice.js)。

## 测试

```sh
node source/qa/practice-test.cjs
python -m pip install -r requirements.txt
python source/qa/browser.py
```

Node 测试覆盖设备切换、和弦、节奏和循环。浏览器测试使用 Playwright、本机 Chrome 和模拟 MIDI，覆盖两种启动方式及文件导入。实体电钢琴和驱动延迟尚未验证。

## 开发与许可

项目使用 Dot 辅助开发。公开版基于 V3 接琴版，使用 Codex 整理示例、测试和文档。

钢琴采样来自 Alexander Holm 的 Salamander Grand Piano V3，按 [CC BY 3.0](licenses/CC-BY-3.0.txt) 使用，详见[录音署名](licenses/PIANO-ATTRIBUTION.txt)和[采样清单](licenses/sample-manifest.json)。Verovio 单独安装，许可及源码见[第三方声明](licenses/THIRD-PARTY.txt)。采样许可不涵盖导入的曲谱。项目自有代码暂未授予开源许可。
