# 架构与边界

入口为 apps/cli，采用 pnpm workspace 和 Node.js 原生 TypeScript 执行。核心流程不需要服务端。

| 位置 | 职责 |
| --- | --- |
| packages/core | v1 用例结构、映射和参数检查、用例摘要 |
| packages/device | 通过参数数组调用 agent-device，隔离会话、读取控件、管理证据。CounterDriver 提供独立内存计数器 |
| packages/adapter-android | serial 选择与 Android 包名前缀映射 |
| packages/adapter-ios | UDID 选择，返回动作依赖明确的导航控件 |
| packages/adapter-ohos | 将 ohos 路由到 harmonyos 插件，通过 HDC 序列号绑定 |
| packages/recorder | 逐行接收动作并实际执行，成功后才能写入 JSON |
| packages/replay | 重启应用、检查起点、重放动作、读取终值、分组判定 |
| packages/report | 生成本地 HTML、JSON、Markdown，HTML 详情无需外部脚本 |

执行器对每个平台单独持有会话，每次点击都重新取控件树，拒绝截断树、歧义目标和明确的前台应用偏差。每轮都在同一进程中复用固定用例。设备模式连续读取两次终态，检查简单稳定性。此策略只适用于已稳定的页面，不能证明异步错误永不发生。

平台驱动借助 [agent-device](https://agent-device.dev/docs/introduction)。[已知限制](https://agent-device.dev/docs/known-limitations) 包括鸿蒙的部分 Web 或自绘页面缺少可访问节点。当前不提供坐标自动降级。独立 swipe 命令允许用户在测试应用中手动验证四个非负坐标，不会把坐标写入跨端用例。

原型对运行环境的核对只包含设备绑定、应用信息、起点检查和环境类型。应用构建来源、语言、系统设置、网络及测试数据仍需实验者预先固定。报告中的用例摘要用于核对用例内容，不证明安装包身份。
