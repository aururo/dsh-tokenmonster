# TokenMonster

一只游弋在 **dsh**（DeepSeek Harness）对话消息区里的点阵生物。它把当前会话的 token 消耗当作食物，边吃边变形——`client.js` 一个文件，原生 WebGL2 渲染，33 道门禁守着每一行行为。

<p align="center">
  <img src="_preview/showcase-0.1.0-dark-1.png" width="49%" alt="十物种 × 三档成长（物种 1–5，深色主题）">
  <img src="_preview/showcase-0.1.0-dark-2.png" width="49%" alt="十物种 × 三档成长（物种 6–10，深色主题）">
</p>

> 上图：十物种 × 三档成长，出货渲染器 `drawWebGL` 的真实渲染（深色主题）。
> 第一档穿墨；第二档是**色潮**——墨身 + 一段绯红潮沿身体游走（图中两个相位）；第三档是输出态穿的「深海」。

<p align="center">
  <img src="_preview/tide-0.1.0-dark.png" width="66%" alt="第二档色潮的六个相位（深色主题）">
</p>

> 上图：第二档「色潮」的六个相位（6 秒一圈）。身体大部分穿墨，一段 ≈1/3 体长的绯红潮（`#f70909`）沿颜色轴行进——帘幕（水母）沿样本序号、与源脚本 `CData = i` 同向，其余物种沿半径从核心涌向末梢。相位按墙钟连续，每次进食预览的 3 秒里潮的位置都不同。浅色主题下是深灰墨身 + 深红潮（[浅色相位条](_preview/tide-0.1.0-light.png)、[浅色全景](_preview/showcase-0.1.0-light-1.png)、[6–10](_preview/showcase-0.1.0-light-2.png)）。

## 它是什么

- **dsh 插件**：挂在对话消息区（标题栏与输入框之间），`/tokenmonster` 弹面板，`Ctrl+Alt+M` 显隐。会话的 token 用量是它的食物，模型输出时它穿第三档形态、挂常亮光环。
- **十物种 × 三档成长**：水母（`jellyfish2025` 笛卡尔帘幕，22 块链驱动）、章鱼、蝠鲼、鱼（FISHdesk 上游同构）、海月水母、八爪鱼、塑料袋、海天使、转圈纱裙、海带（六枚 @yuruyurau 移植，逐点对源 maxDelta ≤ 0.001）。非水母物种的密度、体型、行波幅度随档位单调增长。
- **三档成长**：按累计 token 解锁（3 亿一档）；升级有墨圈与浓墨反馈。
- **互动**（全被动感知，不拦截任何点击）：跟随（可见身体 120 px 内追、180 px 外放开）、受惊、左键抚摸 + 投食（放下食物、冲刺、碰到即吃、休整）、期待（打字时游到输入框上沿）、饥饿、水流。
- **输出态**：模型正在输出时穿第三档 + 常亮光环，停止 0.2 s 后回到自己的档位。
- **双主题**：深色 = 彩色辉光（加色混合 + ACES），浅色 = 调色板在线性空间压暗后正常混合（对白对比度 ≥ 4.5:1）。
- **性能**：单帧预算 6 ms（实测 1.97–5.08 ms，Chromium 真浏览器口径）；页面隐藏 / 减弱动态效果时停帧。

## 安装

1. 打开 dsh 的 **Plugins** → **Add plugin**，选择本仓库的 `tokenmonster/` 目录（含 `package.json`）。
2. 确认列表里出现 **TokenMonster** 且已启用，新开一个会话，看输入框上方。
3. 也可以安装仓库根目录的 `tokenmonster-0.1.0.tgz`（打包内是 `package/` 结构）。若 profile 用 `file:` 指向 tgz，换版本时要同步改 `package.json` 的依赖行——`_tools/verify_dsh_install.mjs` 就是查这件事的。
4. 本机快捷安装（写仓库的约定流程）：`node _tools/install_dsh.mjs` 打包并装进 dsh profile，再跑 `node _tools/verify_dsh_install.mjs` 校验。

## 使用指导

**装好后的第一分钟**：新会话里生物会从消息区中央醒来开始漫游；输入 `/tokenmonster` 打开面板（暂停 / 唤醒、换物种、投喂一次、互动开关、满级后蜕壳重养）；`Ctrl+Alt+M`（或 `Ctrl+Alt+Shift+M`）随时显隐。

