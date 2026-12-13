// What the first run needs from this computer beyond the agents: the tools that keep versions, and the models OpenCode and
// Ollama can run here (design questions, "From the onboarding stress test", 13 Dec 12:25).
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { command } from './process.ts'

/** Git answers. On a Mac without Apple's command line tools, /usr/bin/git is a stub that fails until they are installed. */
export function versionsReady() {
  const git = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 10000 })
  return !git.error && git.status === 0
}

/** Opens Apple's installer for the command line tools; elsewhere there is nothing to run (the first run links to git-scm.com). */
export function installTools() {
  if (process.platform !== 'darwin') return { opened: false }
  spawn('xcode-select', ['--install'], { stdio: 'ignore', detached: true }).unref()
  return { opened: true }
}

let listed: { at: number; opencode: string[] } | undefined
const lines = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean)
/** The models a typed name matches: OpenCode's (provider/model), and Ollama's on this computer. Never a guess: only listed ones. */
export async function modelsFor(name: string) {
  const want = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (want.length < 2) return { opencode: [], ollama: [] }
  const matches = (id: string) => id.toLowerCase().replace(/[^a-z0-9/]/g, '').split('/').at(-1)!.includes(want)
  if (!listed || Date.now() - listed.at > 10 * 60_000) {
    const opencode = await command('opencode', ['models'], homedir(), 30000).then(lines).catch(() => undefined)
    if (opencode) listed = { at: Date.now(), opencode }
  }
  const ollama = await command('ollama', ['list'], homedir(), 10000).then(text => lines(text).slice(1).map(line => line.split(/\s+/)[0])).catch(() => [] as string[])
  return { opencode: (listed?.opencode ?? []).filter(matches).slice(0, 8), ollama: ollama.filter(matches).slice(0, 8) }
}
