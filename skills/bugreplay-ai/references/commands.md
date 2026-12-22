# 操作手册

下列命令均在安装目录内的 `scripts/bugreplay.mjs` 后传入，附加 `--json`。将尖括号参数替换为已确认的值。运行目录默认是 `~/.bugreplay/projects/<当前目录哈希>/runs/`。可用 `--output-dir <可写目录>` 指定回放和截图输出位置，每次在其中创建独立子目录。不要把结果写入 Skill 安装目录。

## 设备与环境

- `doctor [--platform <平台>]` 检查工具和示例，无需启动应用。`devices --platform <平台>` 查询可用设备。空列表与命令失败要分开报告。
- 三端设备操作都依赖 agent-device CLI，开发验证版本为 0.22.5。android 需要 adb，ios 需要 macOS、Xcode 和 simctl，ohos 需要 hdc 和兼容的 @agent-device/harmonyos 插件。设备授权、开发者设置和应用安装须另行就绪。
- 给设备命令传入 `--platform <平台> --device <设备ID>`。应用检查另加 `--app <应用标识>`。可用 `capabilities`、`snapshot`、`screenshot` 或 `swipe x1 y1 x2 y2`。这些命令各自启动独立会话，不能拼成连续手势录制。

## 录制与回放

参考安装目录中的 [计数器用例](../assets/counter.json)。v1 模板指定每个平台的 app、可选 candidate 和 controls。id、label、text 选择器必须唯一匹配。Android 的 :id/ 前缀会补上当前包名。iOS 返回需要 back 控件。result.target 对应终值控件，bug 和 expected 是不同的字符串。

- `record <模板.json> --out <新文件.json>` 加设备参数。只录制用户明确指定的受控步骤。通过标准输入逐行传入操作，最后发送 save 或 cancel。文件不会覆盖。支持 tap、check、input、scroll、back，最多 100 步。input 会保留明文。
- `replay <用例.json> --variant original --rounds 1` 加设备参数。可切换为 candidate，轮次 1 至 10。
- `compare <用例.json> --rounds 3` 加设备参数。要求两个应用标识不同且同时安装在同一设备，轮次 3 至 10。同包名只能分别做单版观察。
- 仅对随包计数器或基于它的用例使用 `--offline --platform ios` 代替设备参数。离线支持 reset、add、count。三端离线比较用 `--offline --all`。录制示例的输入如下。

```text
tap reset
check count 0
tap add
save
```

## 返回值

标准输出是单个 JSON 对象。schemaVersion 为 1。退出码 0 表示命令成功，录制需再检查 data.saved。退出码 1 表示未符合验收条件，2 表示输入错误、环境缺失或执行受阻。检查 error、data.results[].firstFailure 或分平台的工具状态。compare 要求原版稳定命中 bug 且候选版稳定达到 expected。data.reports 提供 html、markdown、json 三种路径，data.results[].observations 提供逐轮读数。不要把退出码 1 直接判为执行失败。
