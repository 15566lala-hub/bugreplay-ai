import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assert,
  validateApp,
  errorText,
  type Platform,
  type Variant,
  type Mapping,
} from '../core/index.ts'
import android from '../adapter-android/index.ts'
import ios from '../adapter-ios/index.ts'
import ohos from '../adapter-ohos/index.ts'

const configs = { android, ios, ohos }
const invoke = promisify(execFile)
type DeviceInfo = {
  platform: string
  appleOs?: string
  name: string
  id: string
  kind: string
  booted?: boolean
  osVersion?: string
}
type NodeInfo = {
  identifier?: string
  label?: string
  value?: string
  ref?: string
  hidden?: boolean
  textClipped?: boolean
  enabled?: boolean
}
type Data = {
  entries?: unknown[]
  nodes?: NodeInfo[]
  devices?: DeviceInfo[]
  appBundleId?: string
  truncated?: boolean
  warnings?: unknown[]
  id?: string
  kind?: string
}
async function agent(args: string[]): Promise<Data> {
  let output: string
  try {
    const result = await invoke('agent-device', [...args, '--json'], {
      maxBuffer: 16 * 1024 * 1024,
      timeout: 150000,
    })
    output = result.stdout
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: string }
    if (e.code === 'ENOENT') throw new Error('未找到 agent-device，请安装后再连接设备')
    output = e.stdout?.trim() || e.stderr?.trim() || ''
  }
  let response
  try {
    response = JSON.parse(output)
  } catch {
    throw new Error(args[0] + ' 未返回有效 JSON，请检查设备授权、插件和超时')
  }
  assert(
    response.success === true,
    response.error?.details?.reason ||
      response.error?.code ||
      response.error?.message ||
      '设备操作失败',
  )
  return response.data ?? {}
}
export async function listDevices(p: Platform) {
  const cfg = configs[p]
  const { devices } = await agent(['devices', '--platform', cfg.platform])
  assert(Array.isArray(devices), '无法识别设备列表')
  return devices.filter((d) => d.platform === cfg.platform && (!d.appleOs || d.appleOs === 'ios'))
}
export interface Driver {
  environment?: string
  open(app: string, variant: Variant): Promise<void>
  close(): Promise<void>
  read(selector: string): Promise<string>
  tap(selector: string): Promise<void>
  input(selector: string, value: string): Promise<void>
  scroll(direction: string): Promise<void>
  back(mapping: Mapping): Promise<void>
  snapshot(): Promise<Data>
  screenshot(path: string): Promise<void>
  startRecording(path: string): Promise<void>
  stopRecording(): Promise<void>
  startLogs(): Promise<void>
  collectLogs(path: string): Promise<void>
}
export class NativeDriver implements Driver {
  platform: Platform
  id: string
  environment = 'device'
  app = ''
  session = 'br-' + randomUUID()
  opened = false
  private hasLogHistory = false
  constructor(p: Platform, id: string) {
    assert(!!id && !id.startsWith('-'), '请通过 --device 指定 devices 列出的设备 ID')
    this.platform = p
    this.id = id
  }
  async run(...args: string[]) {
    return agent([...args, '--session', this.session])
  }
  async open(app: string) {
    // The log cursor belongs to the session, even across app relaunches.
    if (this.hasLogHistory) {
      await this.close()
      this.session = 'br-' + randomUUID()
      this.hasLogHistory = false
    }
    const cfg = configs[this.platform]
    const info = await this.run(
      'open',
      validateApp(app),
      '--platform',
      cfg.platform,
      cfg.select,
      this.id,
      '--no-snapshot',
      '--relaunch',
    )
    this.opened = true
    this.environment = info.kind ?? 'device'
    this.app = app
    assert(info.id === this.id, '实际设备与选择不符')
    assert(!info.appBundleId || info.appBundleId === app, '应用启动不匹配')
    assert(!info.warnings?.length, '启动存在警告，请检查应用及前台状态')
  }
  async close() {
    if (this.opened) {
      await this.run('close')
      this.opened = false
    }
  }
  async capabilities() {
    return this.run('capabilities')
  }
  async snapshot() {
    const data = await this.run('snapshot', '--force-full')
    assert(!data.appBundleId || data.appBundleId === this.app, '当前应用与目标不同')
    assert(data.nodes?.length && !data.truncated, '控件树为空或不完整')
    return data
  }
  async resolve(selector: string) {
    const parts = /^(id|label|text)="([^"]+)"$/.exec(selector)
    assert(parts, '无效控件选择器')
    const [, key, raw] = parts
    const wanted = key === 'id' ? configs[this.platform].id(this.app, raw) : raw
    const { nodes } = await this.snapshot()
    const matches = nodes!.filter(
      (n) =>
        !n.hidden &&
        (key === 'id' ? n.identifier : key === 'label' ? n.label : n.label || n.value) === wanted,
    )
    assert(matches.length === 1, '控件命中数量 ' + matches.length + '，需要唯一目标')
    assert(!matches[0].textClipped, '控件文本被截断')
    return matches[0]
  }
  async read(selector: string) {
    const n = await this.resolve(selector)
    const value = n.value === '' ? n.label : (n.value ?? n.label)
    assert(value !== undefined && value !== null, '无法读取目标值')
    return String(value)
  }
  async ref(selector: string) {
    const n = await this.resolve(selector)
    assert(n.ref && n.enabled !== false, '控件不可操作')
    return '@' + n.ref
  }
  async tap(selector: string) {
    await this.run('press', await this.ref(selector), '--settle')
  }
  async input(selector: string, value: string) {
    await this.run('fill', await this.ref(selector), value, '--settle')
  }
  async scroll(direction: string) {
    await this.run('scroll', direction, '--settle')
  }
  async swipe(points: string[]) {
    assert(
      points.length === 4 && points.every((v) => /^\d{1,5}$/.test(v)),
      'swipe 需要 4 个非负整数坐标',
    )
    await this.run('swipe', ...points, '--settle')
  }
  async back(m: Mapping) {
    if (m.controls.back) return this.tap(m.controls.back)
    const command = configs[this.platform].back
    assert(command, 'iOS 返回操作需要在 controls.back 配置导航控件')
    await this.run(...command)
  }
  async screenshot(path: string) {
    await this.run('screenshot', path)
  }
  async startRecording(path: string) {
    await this.run('record', 'start', path, '--hide-touches')
  }
  async stopRecording() {
    await this.run('record', 'stop', '--hide-touches')
  }
  async startLogs() {
    this.hasLogHistory = true
    await this.run('logs', 'start')
  }
  async collectLogs(path: string) {
    try {
      const data = await this.run('logs', 'read', '200')
      assert(Array.isArray(data.entries), '日志输出格式错误')
      writeFileSync(
        path,
        JSON.stringify({ app: this.app, entries: data.entries, limit: 200 }, null, 2),
      )
    } finally {
      await this.run('logs', 'stop')
    }
  }
}

