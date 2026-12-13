// JavaScript theme objects in Import from code (D097, D072 PRD section 2). A system that ships its tokens only as code
// (@fluentui/tokens: webLightTheme, webDarkTheme, …) is read from the package's own built entry in the app's node_modules,
// in a separate Node process that can't write, spawn, start workers, load addons or reach the network, with a 5 s limit and a
// clean environment (docs/js-tokens.md). Only exported plain objects are kept, a leaf when it is a string or a number.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readValue } from '../shared/css-tokens.ts'

const here = dirname(fileURLToPath(import.meta.url))
const guard = join(here, 'sandbox', 'guard.mjs'), reader = join(here, 'sandbox', 'read.mjs')
export const sandboxLimit = 5000

/** The layers that hold on this machine, as docs/js-tokens.md lists them */
export function sandboxLayers(version = process.versions.node, platform = process.platform) {
  const major = Number(version.split('.')[0])
  return { permissionNetwork: major >= 25, guard: true, macSandbox: platform === 'darwin' && existsSync('/usr/bin/sandbox-exec') }
}

type Exported = Record<string, Record<string, string | number>>
/** Runs a file in the sandbox and returns what it exports, or why it couldn't be read. `readable` is the folder it may read. */
export function runSandboxed(entry: string, readable: string, limit = sandboxLimit): { exports: Exported } | { error: string } {
  const cwd = mkdtempSync(join(tmpdir(), 'declar-js-'))
  const layers = sandboxLayers()
  const node = [process.execPath, '--permission', '--allow-fs-read=' + realpathSync(readable), '--allow-fs-read=' + guard, '--allow-fs-read=' + reader,
    '--max-old-space-size=256', '--disallow-code-generation-from-strings', '--import', guard, reader, realpathSync(entry)]
  const [command, ...args] = layers.macSandbox ? ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)(deny network*)', ...node] : node
  try {
    const run = spawnSync(command, args, { cwd, env: {}, timeout: limit, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (run.error && (run.error as NodeJS.ErrnoException).code === 'ETIMEDOUT' || run.signal === 'SIGKILL') return { error: 'it took too long to load' }
    const text = (run.stdout || '').trim()
    if (!text) return { error: plainReason(run.stderr) }
    try { const out = JSON.parse(text) as { exports?: Exported; error?: string }; return out.error ? { error: out.error } : { exports: out.exports ?? {} } }
    catch { return { error: 'it printed something other than its tokens' } }
  } finally { rmSync(cwd, { recursive: true, force: true }) }
}
const plainReason = (stderr: string) => {
  const line = (stderr || '').split('\n').map(item => item.trim()).find(item => /Error|denied|Cannot/.test(item)) ?? ''
  if (/ERR_ACCESS_DENIED|permission/i.test(line)) return 'it tried to do more than export values'
  return line.replace(/^\w*Error:\s*/, '') || 'it stopped before exporting anything'
}

/** The package's built entry, as its package.json names it ("exports", else "main") */
export function packageEntry(root: string) {
  const info = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports?: unknown; main?: string; module?: string }
  const pick = (value: unknown): string | undefined => typeof value === 'string' ? value
    : value && typeof value === 'object' ? (['node', 'import', 'require', 'default'].map(key => pick((value as Record<string, unknown>)[key])).find(Boolean)) : undefined
  const fromExports = info.exports && typeof info.exports === 'object' && '.' in (info.exports as object) ? pick((info.exports as Record<string, unknown>)['.']) : pick(info.exports)
  const file = fromExports ?? info.main ?? 'index.js'
  return join(root, file)
}

/** A package that ships tokens as JavaScript: a dependency named for its tokens (@fluentui/tokens), with no tokens file */
export function jsTokenPackages(repoPath: string) {
  let info: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  try { info = JSON.parse(readFileSync(join(repoPath, 'package.json'), 'utf8')) } catch { return [] }
  return Object.keys({ ...info.dependencies, ...info.devDependencies }).filter(name => /(^|[/-])tokens$/.test(name))
}

