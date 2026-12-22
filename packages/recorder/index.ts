import { createInterface } from 'node:readline'
import { writeFileSync } from 'node:fs'
import {
  assert,
  mappingFor,
  validateStep,
  parseFlow,
  type Platform,
  type Action,
  type Flow,
  type Trace,
} from '../core/index.ts'
import { withSession, type Driver } from '../device/index.ts'
import { execute } from '../replay/index.ts'

export async function record(
  driver: Driver,
  template: Flow,
  p: Platform,
  out: string,
  quiet = false,
) {
  const log = (...args: unknown[]) => {
    if (!quiet) console.log(...args)
  }
  const m = mappingFor(template, p)
  const steps: Action[] = []
  const trace: Trace[] = []
  return withSession(driver, async () => {
    await driver.open(m.app, 'original')
    const lines = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY })
    log('可用控件：', Object.keys(m.controls).join(', '))
    log(
      '逐行操作：tap reset / check count 0 / tap add / save。也支持 scroll down、back、input 名称 文本。输入值会原样写入用例。',
    )
    try {
      for await (const raw of lines) {
        const line = raw.trim()
        if (!line) continue
        if (line === 'cancel') return { saved: false }
        if (line === 'save') {
          const flow = parseFlow({ ...template, steps })
          const observed = await driver.read(m.controls[flow.result.target])
          writeFileSync(out, JSON.stringify(flow, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
          log('已保存', out, '终值', observed, '预期', flow.result.expected)
          return { saved: true, out, observed, expected: flow.result.expected, steps: steps.length }
        }
        assert(steps.length < 100, '最多 100 步')
        const [op, target, ...values] = line.split(/\s+/)
        const step =
          op === 'back'
            ? { op }
            : op === 'scroll'
              ? { op, direction: target }
              : op === 'tap'
                ? { op, target }
                : { op, target, value: values.join(' ') }
        validateStep(step)
        await execute(driver, m, step, trace)
        steps.push(step)
        log('✓', steps.length, op, target ?? '', trace.at(-1)?.actual ?? '')
      }
      throw new Error('未收到 save，未保存用例')
    } finally {
      lines.close()
    }
  })
}