// Synthetic controls have their own state and never inspect the case's expected values.
export class CounterDriver implements Driver {
  count = 0
  increment = 1
  async open(_app: string, variant: Variant) {
    this.count = 0
    this.increment = variant === 'original' ? 2 : 1
  }
  async close() {}
  async read(s: string) {
    assert(['id="counter"', 'id=":id/counter"'].includes(s), '离线样例缺少结果控件')
    return String(this.count)
  }
  async tap(s: string) {
    if (['label="Reset"', 'id="reset"'].includes(s)) this.count = 0
    else if (['id="add"', 'label="Add one"'].includes(s)) this.count += this.increment
    else throw new Error('离线样例没有此按钮')
  }
  async snapshot(): Promise<Data> {
    return { nodes: [{ identifier: 'counter', label: String(this.count) }] }
  }
  unsupported(): never {
    throw new Error('离线计数器不支持此操作')
  }
  async input() {
    this.unsupported()
  }
  async scroll() {
    this.unsupported()
  }
  async back() {
    this.unsupported()
  }
  async screenshot() {
    this.unsupported()
  }
  async startRecording() {
    this.unsupported()
  }
  async stopRecording() {
    this.unsupported()
  }
  async startLogs() {
    this.unsupported()
  }
  async collectLogs() {
    this.unsupported()
  }
}
export async function withSession<T>(driver: Driver, task: () => Promise<T>) {
  try {
    return await task()
  } finally {
    await driver.close()
  }
}

export async function capture(driver: Driver, dir: string, video: boolean, logs: boolean) {
  const errors: string[] = []
  const files: string[] = []
  async function attempt(name: string, fn: () => Promise<void>) {
    try {
      await fn()
      return true
    } catch (e) {
      errors.push(name + ' · ' + errorText(e))
      return false
    }
  }
  const recording =
    video && (await attempt('录屏启动', () => driver.startRecording(join(dir, 'screen.mp4'))))
  const streaming = logs && (await attempt('日志启动', () => driver.startLogs()))
  return {
    files,
    errors,
    async finish() {
      if (recording && (await attempt('录屏保存', () => driver.stopRecording())))
        files.push('screen.mp4')
      if (
        streaming &&
        (await attempt('日志保存', () => driver.collectLogs(join(dir, 'logs.json'))))
      )
        files.push('logs.json')
    },
  }
}
