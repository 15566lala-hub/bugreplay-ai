import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Report, Run } from '../core/index.ts'
import { verdict } from '../replay/index.ts'

const names = { android: 'Android', ios: 'iOS', ohos: 'OHOS' }
const outcome = { expected: '符合预期', bug: '命中缺陷', other: '其他异常', blocked: '无法判定' }
const escape = (s: unknown) =>
  String(s ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const type = (r: Run) => (r.variant === 'original' ? '原版' : '候选版')
function row(r: Run) {
  const shot = r.artifacts.find((f) => f.endsWith('.png'))
  return `<details><summary><b>${type(r)} · ${r.round}</b><span>读数 <strong>${escape(r.actual)}</strong></span><span class="${r.outcome}">${outcome[r.outcome]}</span></summary>
 ${r.error ? '<p class="error">' + escape(r.error) + '</p>' : ''}
 <div class="steps"><ol>${r.trace.map((t) => `<li><code>${escape(t.op)} ${escape(t.target ?? '')}</code> ${t.actual !== undefined ? ' → ' + escape(t.actual) : ''} <small>${t.ms} ms</small></li>`).join('')}</ol>
 ${shot ? `<a href="${escape(shot)}"><img src="${escape(shot)}" alt="运行终态截图" loading="lazy"></a>` : ''}</div>
 <footer>${r.artifacts.map((f) => `<a href="${escape(f)}">${escape(f.split('/').pop())}</a>`).join(' ')}</footer></details>`
}
function panel(runs: Run[]) {
  const title = verdict(runs)
  const columns = (['original', 'candidate'] as const)
    .map((variant) => {
      const group = runs.filter((r) => r.variant === variant)
      if (!group.length) return ''
      const good = group.filter(
        (r) => r.outcome === (variant === 'original' ? 'bug' : 'expected'),
      ).length
      return `<article><h3>${variant === 'original' ? '原版 · 复现缺陷' : '候选版 · 满足预期'}<span>${good} / ${group.length}</span></h3>
   ${group.map(row).join('')}</article>`
    })
    .join('')
  return `<section><h2>${names[runs[0].platform]} <small>${escape(runs[0].environment)}</small> <span class="${title === '验证通过' ? 'expected' : 'other'}">${title}</span></h2><div class="pair">${columns}</div></section>`
}
export function saveReport(report: Report, dir: string) {
  const { name, source, createdAt, caseId, result, runs } = report
  const mode =
    source === 'offline'
      ? '离线模拟 · 未连接设备'
      : '设备执行 · ' + [...new Set(runs.map((r) => r.environment ?? '未识别'))].join(' / ')
  const groups = [...new Set(runs.map((r) => r.platform))].map((p) =>
    runs.filter((r) => r.platform === p),
  )
  const md = (s: string) => s.replaceAll('\\', '\\\\').replace(/([<>!_*#`|[\]()])/g, '\\$1')
  const markdown = [
    '# ' + md(name),
    '',
    mode + ' · ' + createdAt,
    '',
    '预期 ' + md(result.expected) + ' · 已知错误 ' + md(result.bug),
    '',
    ...groups.flatMap((g) => [
      '## ' + names[g[0].platform] + ' · ' + verdict(g),
      '',
      ...g.map(
        (r) =>
          '- ' +
          type(r) +
          ' ' +
          r.round +
          ' · ' +
          outcome[r.outcome] +
          ' · ' +
          md(r.actual ?? '—') +
          (r.error ? ' · ' + md(r.error) : ''),
      ),
      '',
    ]),
    '用例 SHA-256 · ' + caseId,
  ].join('\n')
  writeFileSync(join(dir, 'report.md'), markdown)
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2))
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:">
 <title>${escape(name)} · BugReplay</title><style>
 *{box-sizing:border-box}body{margin:0;color:#152942;background:#f4f7fa;font:15px/1.55 system-ui,sans-serif}main{max-width:1050px;margin:auto;padding:32px 5%}
 nav,h2,h3,footer{display:flex;align-items:center;gap:14px}nav b{font-size:18px;margin-right:auto}nav i{background:#1257ce;color:white;padding:4px 10px;border-radius:8px;font-style:normal}a{color:#1859bd;text-underline-offset:4px}
 header{padding:30px 0 18px;border-bottom:1px solid #d0dce8}h1{font-size:clamp(25px,4vw,36px);margin:12px 0}p,small,footer{color:#526783}header b{color:#1c58b8}h2{font-size:21px;margin:24px 0 12px}h2 span,summary span:last-child{font-size:13px;padding:3px 10px;border-radius:20px;font-weight:600}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:16px}article{background:white;border:1px solid #dee5ed;border-radius:16px;overflow:hidden}h3{font-size:16px;margin:0;background:#edf3fb;justify-content:space-between;padding:14px 18px}h3 span{font-variant-numeric:tabular-nums}
 details{border-top:1px solid #e5ebf0}summary{cursor:pointer;display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center;padding:14px 18px;font-size:14px}summary:hover{background:#f7faff}summary b:before{content:'＋';margin-right:6px;color:#3563ab}details[open] summary b:before{content:'−'}strong{font:600 17px monospace}summary span{overflow-wrap:anywhere}
 .expected{background:#d9f5eb;color:#12624f}.bug,.error{background:#ffeeea;color:#a33c29}.other,.blocked{color:#82480e;background:#fff1d4}.error{padding:10px;overflow-wrap:anywhere}.steps{display:flex;justify-content:space-between;align-items:start;padding:0 18px 12px}ol{padding-left:20px;margin:0}li{padding:4px;overflow-wrap:anywhere}small{font-size:12px}img{width:86px;border:1px solid #dee5ed;border-radius:10px}footer{padding:12px 18px;font-size:13px;flex-wrap:wrap}
 </style><main><nav><b><i>↻</i> BugReplay AI</b><a href="report.md">Markdown</a><a href="report.json">JSON</a></nav>
 <header><b>${mode}</b><h1>${escape(name)}</h1>
 目标控件 <code>${escape(result.target)}</code>　预期 <strong>${escape(result.expected)}</strong>　已知错误 <strong>${escape(result.bug)}</strong>
 <p>${runs.length} 次执行 · 点击每行查看操作和读数${source === 'offline' ? '。三个平台使用同一计数器模型，结果仅验证回放逻辑。' : '。点击截图可查看原图。'}</p></header>
 ${groups.map(panel).join('')}
 <footer>${escape(createdAt)} · 用例 ${caseId.slice(0, 12)} · 仅限本次运行环境</footer></main></html>`,
  )
}