| 你做 | 它的反应 |
| --- | --- |
| 鼠标在消息区移动、靠近它 | **追随**：冲刺游近，停在光标外约 30 px；鼠标停稳 2.5 s 它就松手回到漫游 |
| 快速甩鼠标扫过它 | **受惊**：立刻转向逃离（4 s 冷却） |
| 左键点它 | **抚摸 + 喂食**：彩色光晕 3 秒，身体预演下一档形态 |
| 左键点消息区空白处 | **投食**：落下一粒食物，它冲刺过去吃掉，吃完原地休整 |
| 发消息让模型输出 | **输出态**：穿上第三档终形 + 常亮光环，输出停止后回到当前档 |
| 正常聊天攒 token | **成长**：每 3 亿 token 进化一档；饿了会去输入框上沿讨食 |

优先级：受惊 > 投食 > 追随 > 期待 > 饥饿。所有互动只改「它想去哪、游多快」，不拦截你的任何点击——正文、输入框、按钮照常工作。

## 改一行源码要走的路

```bash
# 1. 改 tokenmonster/client.js
npm --prefix tokenmonster run build          # dist/client.js = vendor + client.js
node _tools/build_preview.mjs                # 预览页与演示页是生成物，
node _tools/build_gallery.mjs                # 源码改了不重建就会穿着旧衣服
node _tools/build_species.mjs
node _tools/build_stage_preview.mjs
node _tools/build_three_demo.mjs
node _tools/build_3d_compare.mjs
node _tools/run_all_gates.mjs                # 全套门禁，一道一个进程
```

`check_artifact` 逐字节钉住「产物 ≡ vendor + 源码」并检查包入口指向产物；`check_demo_sync` 钉住「八个页面 ≡ 当前源码重新构建的结果」（在临时副本里跑真实构建脚本，仓库不动）。所以漏掉上面任何一步都会转红，而不会静默发布旧代码。

**门禁不能自己证明自己会红**：每道行为门禁都有配套的 `_tools/falsify_*.mjs`——故意把源码改坏一处、看门禁变红、再逐字节复原。全套 33 道的覆盖表（每道量什么、阈值来自哪条 spec）见 [`tokenmonster/README.md`](tokenmonster/README.md)。

## 目录

| 路径 | 是什么 | 能不能手改 |
| --- | --- | --- |
| `tokenmonster/` | 插件本体。`client.js` 是唯一源码，`index.js` 是空的宿主半边 | 能 |
| `tokenmonster/dist/`、`tokenmonster/vendor/` | 生成物：tree-shaken 的 three 与「vendor + 源码」的拼接 | 不能，`npm --prefix tokenmonster run build` |
| `_tools/` | 门禁、证伪脚本、生成脚本、浏览器探针 | 能 |
| `tokenmonster-demo/`、`_preview/` | 生成物：内嵌 client 副本的演示页与预览页，以及目检截图 | 不能，`_tools/build_*.mjs` |
| `tokenmonster-<version>.tgz` | 当前发版物，外加前一版（回退用） | 由打包脚本产出 |

## `_dsh_*` 是什么

从**本机已安装的 DSH** 里取出的参考副本，用来读宿主的插件契约（挂载点、`tokenUsage` 投影、`commandUi` 的 `popupSelect`）。它们不是本仓库的代码，也不要在这里改：

- `_dsh_doc/` —— DSH 文档技能（`SKILL.md` + `references/`），讲插件、bundle、Cordis API 怎么用
- `_dsh_cmd/`、`_dsh_uicmd/` —— `@deepseek-ai/dsh-commands` 与 `@deepseek-ai/dsh-client-ui-commands` 的包内容（`/tokenmonster` 面板就是走后者）
- `_dsh_probe/` —— 浏览器端 chat 插件的源码（TypeScript），`conversation.composer.dock` / `shell.overlay` 的实际用法看这里

各自 `package.json` 里写着取副本时宿主是哪个版本；宿主升级后这些副本可能对不上，读之前先确认。

## 文档

- [`tokenmonster/README.md`](tokenmonster/README.md) —— 用户视角：物种、档位、互动、门禁表、安装

约定：门禁阈值只许来自 spec；实测不过的项如实列出，不改阈值去凑通过。
