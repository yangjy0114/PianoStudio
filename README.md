# PianoStudio · 键上练习室

把本地乐谱变成能听、能跟、能等你弹对的钢琴练习页。USB MIDI 提供实际按键，五线谱和虚拟琴键共享播放位置。

**English** · An offline-first piano practice app for MuseScore and MIDI files. Follow a moving score, rehearse one hand at a time, or let the transport wait for the correct chord.

![五指练习中的谱面光标、目标键与虚拟 MIDI 输入](docs/preview.png)

*公开版实机浏览器截图。示例是三小节五指练习，设备为模拟输入。*

## 先弹一遍

准备 Python 3.10+ 和桌面 Chrome 或 Edge。在仓库根目录执行

```sh
python setup.py
python local_midi.py
```

首次安装从 npm 下载 Verovio 5.5.0 并校验 SHA-256。之后无需联网。离线电脑可直接接收已初始化的整个目录，保留 `lib`。运行应用无需 pip、Node 或 MIDI 设备。

1. 点 **听谱 → 播放**。在「轨道与音色」里核对每条轨的角色，可分别静音左右手。内置练习没有导唱。
2. 接好支持 USB MIDI 的电钢，在 **连接电钢琴** 中允许 MIDI 输入。设备较多时手动选琴。页面只请求普通 MIDI 输入，不请求 SysEx。
3. 切换 **输入等待**，在 **练习设置** 选右手并播放。从中央 C 开始，最后试弹 C、E、G。测试错音时可松开再修正。
4. 改用 **跟弹**，减速或圈选小节循环。此时应用静音，听琴自身发声。结束后看漏音、额外音和提前或滞后。

Windows 可用 `Launcher.cmd` 直接打开页面。遇到文件协议权限问题，用 `Launch-MIDI.cmd` 启动回环服务。服务只监听 127.0.0.1，使用随机路径和静态文件白名单，关闭窗口即可退出。

## 导入自己的谱

点 **打开乐谱** 或拖入文件。谱表和音轨未必按左右手拆开，练习前先核对角色。选错文件可以恢复内置曲。

| 输入 | 可用信息 | 边界 |
| --- | --- | --- |
| MuseScore 3/4 的 `.mscz` | 谱表、小节、连音、受支持的歌词和节拍 | 复杂反复、移调乐器等可能被拒绝，可先在制谱软件展开 |
| 标准 MIDI 0/1 型 `.mid` 或 `.midi` | 音高、速度、时值、键位 | 不还原原始谱面、歌词或指法，单轨合手需自行拆轨 |

## 从音符到判定

```mermaid
flowchart LR
  A[MSCZ] --> B[谱表与小节解析]
  B --> C[MusicXML]
  C --> D[Verovio SVG]
  B --> E[统一音符时间轴]
  F[MIDI 文件] --> E
  E --> G[Web Audio 听谱]
  E --> H[练习时钟与目标组]
  I[Web MIDI 输入] --> J[设备路由与起音过滤]
  J --> K[练习会话]
  H --> K
  K --> L[键位与偏差反馈]
  H --> D
```

**跟弹** 使用事件时间戳与播放时钟计算毫秒偏差。正常档 ±100 ms 内算准时，±250 ms 内仍可配对。宽松档为 ±200 / ±450 ms。播放倍速改变目标到达时间，容差仍按现实毫秒计算。没有设备时可以走谱，不生成演奏准确率。

**输入等待** 把所选声部的同一时刻起音合并成目标组。持续按住的正确键和窗口内刚放开的键都可参与匹配。普通和宽松档的滚奏窗口分别为 500 和 600 ms。踏板不算新起音，该模式不给节奏分。

## 代码地图与验证

| 入口 | 职责 |
| --- | --- |
| `PianoStudio.html` | 可编辑界面、内置练习生成器和交互编排 |
| `lib/parser.js` · `lib/score-ui.js` | MSCZ 解包、MusicXML 转换、SVG 定位与跟随 |
| `lib/engine_v2.js` · `lib/piano-bank.js` | MIDI 文件解析、Web Audio 调度、钢琴采样 |
| `lib/practice.js` · `lib/practice-ui.js` | 时钟、设备状态、和弦匹配与反馈 |
| `source/qa/` · `licenses/` | 算法与浏览器测试、许可及逐样本摘要 |

早期单页版已有 MIDI 文件入口。V2 的引擎和谱面模块在 V3 中沿用，V3 加入设备输入和练习会话。公开版以 V3 为基础，将私有乐谱打包步骤替换为可读练习生成器。

```sh
node source/qa/practice-test.cjs
python -m pip install -r requirements.txt
python source/qa/browser.py
```

第一条用 Node 运行逻辑测试。后两条使用 Playwright 和本机 Chrome，覆盖文件及回环入口、模拟设备、模式切换、压缩谱与 MIDI 导入，加上 `--preview` 可更新预览图。真实 USB、厂商驱动及硬件延迟仍需实琴验证。

## 常见问题与下一步

- **没有谱面？** 先确认输入格式和 `lib/verovio-toolkit-wasm.js`。缺少该文件时重新运行安装脚本。
- **设备列表为空？** 检查数据线、系统 MIDI 驱动、站点权限及其他占用设备的软件。普通音频接口无法提供按键信息。
- **后续计划** 增加实琴延迟校准、跨浏览器回归测试和更多制谱边界样本。

## 开发与许可

项目使用 Dot 辅助迭代。公开整理阶段使用 Codex 分析版本差异、替换示例、编写测试与文档。运行时不需要 AI 服务。

- Alexander Holm 的 Salamander Grand Piano V3 录音按 [CC BY 3.0](licenses/CC-BY-3.0.txt) 使用。处理方式见[署名](licenses/PIANO-ATTRIBUTION.txt)和[样本清单](licenses/sample-manifest.json)。
- Verovio 独立安装，可替换为兼容构建。[第三方声明与源码链接](licenses/THIRD-PARTY.txt) · [LGPL](licenses/VEROVIO-LGPL-3.0.txt) · [GPL](licenses/VEROVIO-GPL-3.0.txt)。
- 乐曲、编配、歌词和个人演奏的权利独立于采样许可。仅导入有权使用的素材。项目自有代码暂未授予开源许可。
