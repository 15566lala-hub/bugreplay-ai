# BugReplay AI

**简体中文** · [English](README.en.md)

用同一份 JSON 用例在 Android、iOS 或 OHOS 上回放操作，对比原版与候选版的界面读数，生成 HTML、Markdown 和 JSON 报告。

## 安装 Skill

BugReplay AI 可以在任意项目中使用。支持 [Agent Skills](https://agentskills.io/client-implementation/adding-skills-support) 且能执行本地命令的 Harness 可以通过 `SKILL.md` 加载它。其他 Harness、终端或 CI 可以[直接调用命令行](#从终端运行)。

准备 [Node.js](https://nodejs.org/) 22.18 或更高版本，下载 [Skill 安装包](https://github.com/15566lala-hub/bugreplay-ai/releases/download/v0.2.0/bugreplay-ai-v0.2.0.zip) 和 [SHA-256 校验文件](https://github.com/15566lala-hub/bugreplay-ai/releases/download/v0.2.0/bugreplay-ai-v0.2.0.zip.sha256)。

按使用范围选择安装目录。下表是常用路径，如果你的 Harness 使用其他目录，请将 `SKILLS_DIR` 设为它实际扫描的路径。

| 使用范围 | 安装目录示例 |
| --- | --- |
| 当前用户的所有项目 | `~/.agents/skills/` |
| 仅当前项目 | `<项目根目录>/.agents/skills/` |

在下载目录打开终端。以下命令按用户安装。仅为一个项目安装时，将第一行改为 `SKILLS_DIR="/项目的绝对路径/.agents/skills"`。

```bash
SKILLS_DIR="$HOME/.agents/skills"
shasum -a 256 -c bugreplay-ai-v0.2.0.zip.sha256 &&
  mkdir -p "$SKILLS_DIR" &&
  unzip -nq bugreplay-ai-v0.2.0.zip -d "$SKILLS_DIR"
```

也可以手动解压，将完整的 `bugreplay-ai` 文件夹放进所选目录。确认 `bugreplay-ai/SKILL.md` 和 `bugreplay-ai/scripts/bugreplay.mjs` 都在。升级前先移走旧版文件夹。

## 在 Harness 中使用

打开目标项目，刷新 Skill 列表或新建会话。按工具的调用方式选择 `bugreplay-ai`，然后输入以下请求。

> 使用 bugreplay-ai 运行三端离线演示，汇总原版和候选版的读数，并给我报告链接。

离线演示无需连接设备。每轮先把计数器重置为 0，再点击一次加一按钮。原版显示 2，候选版显示 1。每个平台的两个版本各跑 3 轮，三个平台共 18 轮。

## 从终端运行

切换到任意项目目录。沿用安装时的 `SKILLS_DIR`，如果换了终端或手动解压，请先将它设为包含 `bugreplay-ai` 文件夹的绝对路径。

```bash
BR="$SKILLS_DIR/bugreplay-ai/scripts/bugreplay.mjs"
node "$BR" demo
node "$BR" help
```

也可以直接从源码运行，无需安装 Skill。

```bash
git clone https://github.com/15566lala-hub/bugreplay-ai.git
cd bugreplay-ai
BR="$PWD/apps/cli/index.ts"
node "$BR" demo
```

## 录制并回放一条用例

在同一个终端运行下面的命令。录制器会使用内置计数器模板，按行执行你输入的操作。保存时请使用新文件名。

```bash
node "$BR" record --platform ios --offline --out my-case.json
```

在录制提示下逐行输入，最后用 `save` 保存。

```text
tap reset
check count 0
tap add
save
```

用刚保存的用例对比三个平台的离线结果。

```bash
node "$BR" compare my-case.json --offline --all
```

## 连接设备验证修复

安装 [agent-device](https://github.com/callstack/agent-device) 并准备对应平台的工具。运行 `node "$BR" doctor` 检查环境。

| 平台 | 所需工具 | 查询设备 ID |
| --- | --- | --- |
| Android | ADB | `node "$BR" devices --platform android` |
| iOS | macOS、Xcode、simctl | `node "$BR" devices --platform ios` |
| OHOS | HDC 和与 agent-device 兼容的 HarmonyOS 插件 | `node "$BR" devices --platform ohos` |

1. 将[示例用例](examples/counter.json)另存为 `case.json`。按[用例格式](docs/development.md#写一条用例)填写应用标识、控件、操作步骤、已知错误值和预期值。
2. 在同一台测试设备上安装原版和候选版。双版本对比要求两者的应用标识不同。回放会重启目标应用，结束时关闭应用。
3. 将下方的设备 ID 替换为查询结果。其他平台可将 `ios` 换成 `android` 或 `ohos`。

```bash
node "$BR" compare case.json --platform ios --device "设备 ID" --rounds 3
```

如果两个版本的应用标识相同，分别安装后使用 `replay` 单独回放，再对照两份报告。

```bash
node "$BR" replay case.json --platform ios --device "设备 ID" --variant original
```

## 查看报告

打开终端输出的 `index.html`，展开每轮结果查看操作、读数和设备截图。原版每轮都命中已知错误、候选版每轮都符合预期且证据完整时，双版本对比显示「验证通过」。

- 在回放命令后追加 `--output-dir ./reports`，将报告保存到指定目录。
- 追加 `--json` 获取结构化结果和三种报告的文件路径。
- macOS 用户可追加 `--show` 在运行结束后打开报告。
