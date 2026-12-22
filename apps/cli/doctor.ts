import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Platform } from '../../packages/core/index.ts'

const run = promisify(execFile)
async function probe(tool: string, ...args: string[]) {
  try {
    const { stdout, stderr } = await run(tool, args, { timeout: 8000 })
    return { ok: true, value: (stdout || stderr).trim().split('\n')[0] }
  } catch (error) {
    return {
      ok: false,
      value: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unavailable',
    }
  }
}

async function harmonyPlugin() {
  try {
    const { stdout } = await run('agent-device', ['plugins', 'list', '--json'], { timeout: 8000 })
    const { data } = JSON.parse(stdout)
    const plugin = data.plugins.find((item: { platform: string }) => item.platform === 'harmonyos')
    if (!plugin) return { ok: false, value: 'missing' }
    return { ok: plugin.compatible === true && !data.restartRequired, value: plugin.version }
  } catch {
    return { ok: false, value: 'unavailable' }
  }
}

export async function doctor(selected: readonly Platform[]) {
  const agent = await probe('agent-device', '--version')
  const platforms = await Promise.all(
    selected.map(async (platform) => {
      const tools =
        platform === 'android'
          ? { adb: await probe('adb', 'version') }
          : platform === 'ios'
            ? {
                xcode: await probe('xcodebuild', '-version'),
                simctl: await probe('xcrun', '--find', 'simctl'),
              }
            : { hdc: await probe('hdc', '-v'), harmonyos: await harmonyPlugin() }
      return {
        platform,
        tools,
        toolsAvailable: agent.ok && Object.values(tools).every((check) => check.ok),
      }
    }),
  )
  return { node: process.version, agent, platforms, deviceVerified: false }
}
