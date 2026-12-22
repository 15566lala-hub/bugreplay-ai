#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { doctor } from './doctor.ts'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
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

declare const __SKILL_VERSION__: string
const bundled = typeof __SKILL_VERSION__ !== 'undefined'
const version =
  typeof __SKILL_VERSION__ !== 'undefined'
    ? __SKILL_VERSION__
    : JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
const json = process.argv.slice(2).includes('--json')
let command = process.argv[2]?.startsWith('-') ? 'help' : (process.argv[2] ?? 'help')
function log(...args: unknown[]) {
  if (!json) console.log(...args)
}
function finish(data: unknown, status = 'ok', exitCode = 0, error?: string) {
  process.exitCode = exitCode
  if (json)
    console.log(
      JSON.stringify({
        schemaVersion: 1,
        version,
        command,
        success: exitCode === 0,
        status,
        exitCode,
        data,
        error: error ?? null,
      }),
    )
  else if (error) console.error('BugReplay ·', error)
}

const help = `BugReplay AI · v${version}
  doctor [--platform ios]               检查工具，不连接设备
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
      --json 输出结构化结果   --output-dir 指定报告或截图目录
      --show 在 macOS 上打开本地报告
      --video --logs 附加录屏或应用日志（仅设备回放）
      --rounds 1..10   --variant original|candidate
真实设备操作会重新启动指定应用，结束时关闭。请只使用授权的测试设备和可信用例。`
const str = { type: 'string' } as const,
  bool = { type: 'boolean' } as const
