# BugReplay AI

用一份 JSON 记录操作和预期，在 Android、iOS 和 OHOS 上分别回放，比较修复前后的控件读数，并保留每一轮的证据。

**v0.1 · 本地 CLI 原型**　支持离线演示、交互式命令录制和设备回放，可生成 HTML、Markdown 与 JSON 报告。基础流程无需 API Key。AI 分析、自动修改代码和直接监听手指操作尚未实现。

## 先试一次

在仓库根目录运行，使用 Node.js 22.18+ 或 24+。macOS 用户也可双击 [Demo.command](Demo.command) 打开离线报告。

```bash
pnpm demo
# 没有 pnpm 时也可以直接运行
node apps/cli/index.ts demo
```

这会执行三个平台映射各 6 轮。每轮先重置并确认数值为 0，点击一次加一按钮。原版故意加 2，候选版加 1。打开终端末尾的报告路径，展开任一行查看操作和读数。

**离线模式使用一个内存计数器，未连接设备。** 它能测试映射、回放和判定逻辑，不能证明设备兼容性。要看实际系统 UI，使用下面的 iOS 模拟器演示。

## 在设备上跑

设备模式需要 [agent-device](https://github.com/callstack/agent-device) CLI。开发时验证版本为 0.22.5。OHOS 还需要同版本的 harmonyos 插件和 HDC。仅使用授权的测试设备。命令会启动或重新启动目标应用，并在会话结束时关闭应用。请先核对用例再执行。

仓库提供离线计数器模型和 JSON 模板。原生测试应用与安装包仅用于本地验证，不随仓库分发。连接设备时，请准备自己的测试应用，将模板复制到 `.local`，再按[使用手册](docs/development.md)填写应用标识、控件映射和预期值。

| 平台 | 查询设备 | 已验证范围 |
| --- | --- | --- |
| iOS | `node apps/cli/index.ts devices --platform ios` | iPhone 模拟器上，原版 3/3 次读到错误值 2，候选版 3/3 次读到预期值 1。错误控件 ID 会中止当轮并标记为「无法判定」。实体机未验证 |
| Android | `node apps/cli/index.ts devices --platform android` | 两个独立 APK 在本机完成构建及签名校验。尚未连接设备回放 |
| OHOS | `node apps/cli/index.ts devices --platform ohos` | 已接入 harmonyos 命令路由，未完成 HAP 和设备验证 |

**双版本对比的限制**　`compare` 要求两个版本使用不同的应用标识并同时安装在同一设备上。每版默认执行 3 轮，可用 `--rounds` 指定 3 至 10 轮。同包名构建可分批安装后分别运行 `replay`，当前需人工对比两份报告。

## 自己录一条用例

下例使用离线计数器。录制器读取模板中的平台映射和验收条件，仅保存你逐行输入的操作，不会监听系统触摸。先运行一次 demo 创建 .local 目录。

```bash
node apps/cli/index.ts record examples/counter.json --platform ios --offline --out .local/my-case.json
```

在录制提示下逐行输入以下内容。

```text
tap reset
check count 0
tap add
save
```

```bash
node apps/cli/index.ts compare .local/my-case.json --offline --all
```

想观察失败时，再录一次并在 save 前多输入一次 `tap add`。换一个输出文件名，录制器不会覆盖旧文件。两次点击会让原版显示 4，报告应显示「原版未复现」。

## 进一步使用

- [命令、用例格式和结果判定](docs/development.md)
- [模块职责与三端差异](docs/architecture.md)
- [开发路线和后续验证](docs/roadmap.md)
- [示例用例](examples/counter.json)

## 数据边界

只使用公开案例和独立构造的数据。禁止提交工作项目名称、源码、日志、截图、业务信息、内部地址、签名材料、账号或设备标识。运行报告默认保存在已忽略的 `.local/runs` 目录。用例、报告和三方工具的本机缓存可能保留明文输入或屏幕内容，勿输入密码、令牌或真实个人信息。项目不上传报告，不自动推送 Git。
