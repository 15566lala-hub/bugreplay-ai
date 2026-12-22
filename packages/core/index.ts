import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const platforms = ['android', 'ios', 'ohos'] as const
export type Platform = (typeof platforms)[number]
export type Variant = 'original' | 'candidate'
export type Mapping = { app: string; candidate?: string; controls: Record<string, string> }
export type Action =
  | { op: 'tap'; target: string }
  | { op: 'input'; target: string; value: string }
  | { op: 'check'; target: string; value: string }
  | { op: 'scroll'; direction: 'up' | 'down' | 'left' | 'right' }
  | { op: 'back' }
export type Flow = {
  version: 1
  name: string
  platforms: Partial<Record<Platform, Mapping>>
  steps: Action[]
  result: { target: string; expected: string; bug: string }
}
export type Outcome = 'expected' | 'bug' | 'other' | 'blocked'
export type Trace = {
  step: number
  op: string
  target?: string
  ms: number
  time: string
  actual?: string
  error?: string
}
export type Run = {
  platform: Platform
  environment?: string
  app?: string
  variant: Variant
  round: number
  outcome: Outcome
  trace: Trace[]
  error?: string
  actual?: string
  artifacts: string[]
}
export type Report = {
  name: string
  source: 'offline' | 'device'
  caseId: string
  createdAt: string
  result: Flow['result']
  runs: Run[]
}

export function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
export function platformOf(raw: string): Platform {
  assert(
    platforms.some((p) => p === raw),
    '平台必须是 android、ios 或 ohos',
  )
  return raw as Platform
}
export function validateApp(app: string) {
  assert(
    typeof app === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_-]+)+$/.test(app),
    '需要应用包名 / Bundle ID',
  )
  return app
}
export function mappingFor(flow: Flow, p: Platform): Mapping {
  const m = flow.platforms[p]
  assert(m, '缺少平台映射 ' + p)
  return m
}
function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function string(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    Array.from(value).every((c) => c.charCodeAt(0) >= 32)
  )
}
export function validateStep(step: unknown): asserts step is Action {
  assert(plain(step), '步骤必须是对象')
  switch (step.op) {
    case 'scroll':
      assert(
        ['up', 'down', 'left', 'right'].some((d) => d === step.direction),
        '滚动方向无效',
      )
      break
    case 'back':
      break
    case 'check':
    case 'input':
    case 'tap':
      assert(string(step.target), '操作缺少目标')
      if (step.op !== 'tap') assert(string(step.value), '操作缺少值')
      if (step.op === 'input')
        assert(!String(step.value).startsWith('-'), '输入不允许以选项前缀开头')
      break
    default:
      throw new Error('未知操作 ' + String(step.op))
  }
}
export function parseFlow(data: unknown): Flow {
  assert(plain(data) && data.version === 1 && string(data.name), '只接受带名称的 v1 用例')
  const { steps, result, platforms: maps } = data
  assert(
    Array.isArray(steps) && steps.length > 0 && steps.length <= 100,
    '用例需要 1 至 100 个步骤',
  )
  for (const step of steps) validateStep(step)
  assert(
    plain(result) &&
      string(result.target) &&
      string(result.expected) &&
      string(result.bug) &&
      result.expected !== result.bug,
    '必须指定不同的正确值与已知错误值',
  )
  assert(plain(maps) && Object.keys(maps).length > 0, '缺少平台配置')
  for (const [p, m] of Object.entries(maps)) {
    platformOf(p)
    assert(plain(m) && plain(m.controls), '缺少 controls')
    validateApp(m.app as string)
    if (m.candidate !== undefined) validateApp(m.candidate as string)
    for (const [key, selector] of Object.entries(m.controls)) {
      assert(
        /^[a-zA-Z][\w-]*$/.test(key) &&
          string(selector) &&
          /^(id|label|text)="[^"\\|]+"$/.test(selector),
        '非法控件映射 ' + key,
      )
    }
    for (const target of [
      result.target,
      ...steps.filter((s) => 'target' in s).map((s) => s.target),
    ])
      assert(Object.hasOwn(m.controls, target), p + ' 未映射 ' + target)
  }
  return data as Flow
}
export const readFlow = (path: string) => parseFlow(JSON.parse(readFileSync(path, 'utf8')))
export const caseId = (flow: Flow) =>
  createHash('sha256').update(JSON.stringify(flow)).digest('hex')
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