const sample = fileURLToPath(
  new URL(
    typeof __SKILL_VERSION__ !== 'undefined'
      ? '../assets/counter.json'
      : '../../examples/counter.json',
    import.meta.url,
  ),
)
async function main() {
  const {
    values: v,
    positionals: [cmd, ...rest],
  } = parseArgs({
    allowPositionals: true,
    options: {
      json: bool,
      'output-dir': str,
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
    command = 'help'
    log(help)
    return finish({ help })
  }
  command = cmd
  const demo = cmd === 'demo'
  const actions = ['snapshot', 'screenshot', 'capabilities', 'swipe']
  assert(
    [...actions, 'record', 'replay', 'compare', 'demo', 'doctor', 'devices'].includes(cmd),
    '未知命令，请运行 help',
  )
  assert(
    !v.offline || ['record', 'replay', 'compare', 'demo'].includes(cmd),
    '该命令不支持离线模式',
  )
  assert(!v.app || actions.includes(cmd), '该命令不接受 --app')
  assert(!v.rounds || ['compare', 'replay'].includes(cmd), '仅 compare 或 replay 可指定 --rounds')
  assert(
    !v['output-dir'] || ['demo', 'compare', 'replay', 'screenshot'].includes(cmd),
    '请在回放或截图时指定 --output-dir',
  )
  if (actions.includes(cmd) || cmd === 'devices' || cmd === 'doctor')
    assert(rest.length === (cmd === 'swipe' ? 4 : 0), '请检查位置参数')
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
    demo || v.all || (!v.platform && ['devices', 'doctor'].includes(cmd))
      ? [...platforms]
      : [platformOf(v.platform ?? '')]
  const p = selected[0]
  if (cmd === 'doctor') {
    readFlow(sample)
    const data = await doctor(selected)
    const ready = data.platforms.every((item) => item.toolsAvailable)
    log(JSON.stringify(data, null, 2))
    return finish(
      { ...data, offlineSample: true },
      ready ? 'tools_available' : 'partial',
      ready ? 0 : 2,
    )
  }
  if (cmd === 'devices') {
    const results = []
    for (const platform of selected) {
      try {
        const devices = await listDevices(platform)
        results.push({ platform, devices })
        if (!devices.length) log(platform, '未发现设备')
        for (const d of devices)
          log(platform, d.name, d.osVersion ?? '', d.kind, d.id, d.booted ? '运行中' : '')
      } catch (e) {
        results.push({ platform, error: errorText(e) })
        if (!json) console.error(platform, errorText(e))
      }
    }
    const failed = results.some((item) => 'error' in item)
    return finish(results, failed ? 'partial' : 'ok', failed ? 2 : 0)
  }
  const deviceId = (s: Platform) =>
    v.device || process.env['BR_' + s.toUpperCase() + '_DEVICE'] || ''
  const make = (s: Platform) => (offline ? new CounterDriver() : new NativeDriver(s, deviceId(s)))
  const newDir = () => {
    const project = createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12)
    const root = resolve(
      v['output-dir'] ??
        (bundled
          ? join(homedir(), '.bugreplay', 'projects', project, 'runs')
          : join('.local', 'runs')),
    )
    mkdirSync(root, { recursive: true, mode: 0o700 })
    return mkdtempSync(join(root, new Date().toISOString().replace(/[:.]/g, '-') + '-'))
  }
  if (actions.includes(cmd)) {
    assert(!offline && v.app && selected.length === 1, '请指定单个设备及 --app')
    const app = v.app
    const d = new NativeDriver(p, deviceId(p))
    const data = await withSession(d, async () => {
      await d.open(app)
      if (cmd === 'screenshot') {
        const path = join(newDir(), 'screen.png')
        await d.screenshot(path)
        log(path)
        return { path }
      }
      if (cmd === 'swipe') {
        await d.swipe(rest)
        return { swiped: true }
      }
      const result = cmd === 'snapshot' ? await d.snapshot() : await d.capabilities()
      log(JSON.stringify(result, null, 2))
      return result
    })
    return finish(data)
  }
  assert(rest.length <= 1 && (!demo || !rest.length), '请只提供一个用例文件，demo 无需文件')
  assert(demo || cmd === 'record' || rest.length === 1, '请指定要回放的 JSON 用例')
  assert(!demo || (!v.platform && !v.device && !v.variant), 'demo 仅运行三端离线模型')
  const flow = readFlow(rest[0] ?? sample)
  if (cmd === 'record') {
    assert(selected.length === 1 && v.out, '录制需要单一平台及 --out 文件路径')
    assert(!json || !process.stdin.isTTY, 'record --json 需要从管道输入操作和 save')
    const recorded = await record(make(p), flow, p, v.out, json)
    return finish(recorded, recorded.saved ? 'saved' : 'cancelled')
  }
  assert(!offline || (!v.logs && !v.video), '模拟环境不采集录屏或日志')
  const compare = cmd !== 'replay'
  const variant = v.variant ?? 'original'
  assert(variant === 'original' || variant === 'candidate', '--variant 需为 original 或 candidate')
  const variants: Variant[] = compare ? ['original', 'candidate'] : [variant]
  const rounds = Number(v.rounds ?? (compare ? 3 : 1))
  assert(Number.isInteger(rounds) && rounds > 0 && rounds <= 10, '次数范围 1–10')
  if (compare) assert(rounds >= 3, '双版本验证至少三轮')
  for (const platform of selected) {
    const m = flow.platforms[platform]
    assert(m, '缺少映射 ' + platform)
    if (variant === 'candidate') assert(m.candidate, '缺少候选应用标识')
    if (compare) assert(m.candidate && m.candidate !== m.app, '比较需要独立候选包')
    if (!offline) assert(deviceId(platform), '缺少 ' + platform + ' 设备 ID，请先运行 devices')
  }
  const dir = newDir()
  log(offline ? '离线模型 · 无设备数据' : '设备运行', dir)
  const report = await runFlow(flow, selected, variants, rounds, make, {
    dir,
    offline,
    quiet: json,
    logs: !!v.logs,
    video: !!v.video,
  })
  saveReport(report, dir)
  const results = selected.map((platform) => {
    const runs = report.runs.filter((r) => r.platform === platform)
    const result = verdict(runs)
    log(platform, result)
    const blocked = result === '无法判定'
    const passed = compare ? result === '验证通过' : runs.every((r) => r.outcome === 'expected')
    const failure = runs.find((r) => r.error)
    const steps = failure?.trace.find((t) => t.error)
    const observations = runs.map(({ variant, round, outcome, actual }) => ({
      variant,
      round,
      outcome,
      actual,
    }))
    return {
      platform,
      environment: runs[0]?.environment,
      verdict: result,
      status: blocked ? 'blocked' : passed ? 'passed' : 'mismatch',
      observations,
      firstFailure: failure && {
        variant: failure.variant,
        round: failure.round,
        step: steps?.step,
        error: failure.error,
      },
    }
  })
  const exitCode = results.some((r) => r.status === 'blocked')
    ? 2
    : results.some((r) => r.status === 'mismatch')
      ? 1
      : 0
  const page = join(dir, 'index.html')
  log('报告', page)
  if (v.show && process.platform === 'darwin') execFileSync('/usr/bin/open', [page])
  return finish(
    {
      source: report.source,
      caseId: report.caseId,
      criteria: report.result,
      total: report.runs.length,
      results,
      reports: { html: page, markdown: join(dir, 'report.md'), json: join(dir, 'report.json') },
    },
    ['passed', 'mismatch', 'blocked'][exitCode],
    exitCode,
  )
}
main().catch((e) => {
  finish(null, 'error', 2, errorText(e))
})
