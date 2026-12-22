#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assert,
  errorText,
  readFlow,
  platforms,
  platformOf,
  type Platform,
  type Variant,
} from '../../packages/core/index.ts'
import {
  NativeDriver,
  CounterDriver,
  listDevices,
  withSession,
} from '../../packages/device/index.ts'
import { record } from '../../packages/recorder/index.ts'
import { runFlow, verdict } from '../../packages/replay/index.ts'
import { saveReport } from '../../packages/report/index.ts'

const help = `BugReplay AI · v0.1
  demo                                  离线演示，三组模拟数据，各执行 3 + 3 次
  devices [--platform ios]              列出设备及 ID
  record [模板.json] --out 文件.json      交互录制受控操作
  replay 用例.json --variant original   单版本回放
  compare 用例.json                      原版及候选各 3 次
  snapshot | screenshot | capabilities  指定 --app 应用标识
  swipe x1 y1 x2 y2                     指定 --app 应用标识

选项  --platform android|ios|ohos --device ID
      --offline 仅模拟计数器，不接触设备
      --all 使用三端，设备 ID 来自 BR_ANDROID_DEVICE / BR_IOS_DEVICE / BR_OHOS_DEVICE
      --show 在 macOS 上打开本地报告
      --video --logs 附加录屏或应用日志（仅设备回放）
      --rounds 1..10   --variant original|candidate
真实设备操作会重新启动指定应用，结束时关闭。请只使用授权的测试设备和可信用例。`
const str = { type: 'string' } as const,
  bool = { type: 'boolean' } as const
const sample = fileURLToPath(new URL('../../examples/counter.json', import.meta.url))
async function main() {
  const {
    values: v,
    positionals: [cmd, ...rest],
  } = parseArgs({
    allowPositionals: true,
    options: {
      platform: str,
      device: str,
      app: str,
      out: str,
      variant: str,
      rounds: str,
      offline: bool,
      all: bool,
      video: bool,
      logs: bool,
      help: bool,
      show: bool,
    },
  })
  if (!cmd || v.help || cmd === 'help') {
    console.log(help)
    return
  }
  const demo = cmd === 'demo'
  assert(!v.variant || cmd === 'replay', '只有 replay 可指定 --variant')
  assert(
    !(v.logs || v.video) || cmd === 'compare' || cmd === 'replay',
    '--logs 和 --video 只适用于设备回放',
  )
  assert(!v.out || cmd === 'record', '--out 只用于保存录制的用例')
  assert(!v.offline || !v.device, '离线模式不接受设备 ID')
  const offline = demo || !!v.offline
  assert(!v.all || (!v.device && !v.platform), '--all 不接受单端设备参数')
  const selected: Platform[] =
    demo || v.all || (!v.platform && cmd === 'devices')
      ? [...platforms]
      : [platformOf(v.platform ?? '')]
  const p = selected[0]
  if (cmd === 'devices') {
    assert(!v.offline, 'devices 只查询实际设备')
    for (const platform of selected) {
      try {
        const devices = await listDevices(platform)
        if (!devices.length) console.log(platform, '未发现设备')
        for (const d of devices)
          console.log(platform, d.name, d.osVersion ?? '', d.kind, d.id, d.booted ? '运行中' : '')
      } catch (e) {
        console.error(platform, errorText(e))
        process.exitCode = 2
      }
    }
    return
  }
  const deviceId = (s: Platform) =>
    v.device || process.env['BR_' + s.toUpperCase() + '_DEVICE'] || ''
  const make = (s: Platform) => (offline ? new CounterDriver() : new NativeDriver(s, deviceId(s)))
  const newDir = () => {
    const root = resolve('.local', 'runs')
    mkdirSync(root, { recursive: true, mode: 0o700 })
    return mkdtempSync(join(root, new Date().toISOString().replace(/[:.]/g, '-') + '-'))
  }
  if (['snapshot', 'screenshot', 'capabilities', 'swipe'].includes(cmd)) {
    assert(!offline && v.app && selected.length === 1, '请指定单个设备及 --app')
    const app = v.app
    const d = new NativeDriver(p, deviceId(p))
    await withSession(d, async () => {
      await d.open(app)
      if (cmd === 'screenshot') {
        const path = join(newDir(), 'screen.png')
        await d.screenshot(path)
        console.log(path)
      } else if (cmd === 'swipe') await d.swipe(rest)
      else
        console.log(
          JSON.stringify(cmd === 'snapshot' ? await d.snapshot() : await d.capabilities(), null, 2),
        )
    })
    return
  }
  assert(['record', 'replay', 'compare', 'demo'].includes(cmd), help)
  assert(rest.length <= 1 && (!demo || !rest.length), '请只提供一个用例文件，demo 无需文件')
  assert(demo || cmd === 'record' || rest.length === 1, '请指定要回放的 JSON 用例')
  assert(!demo || (!v.platform && !v.device && !v.variant), 'demo 仅运行三端离线模型')
  const flow = readFlow(rest[0] ?? sample)
  if (cmd === 'record') {
    assert(selected.length === 1 && v.out, '录制需要单一平台及 --out 文件路径')
    return record(make(p), flow, p, v.out)
  }
  assert(!offline || (!v.logs && !v.video), '模拟环境不采集录屏或日志')
  const compare = cmd !== 'replay'
  const variant = v.variant ?? 'original'
  assert(variant === 'original' || variant === 'candidate', '--variant 需为 original 或 candidate')
  const variants: Variant[] = compare ? ['original', 'candidate'] : [variant]
  const rounds = Number(v.rounds ?? (compare ? 3 : 1))
  if (compare) assert(rounds >= 3, '双版本验证至少三轮')
  for (const platform of selected) {
    const m = flow.platforms[platform]
    assert(m, '缺少映射 ' + platform)
    if (variant === 'candidate') assert(m.candidate, '缺少候选应用标识')
    if (compare) assert(m.candidate && m.candidate !== m.app, '比较需要独立候选包')
    if (!offline) assert(deviceId(platform), '缺少 ' + platform + ' 设备 ID，请先运行 devices')
  }
  const dir = newDir()
  console.log(offline ? '离线模型 · 无设备数据' : '设备运行', dir)
  const report = await runFlow(flow, selected, variants, rounds, make, {
    dir,
    offline,
    logs: !!v.logs,
    video: !!v.video,
  })
  saveReport(report, dir)
  for (const platform of selected) {
    const runs = report.runs.filter((r) => r.platform === platform)
    const result = verdict(runs)
    console.log(platform, result)
    if (runs.some((r) => r.outcome === 'blocked')) process.exitCode = 2
    else if (compare ? result !== '验证通过' : runs.some((r) => r.outcome !== 'expected'))
      process.exitCode ||= 1
  }
  const page = join(dir, 'index.html')
  console.log('报告', page)
  if (v.show && process.platform === 'darwin') execFileSync('/usr/bin/open', [page])
}
main().catch((e) => {
  console.error('BugReplay ·', errorText(e))
  process.exitCode = 2
})
