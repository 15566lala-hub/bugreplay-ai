import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const name = 'bugreplay-ai'
const dist = join(root, 'dist')
mkdirSync(dist, { recursive: true })
const stage = mkdtempSync(join(dist, '.skill-'))
const skill = join(stage, name)
const archive = name + '-v' + version + '.zip'

// Always build a fresh archive from this allowlist, never from the checkout tree.
const sources = new Map([
  ['SKILL.md', 'skills/bugreplay-ai/SKILL.md'],
  ['agents/openai.yaml', 'skills/bugreplay-ai/agents/openai.yaml'],
  ['references/commands.md', 'skills/bugreplay-ai/references/commands.md'],
  ['assets/counter.json', 'examples/counter.json'],
])
const runtime = 'scripts/bugreplay.mjs'
try {
  for (const [path, source] of sources) {
    const target = join(skill, path)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(join(root, source), target)
  }
  await build({
    absWorkingDir: root,
    entryPoints: ['apps/cli/index.ts'],
    outfile: join(skill, runtime),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    define: { __SKILL_VERSION__: JSON.stringify(version) },
    minifySyntax: true,
  })
  const entries = [...sources.keys(), runtime].sort().map((path) => name + '/' + path)
  const stamp = new Date('2000-01-01T00:00:00Z')
  for (const path of entries) utimesSync(join(stage, path), stamp, stamp)
  execFileSync('zip', ['-X', '-q', archive, ...entries], {
    cwd: stage,
    env: { PATH: process.env.PATH, TZ: 'UTC' },
  })
  const hash = createHash('sha256')
    .update(readFileSync(join(stage, archive)))
    .digest('hex')
  writeFileSync(join(stage, archive + '.sha256'), hash + '  ' + archive + '\n')
  for (const file of [archive, archive + '.sha256']) renameSync(join(stage, file), join(dist, file))
  console.log(join(dist, archive), hash)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
