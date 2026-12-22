# 本地使用手册

## Skill 与 CLI

[README](../README.md) 包含校验和安装步骤。使用 pnpm 安装开发依赖并准备 zip 命令后，运行 `pnpm build:skill`，从 `dist/` 获取安装包和校验文件。安装后用 `node "$HOME/.agents/skills/bugreplay-ai/scripts/bugreplay.mjs"` 替代下文的 `node apps/cli/index.ts`，模板位于安装目录下的 `assets/counter.json`。请在当前项目目录执行，录制时提前创建输出文件的父目录。

所有命令可加 `--json`。标准输出只含一个对象，包含 schemaVersion、version、command、success、status、exitCode、data、error。进程非零时也应解析输出。回放的 data.source 区分 offline 和 device，data.results 按平台提供环境、判定、逐轮观察和阻断信息，data.reports 给出报告路径。设备错误可出现在分平台结果中。录制的 JSON 模式从管道读取操作，取消时 data.saved 为 false。

```bash
node apps/cli/index.ts doctor --json
node apps/cli/index.ts demo --json --output-dir .local/preview
```

## 准备

Node.js 建议使用 24 或 26。离线 CLI 直接执行 TypeScript，无运行时第三方依赖。参与开发时在仓库根目录运行 `pnpm install --frozen-lockfile`、`pnpm check`。本机的验证用测试位于被忽略的 .local 目录，未随项目分发，干净仓库可用 `pnpm demo` 自测。

连接设备需另行准备 [agent-device](https://github.com/callstack/agent-device) 和对应平台工具。原型按 0.22.5 的 JSON 接口开发。执行 `agent-device plugins list` 确认 harmonyos 插件。不要把设备 ID 填进用例，CLI 从命令行或本机环境变量读取。

```bash
node apps/cli/index.ts --help
node apps/cli/index.ts devices
node apps/cli/index.ts devices --platform ios
```

将选定的设备 ID 保存到当前终端的 `BR_IOS_DEVICE`、`BR_ANDROID_DEVICE` 或 `BR_OHOS_DEVICE`，也可用 `--device` 显式指定。以下示例假定已设置 iOS 设备变量、将目标应用标识保存到 `BR_APP_ID`，并按下节配置好 `.local/case.json`。

```bash
node apps/cli/index.ts capabilities --platform ios --app "$BR_APP_ID"
node apps/cli/index.ts snapshot --platform ios --app "$BR_APP_ID"
node apps/cli/index.ts screenshot --platform ios --app "$BR_APP_ID"
node apps/cli/index.ts replay .local/case.json --platform ios --variant candidate --video --logs
node apps/cli/index.ts compare .local/case.json --platform ios --rounds 3 --show
```

三端都配置且安装两个版本后，运行 `node apps/cli/index.ts compare .local/case.json --all`。顺序执行，按平台独立判断。

## 写一条用例

复制 [计数器用例](../examples/counter.json) 为 `.local/case.json`，删除不参与的平台配置。每个平台的 app 为原版包名，candidate 为候选包名，controls 将逻辑名称映射到实际控件。用 snapshot 验证标识。每个选择器只能命中一个控件。id 取 identifier，label 取 label，text 优先 label 再 value。Android 中以 :id/ 开头的值会自动拼接当前包名。

| 操作 | 录制时输入 | 含义 |
| --- | --- | --- |
| 点击 | `tap add` | 点击 controls.add |
| 检查 | `check count 0` | 读值必须为字符串 0，否则阻断本轮 |
| 填写 | `input field example` | 明文写入指定控件，仅使用合成数据 |
| 滚动 | `scroll down` | 可选 up、down、left、right，按设备能力执行 |
| 返回 | `back` | 优先使用 controls.back。iOS 必须提供该控件 |
| 结束 | `save` 或 `cancel` | 保存到全新文件或取消 |

模板的 result.target 指向最终控件。expected 和 bug 必须是两个不同的字符串。输入框或具有 value 的控件优先读取非空 value，随后回退到 label。检查点要写在关键页面转场后。最多 100 步。不要把错误值写成必须成立的中间检查，否则候选版也会被挡住。

```bash
node apps/cli/index.ts record examples/counter.json --offline --platform ios --out .local/recorded.json
```

逐行输入 `tap reset`、`check count 0`、`tap add`、`save`。录制从原版启动，保留模板中的平台映射和最终预期。录制路径不存在时先创建父目录。命令模式不会记录直接在手机上按的操作。

```bash
node apps/cli/index.ts compare .local/recorded.json --offline --platform ios
```

## 看懂结果

- 源码 CLI 默认在 .local/runs 下创建独立目录，Skill 默认按工作目录隔离到用户主目录。index.html 可直接打开，report.json 用于程序读取，report.md 用于人工审查。trace.json 保留每轮步骤、读数和耗时。设备模式尝试保存终态截图。--video 和 --logs 显式开启后额外保存录屏及最多 200 行会话日志。
- compare 最少 3 轮、最多 10 轮，每个版本执行相同次数。当前支持两套并存、应用标识不同的构建。默认启动应用并执行用例中指定的起点恢复，不自动卸载或清除数据。相同包名的两次独立安装应使用 replay 分开测试，当前不会自动判定跨安装结果。
- 仅当原版每轮都观察到 bug、候选每轮都满足 expected、证据完整且环境类型一致，才返回通过。两次终值读取不一致、控件缺失、动作失败、缺少要求的附件时返回无法判定。稳定第三值会被归为其他异常。
- 退出码 0 表示指定检查通过，1 表示观察到业务不符或未能验证修复，2 表示参数、工具、环境或证据问题。单版 replay 检测到已知错误时也返回 1，不能单独推断修复是否生效。

**注意**　原始日志、截图和 HTML 可能含敏感内容。不要在私人或生产账号操作。日志抓取在部分 Apple 真机上可能重启或终止应用。录屏、日志及控件能力均以当前设备实测为准。中断操作后检查是否有未释放的测试会话。