export type JsRead = { name: string; installed: false } | { name: string; installed: true; file: string; error: string }
  | { name: string; installed: true; file: string; document: unknown; modes: string[]; count: number; partial: number; issues: string[] }

/** Reads one JS tokens package of the app: each theme object (exports with the same keys) is a mode named by its export;
 *  every other export's leaves are tokens named by their path. Types as CSS variables have them; the rest is kept as written. */
export function readJsTokens(repoPath: string, name: string): JsRead {
  const root = join(repoPath, 'node_modules', name)
  if (!existsSync(join(root, 'package.json'))) return { name, installed: false }
  const entry = packageEntry(root)
  const file = 'node_modules/' + name + '/' + entry.slice(root.length + 1)
  const ran = runSandboxed(entry, join(repoPath, 'node_modules'))
  if ('error' in ran) return { name, installed: true, file, error: ran.error }
  // A module's exports come back in name order; the themes keep the order the entry writes them in (webLightTheme first)
  const text = readFileSync(entry, 'utf8')
  const at = (exportName: string) => { const found = text.search(new RegExp('\\b' + exportName.replace(/[$]/g, '\\$') + '\\b')); return found < 0 ? Infinity : found }
  const ordered = Object.fromEntries(Object.entries(ran.exports).sort(([a], [b]) => at(a) - at(b)))
  return { name, installed: true, file, ...jsDocument(ordered, name) }
}

/** Exports whose keys mostly match form one mode set (webLightTheme, webDarkTheme, …), the biggest set */
export function jsDocument(exported: Exported, name: string) {
  const names = Object.keys(exported)
  const same = (a: string, b: string) => { const x = Object.keys(exported[a]), y = new Set(Object.keys(exported[b])); const shared = x.filter(key => y.has(key)).length; return shared / Math.max(x.length, y.size) >= 0.8 }
  let themes: string[] = []
  for (const first of names) { const set = names.filter(other => same(first, other)); if (set.length > 1 && set.length > themes.length) themes = set }
  const issues: string[] = []
  const node = (text: string | number) => {
    const found = typeof text === 'number' ? { type: 'number', value: text } : readValue(text)
    // A value no CSS rule reads is kept as written (D072), with no type
    return 'issue' in found || !found.type ? { $value: String(text) } : { $type: found.type, $value: found.value }
  }
  const put = (tree: Record<string, any>, path: string, value: unknown) => {
    const parts = path.split('.'); let at = tree
    for (const part of parts.slice(0, -1)) at = at[part] = at[part] && !('$value' in at[part]) ? at[part] : {}
    at[parts[parts.length - 1]] = value
  }
  const base: Record<string, any> = {}
  for (const exportName of names.filter(item => !themes.includes(item))) for (const [path, value] of Object.entries(exported[exportName])) put(base, path ? exportName + '.' + path : exportName, node(value))
  const keys = [...new Set(themes.flatMap(theme => Object.keys(exported[theme])))]
  const partial = keys.filter(key => themes.some(theme => !(key in exported[theme]))).length
  if (partial) issues.push(partial + (partial === 1 ? ' key is' : ' keys are') + ' in only some of ' + name + '’s themes; ' + (partial === 1 ? 'it has' : 'they have') + ' no value in the others.')
  const tree = (theme: string) => { const out: Record<string, any> = {}; for (const [key, value] of Object.entries(exported[theme])) put(out, key, node(value)); return out }
  let document: unknown
  if (themes.length > 1) {
    const [first, ...rest] = themes
    const sources = [base, tree(first)].filter(item => Object.keys(item).length)
    document = { version: '2025.10', name, sets: { tokens: { sources } }, modifiers: { mode: { contexts: Object.fromEntries([[first, []], ...rest.map(theme => [theme, [tree(theme)]])]), default: first } }, resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }] }
  } else {
    const all = { ...base }
    for (const theme of themes) Object.assign(all, tree(theme))
    document = all
  }
  const count = keys.length + names.filter(item => !themes.includes(item)).reduce((n, item) => n + Object.keys(exported[item]).length, 0)
  return { document, modes: themes.length > 1 ? themes : [], count, partial, issues }
}
