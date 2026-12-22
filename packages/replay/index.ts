import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  assert,
  caseId,
  errorText,
  mappingFor,
  type Action,
  type Mapping,
  type Flow,
  type Platform,
  type Run,
  type Report,
  type Trace,
  type Variant,
} from '../core/index.ts'
import { capture, type Driver } from '../device/index.ts'

export async function execute(d: Driver, m: Mapping, a: Action, trace: Trace[]) {
  const t: Trace = {
    step: trace.length + 1,
    op: a.op,
    target: 'target' in a ? a.target : undefined,
    time: new Date().toISOString(),
    ms: 0,
  }
  trace.push(t)
  const start = performance.now()
  try {
    if ('target' in a) assert(Object.hasOwn(m.controls, a.target), '找不到控件映射')
    switch (a.op) {
      case 'tap':
        return await d.tap(m.controls[a.target])
      case 'input':
        return await d.input(m.controls[a.target], a.value)
      case 'scroll':
        return await d.scroll(a.direction)
      case 'back':
        return await d.back(m)
      case 'check':
        t.actual = await d.read(m.controls[a.target])
        assert(t.actual === a.value, '前置检查不匹配')
    }
  } catch (e) {
    t.error = errorText(e)
    throw e
  } finally {
    t.ms = Math.round(performance.now() - start)
  }
}
type Options = { dir: string; offline: boolean; video: boolean; logs: boolean; quiet?: boolean }
async function one(
  d: Driver,
  flow: Flow,
  platform: Platform,
  variant: Variant,
  round: number,
  options: Options,
) {
  const row: Run = { platform, variant, round, outcome: 'blocked', trace: [], artifacts: [] }
  const name = [platform, variant, round].join('-')
  const dir = join(options.dir, name)
  const m = mappingFor(flow, platform)
  let media
  mkdirSync(dir, { recursive: true })
  try {
    const app = variant === 'original' ? m.app : m.candidate
    assert(app, '缺少候选应用标识')
    row.app = app
    await d.open(app, variant)
    row.environment = options.offline ? 'model' : d.environment
    media = await capture(d, dir, options.video, options.logs)
    for (const a of flow.steps) await execute(d, m, a, row.trace)
    const start = performance.now()
    const target = flow.result.target
    const t: Trace = {
      step: row.trace.length + 1,
      op: 'result',
      target,
      time: new Date().toISOString(),
      ms: 0,
    }
    row.trace.push(t)
    t.actual = await d.read(m.controls[target])
    if (!options.offline) {
      const again = await d.read(m.controls[target])
      assert(again === t.actual, '连续两次读取的终值不同')
    }
    t.ms = Math.round(performance.now() - start)
    row.actual = t.actual
    row.outcome =
      t.actual === flow.result.expected
        ? 'expected'
        : t.actual === flow.result.bug
          ? 'bug'
          : 'other'
  } catch (e) {
    row.error = errorText(e)
    const t = row.trace.at(-1)
    if (t && !t.error) t.error = row.error
  } finally {
    if (media) {
      if (!options.offline) {
        try {
          await d.screenshot(join(dir, 'end.png'))
          media.files.push('end.png')
        } catch (e) {
          media.errors.push('截图 · ' + errorText(e))
        }
      }
      await media.finish()
      for (const file of media.files) {
        if (existsSync(join(dir, file))) row.artifacts.push(name + '/' + file)
        else media.errors.push('文件缺失 ' + file)
      }
      if (media.errors.length) {
        row.outcome = 'blocked'
        row.error = [row.error, ...media.errors].filter(Boolean).join(' / ')
      }
    }
    writeFileSync(join(dir, 'trace.json'), JSON.stringify(row, null, 2))
  }
  return row
}
export async function runFlow(
  flow: Flow,
  selected: Platform[],
  variants: Variant[],
  rounds: number,
  make: (p: Platform) => Driver,
  options: Options,
) {
  assert(Number.isInteger(rounds) && rounds > 0 && rounds <= 10, '次数范围 1–10')
  const report: Report = {
    name: flow.name,
    source: options.offline ? 'offline' : 'device',
    createdAt: new Date().toISOString(),
    caseId: caseId(flow),
    result: flow.result,
    runs: [],
  }
  for (const p of selected) {
    const m = mappingFor(flow, p)
    if (variants.length === 2)
      assert(m.candidate && m.candidate !== m.app, '双版本比较需要两个独立的应用标识')
    const driver = make(p)
    try {
      for (const variant of variants)
        for (let r = 1; r <= rounds; r++) {
          const row = await one(driver, flow, p, variant, r, options)
          report.runs.push(row)
          if (!options.quiet)
            console.log(p, variant, r, row.outcome, row.actual ?? '-', row.error ?? '')
        }
    } finally {
      try {
        await driver.close()
      } catch (e) {
        const last = report.runs.at(-1)
        if (!last || last.platform !== p) throw e
        last.error = [last.error, '关闭设备会话失败 ' + errorText(e)].filter(Boolean).join(' / ')
        last.outcome = 'blocked'
        writeFileSync(
          join(options.dir, [p, last.variant, last.round].join('-'), 'trace.json'),
          JSON.stringify(last, null, 2),
        )
      }
    }
  }
  return report
}
export function verdict(runs: Run[]) {
  if (
    new Set(runs.map((r) => r.environment)).size !== 1 ||
    !runs.length ||
    runs.some((r) => r.outcome === 'blocked')
  )
    return '无法判定'
  const original = runs.filter((r) => r.variant === 'original')
  const candidate = runs.filter((r) => r.variant === 'candidate')
  if (!original.length || !candidate.length) return '单版观察'
  if (new Set(runs.map((r) => r.platform)).size !== 1 || original[0].app === candidate[0].app)
    return '无法判定'
  if (original.length !== candidate.length || original.length < 3) return '轮次不足'
  if ([original, candidate].some((group) => new Set(group.map((r) => r.actual)).size !== 1))
    return '结果不稳定'
  if (original[0].outcome !== 'bug') return '原版未复现'
  return { expected: '验证通过', bug: '缺陷仍在', other: '其他异常', blocked: '无法判定' }[
    candidate[0].outcome
  ]
}
