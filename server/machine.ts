// What the first run needs from this computer beyond the agents: the tools that keep versions, and the models OpenCode and
// Ollama can run here (design questions, "From the onboarding stress test", 13 Dec 12:25).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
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

type Catalog = Record<string, { id: string; name?: string; models?: Record<string, { id: string; name?: string }> }>
let listed: { at: number; opencode: { id: string; words: string; provider?: string }[] } | undefined
/** For tests: read the catalog again on the next ask */
export const forgetModels = () => { listed = undefined }
const lines = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean)
const flat = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/** OpenCode's own catalog of every provider and model it can run (models.dev), as OpenCode keeps it on this computer: in its
 *  database, or as models.json in its cache in older versions. Read only; nothing is fetched here. */
async function catalog(): Promise<Catalog | undefined> {
  const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'opencode', 'opencode.db')
  if (existsSync(data)) {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(data, { readOnly: true })
      try {
        const row = db.prepare("SELECT value FROM kv WHERE key LIKE 'models-dev:%:catalog' ORDER BY time_updated DESC LIMIT 1").get() as { value?: string } | undefined
        if (row?.value) { const stored = JSON.parse(row.value); return JSON.parse(typeof stored.body === 'string' ? stored.body : JSON.stringify(stored)) as Catalog }
      } finally { db.close() }
    } catch { /* another version's layout: fall through */ }
  }
  const cached = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'opencode', 'models.json')
  try { return JSON.parse(readFileSync(cached, 'utf8')) as Catalog } catch { return undefined }
}

/** The models a typed name matches: any model OpenCode can run (its catalog: provider and model ids and names; 15 Dec
 *  21:05, "Any model OpenCode can run"), and Ollama's on this computer. Never a guess: only listed ones. */
export async function modelsFor(name: string) {
  const want = flat(name)
  if (want.length < 2) return { opencode: [], ollama: [], providers: [] }
  if (!listed || Date.now() - listed.at > 10 * 60_000) {
    let known = await catalog()
    // OpenCode fills its catalog the first time it runs; asking it for its models does that
    if (!known) { await command('opencode', ['models'], homedir(), 30000).catch(() => undefined); known = await catalog() }
    if (known) listed = { at: Date.now(), opencode: Object.values(known).flatMap(provider => Object.values(provider.models ?? {}).map(model => ({ id: provider.id + '/' + model.id, provider: provider.name || provider.id, words: [provider.id, provider.name, model.id, model.name].map(word => flat(word ?? '')).join(' ') }))) }
    else {
      const ids = await command('opencode', ['models'], homedir(), 30000).then(lines).catch(() => undefined)
      if (ids) listed = { at: Date.now(), opencode: ids.map(id => ({ id, words: flat(id.split('/').at(-1)!) })) }
    }
  }
  const ollama = await command('ollama', ['list'], homedir(), 10000).then(text => lines(text).slice(1).map(line => line.split(/\s+/)[0])).catch(() => [] as string[])
  const found = (listed?.opencode ?? []).filter(model => model.words.includes(want))
  // The providers that carry it, by name, for the provider-key row (15 Dec 21:30: Kimi is Moonshot's, not Alibaba Cloud's)
  const providers = [...new Set(found.map(model => model.provider).filter((name): name is string => !!name))]
  return { opencode: found.map(model => model.id).slice(0, 8), ollama: ollama.filter(id => flat(id).includes(want)).slice(0, 8), providers: providers.slice(0, 2) }
}
