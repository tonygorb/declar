// JavaScript theme objects in Import from code (D097, D072 PRD section 2). A system that ships its tokens only as code
// (@fluentui/tokens: webLightTheme, webDarkTheme, …) is read from the package's own built entry in the app's node_modules,
// in a separate Node process that can't write, spawn, start workers, load addons or reach the network, with a 5 s limit and a
// clean environment (docs/js-tokens.md). Only exported plain objects are kept, a leaf when it is a string or a number.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { programs } from './box.ts'
import { readValue } from '../shared/css-tokens.ts'
import { valueText } from '../shared/tokens.ts'
import { cssValue, modesOf, sourceParts, type System, type Token } from '../shared/system.ts'

const here = dirname(fileURLToPath(import.meta.url))
const plural = (n: number, one: string) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : one + 's')
const guard = join(here, 'sandbox', 'guard.mjs'), reader = join(here, 'sandbox', 'read.mjs')
export const sandboxLimit = 5000

/** The layers that hold on this machine, as docs/js-tokens.md lists them */
export function sandboxLayers(version = process.versions.node, platform = process.platform) {
  const major = Number(version.split('.')[0])
  return { permissionNetwork: major >= 25, guard: true, macSandbox: platform === 'darwin' && existsSync('/usr/bin/sandbox-exec') }
}

type Exported = Record<string, Record<string, string | number>>
/** What the app says of a package where only macOS could hold its code in (sc-code-import-js-mac-only) */
export const macOnlyLine = (name: string) => 'Declar can read ' + name + ' only on a Mac.'
/** Runs a file in the sandbox and returns what it exports, or why it couldn't be read. `readable` is the folder it may read. */
export function runSandboxed(file: string, readable: string, limit = sandboxLimit): { exports: Exported } | { error: string } {
  const layers = sandboxLayers()
  // Node alone can't hold a package's code in, so without macOS's limits it isn't run
  if (!layers.macSandbox) return { error: 'reading it runs its code, and Declar can close that off only on a Mac' }
  const entry = realpathSync(file)
  const cwd = mkdtempSync(join(tmpdir(), 'declar-js-'))
  const node = [process.execPath, '--permission', '--allow-fs-read=' + realpathSync(readable), '--allow-fs-read=' + guard, '--allow-fs-read=' + reader,
    '--max-old-space-size=256', '--disallow-code-generation-from-strings', '--import', pathToFileURL(guard).href, reader, entry]
  // The package's code runs as soon as the folder is opened, so macOS holds it: no network, and nothing of the person's to read, which
  // a link inside node_modules could otherwise lead to (Node follows links out of the folder it allows)
  const home = realpathSync(homedir()), subpaths = (list: string[]) => list.map(path => '(subpath ' + JSON.stringify(path) + ')').join(' ')
  const profile = '(version 1)(allow default)(deny network*)(deny file-read-data ' + subpaths(['/Users', '/Volumes', '/private/tmp', '/private/var', home]) + ')(allow file-read-data '
    + subpaths([realpathSync(readable), realpathSync(dirname(guard)), realpathSync(cwd), ...programs(home)]) + ')'
  const [command, ...args] = ['/usr/bin/sandbox-exec', '-p', profile, ...node]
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
  | { name: string; installed: true; file: string; version?: string; document: unknown; /** What the package exported, and its CSS variable maps, for the round trip */ exported: Exported; maps: string[]; modes: string[]; count: number; partial: number; issues: string[]; /** The themes the app's own code imports, in its order */ used: string[]; /** Keys in the themes */ themeTokens: number }

/** Reads one JS tokens package of the app: each theme object (exports with the same keys) is a mode named by its export;
 *  every other export's leaves are tokens named by their path. Types as CSS variables have them; the rest is kept as written. */
/** `used`: the export names the app's own code imports from the package, in its order; those themes lead (PRD section 2) */
export function readJsTokens(repoPath: string, name: string, used: string[] = []): JsRead {
  // A package name as npm allows it, and nothing outside the app: node_modules, the package and its entry resolve inside it
  if (!/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) return { name, installed: false }
  const root = join(repoPath, 'node_modules', name)
  if (!existsSync(join(root, 'package.json'))) return { name, installed: false }
  const inside = (child: string, parent: string) => child === parent || child.startsWith(parent + sep)
  let entry: string
  try {
    const modules = realpathSync(join(repoPath, 'node_modules')), real = realpathSync(root)
    entry = realpathSync(packageEntry(root))
    if (!inside(modules, realpathSync(repoPath)) || !inside(real, modules) || !inside(entry, real)) return { name, installed: true, file: 'node_modules/' + name, error: 'it points outside this folder' }
  } catch { return { name, installed: true, file: 'node_modules/' + name, error: 'its package.json names a file that isn’t there' } }
  const file = 'node_modules/' + name + '/' + entry.slice(realpathSync(root).length + 1).split(sep).join('/')
  const ran = runSandboxed(entry, join(repoPath, 'node_modules'))
  if ('error' in ran) return { name, installed: true, file, error: ran.error }
  // A module's exports come back in name order; the themes keep the order the entry writes them in (webLightTheme first)
  const text = readFileSync(entry, 'utf8')
  const at = (exportName: string) => { const found = /^[A-Za-z_$][\w$]*$/.test(exportName) ? text.indexOf(exportName) : -1; return found < 0 ? Infinity : found }
  const ordered = Object.fromEntries(Object.entries(ran.exports).sort(([a], [b]) => at(a) - at(b)))
  let version: string | undefined
  try { version = String(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version ?? '') || undefined } catch {}
  return { name, installed: true, file, version, ...jsDocument(ordered, name, used) }
}

/** Exports whose keys mostly match form one mode set (webLightTheme, webDarkTheme, …), the biggest set */
/** The tokens a document tree holds: a node with $value is one */
const countLeaves = (tree: Record<string, any>): number => Object.values(tree).reduce((n: number, item) => n + (item && typeof item === 'object' ? ('$value' in item ? 1 : countLeaves(item)) : 0), 0)
export function jsDocument(given: Exported, name: string, used: string[] = []) {
  // The paths come from the package: one that would reach a prototype is left out before anything else
  const unsafe = (path: string) => path.split('.').some(part => part === '__proto__' || part === 'constructor' || part === 'prototype')
  const exported: Exported = Object.fromEntries(Object.entries(given).filter(([item]) => !unsafe(item)).map(([item, leaves]) => [item, Object.fromEntries(Object.entries(leaves).filter(([path]) => !unsafe(path)))]))
  // An export whose every value is var(--x) is the package's map to its CSS variables (Fluent's `tokens`), not a theme: it
  // names each token's variable in code (D072 section 2)
  const varOf = (value: string | number) => typeof value === 'string' ? /^var\((--[\w-]+)(?:\s*,[^()]*)?\)$/.exec(value.trim())?.[1] : undefined
  const maps = Object.keys(exported).filter(item => { const values = Object.values(exported[item]); return values.length > 0 && Object.keys(exported[item]).every(key => !key.includes('.')) && values.every(value => varOf(value)) })
  const variable = new Map<string, string>()
  for (const map of maps) for (const [key, value] of Object.entries(exported[map])) variable.set(key, varOf(value)!)
  const names = Object.keys(exported).filter(item => !maps.includes(item))
  const same = (a: string, b: string) => { const x = Object.keys(exported[a]), y = new Set(Object.keys(exported[b])); const shared = x.filter(key => y.has(key)).length; return shared / Math.max(x.length, y.size) >= 0.8 }
  let themes: string[] = []
  for (const first of names) { const set = names.filter(other => same(first, other)); if (set.length > 1 && set.length > themes.length) themes = set }
  // Package export order, never alphabetical; the themes the app imports move first, in the app's order, and the first is the base
  themes = [...used.filter(item => themes.includes(item)), ...themes.filter(item => !used.includes(item))]
  const issues: string[] = []
  // A value that is one of the themes' own variables, var(--fontFamilyBase), points at that token: the package's reference, not one Declar makes
  const themeKeys = new Set(themes.flatMap(theme => Object.keys(exported[theme])))
  const byVariable = new Map([...themeKeys].map(key => [variable.get(key) ?? '--' + key, key]))
  const typeOfKey = (key: string) => { for (const theme of themes) { const value = exported[theme][key]; if (value !== undefined) { const found = typeof value === 'number' ? { type: 'number' } : readValue(value); return 'issue' in found ? '' : found.type } } return '' }
  const differs = (text: string | number, found: { type: string; value: unknown }) => typeof text === 'string' && valueText(found.type as never, found.value as never, key => 'var(--' + key + ')', true) !== text.trim()
  const withSource = (code: { $extensions?: Record<string, unknown> }, text: string | number, found: { type: string; value: unknown }) =>
    differs(text, found) ? { $extensions: { ...code.$extensions, 'org.declar.source': { $value: String(text).trim(), read: found.value } } } : code
  const node = (text: string | number, key?: string) => {
    const pointed = varOf(text) && byVariable.get(varOf(text)!)
    if (pointed && typeOfKey(pointed)) return { $type: typeOfKey(pointed), $value: '{' + pointed + '}' }
    const code = key && variable.has(key) ? { $extensions: { 'org.declar.code': { variable: variable.get(key) } } } : {}
    const found = typeof text === 'number' ? { type: 'number', value: text } : readValue(text)
    // Exact means exact (D072): where Declar would write the value differently (rgba() as hex, a font stack's quotes, a curve's
    // spaces), the package's string is kept under org.declar.source, and export and the round trip write it back
    if (!('issue' in found) && found.type) return { $type: found.type, $value: found.value, ...withSource(code, text, found) }
    // A value no CSS rule reads is kept as written (D072), with no type
    return { $value: String(text), ...code }
  }
  // The paths come from the package: no segment may reach a prototype, and every node is a plain object of Declar's own
  const put = (tree: Record<string, any>, path: string, value: unknown) => {
    const parts = path.split('.')
    if (parts.some(part => part === '__proto__' || part === 'constructor' || part === 'prototype')) return
    let at = tree
    for (const part of parts.slice(0, -1)) at = at[part] = Object.hasOwn(at, part) && at[part] && typeof at[part] === 'object' && !('$value' in at[part]) ? at[part] : {}
    at[parts[parts.length - 1]] = value
  }
  const base: Record<string, any> = {}
  // A text style written as its parts (Fluent's typographyStyles.body1: fontFamily, fontSize, fontWeight, lineHeight) is one
  // DTCG typography token; a part that is a theme token's variable stays a reference to it. DTCG needs a unitless line height
  // and a letter spacing: a px line height is divided by the size, a missing letter spacing is 0px, and the parts as written are
  // kept under org.declar.source
  const parts = new Set(['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'])
  let composites = 0
  const firstValue = (key: string) => { for (const theme of themes) if (exported[theme][key] !== undefined) return exported[theme][key] }
  const px = (value: string | number | undefined) => typeof value === 'string' ? /^(-?[\d.]+)px$/.exec(value.trim())?.[1] : undefined
  for (const exportName of names.filter(item => !themes.includes(item))) {
    const leaves = Object.entries(exported[exportName])
    const styles = new Map<string, Record<string, string | number>>()
    for (const [path, value] of leaves) { const at = path.lastIndexOf('.'); if (at > 0 && parts.has(path.slice(at + 1))) { const style = styles.get(path.slice(0, at)) ?? {}; style[path.slice(at + 1)] = value; styles.set(path.slice(0, at), style) } }
    for (const [style, given] of [...styles]) if (!('fontFamily' in given && 'fontSize' in given)) styles.delete(style)
    for (const [style, given] of styles) {
      const part = (value: string | number) => { const key = varOf(value) && byVariable.get(varOf(value)!); return key ? '{' + key + '}' : node(value).$value }
      const resolved = (value: string | number) => { const key = varOf(value) && byVariable.get(varOf(value)!); return key ? firstValue(key) : value }
      const size = px(resolved(given.fontSize)), line = given.lineHeight === undefined ? undefined : resolved(given.lineHeight)
      const lineHeight = line === undefined ? 1 : typeof line === 'number' ? line : px(line) && size ? Number((Number(px(line)) / Number(size)).toFixed(4)) : Number(line)
      const value = { fontFamily: part(given.fontFamily), fontSize: part(given.fontSize), fontWeight: given.fontWeight === undefined ? 400 : part(given.fontWeight),
        letterSpacing: given.letterSpacing === undefined ? { value: 0, unit: 'px' } : part(given.letterSpacing), lineHeight }
      // `read`: the value the parts were read as, so an export writes the parts back only while the token still is that value
      put(base, exportName + '.' + style, { $type: 'typography', $value: value, $extensions: { 'org.declar.source': { $value: given, read: value } } })
      composites++
    }
    for (const [path, value] of leaves) {
      const at = path.lastIndexOf('.')
      if (at > 0 && styles.has(path.slice(0, at)) && parts.has(path.slice(at + 1))) continue
      put(base, path ? exportName + '.' + path : exportName, node(value))
    }
  }
  // A variable only the map has, written with its fallback (Fluent's zIndex*: var(--zIndexPopup, 2000)), comes in with that value
  let fallbacks = 0
  for (const map of maps) for (const [key, value] of Object.entries(exported[map])) {
    const given = typeof value === 'string' ? /^var\(--[\w-]+\s*,\s*([^()]+)\)$/.exec(value.trim())?.[1].trim() : undefined
    if (given === undefined || themeKeys.has(key)) continue
    put(base, key, { ...node(/^-?\d+(\.\d+)?$/.test(given) ? Number(given) : given), $extensions: { 'org.declar.code': { variable: variable.get(key) } } }); fallbacks++
  }
  const keys = [...new Set(themes.flatMap(theme => Object.keys(exported[theme])))]
  const partial = keys.filter(key => themes.some(theme => !(key in exported[theme]))).length
  if (partial) issues.push(partial + (partial === 1 ? ' key is' : ' keys are') + ' in only some of ' + name + '’s themes; ' + (partial === 1 ? 'it has' : 'they have') + ' no value in the others.')
  const tree = (theme: string) => { const out: Record<string, any> = {}; for (const [key, value] of Object.entries(exported[theme])) put(out, key, node(value, key)); return out }
  let document: unknown
  if (themes.length > 1) {
    const [first, ...rest] = themes
    const firstTree = tree(first)
    // Another theme's value Declar would write differently keeps its string too, per mode (org.declar.source.modes)
    for (const theme of rest) for (const [key, value] of Object.entries(exported[theme])) {
      if (varOf(value) || typeof value !== 'string' || key.includes('.')) continue
      const found = readValue(value), at = firstTree[key]
      if ('issue' in found || !found.type || !differs(value, found) || !at || typeof at !== 'object') continue
      const ext = (at.$extensions ??= {}), src = (ext['org.declar.source'] ??= {})
      ;(src.modes ??= {})[theme] = { $value: value.trim(), read: found.value }
    }
    const sources = [base, firstTree].filter(item => Object.keys(item).length)
    document = { version: '2025.10', name, sets: { tokens: { sources } }, modifiers: { mode: { contexts: Object.fromEntries([[first, []], ...rest.map(theme => [theme, [tree(theme)]])]), default: first } }, resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }] }
  } else {
    const all = { ...base }
    for (const theme of themes) Object.assign(all, tree(theme))
    document = all
  }
  if (maps.length) issues.push(maps.join(' and ') + ' name' + (maps.length === 1 ? 's' : '') + ' the CSS variable of ' + plural(variable.size, 'token') + '; ' + (maps.length === 1 ? 'it isn’t' : 'they aren’t') + ' a theme.')
  // One count, the tokens that come in: every theme key once, each text style once, each fallback, every other value
  return { exported, maps, document, modes: themes.length > 1 ? themes : [], count: countLeaves(base) + keys.length, partial, issues, used: used.filter(item => themes.includes(item)), themeTokens: keys.length }
}

/** The round trip for a JavaScript import (D072 PRD section 2): every leaf the package exported, written back from what the
 *  system holds as the package writes it (a theme's value in its mode, a text style's parts from org.declar.source, a CSS
 *  variable map's var(--x[, fallback])), compared value by value after normalizing units. Returns the count and what differs. */
export function jsRoundTrip(read: { exported: Exported; maps: string[]; modes: string[] }, system: System) {
  const base = modesOf(system)[0]
  const variable = (token: Token) => (token.extensions?.['org.declar.code'] as { variable?: string } | undefined)?.variable
  const writeBack = (exportName: string, path: string): string | undefined => {
    if (read.maps.includes(exportName)) {
      const token = system.tokens[path], name = token && variable(token)
      if (!token || !name) return
      return read.modes.some(theme => path in read.exported[theme]) ? 'var(' + name + ')' : 'var(' + name + ', ' + cssValue(token) + ')'
    }
    if (read.modes.includes(exportName)) { const token = system.tokens[path]; return token && cssValue(token, exportName === base ? undefined : exportName) }
    const direct = system.tokens[exportName + '.' + path]
    if (direct) return cssValue(direct)
    const at = path.lastIndexOf('.'), style = at > 0 ? system.tokens[exportName + '.' + path.slice(0, at)] : undefined
    return style?.type === 'typography' ? sourceParts(style)?.[path.slice(at + 1)] : undefined
  }
  const norm = (value: string | number) => String(value).trim().replace(/\s+/g, ' ').replace(/(^|[\s(,])0(px|rem|em)\b/g, '$10').toLowerCase()
  const differing: string[] = []
  let values = 0
  for (const [exportName, leaves] of Object.entries(read.exported)) for (const [path, value] of Object.entries(leaves)) {
    values++
    const back = writeBack(exportName, path)
    if (back === undefined || norm(back) !== norm(value)) differing.push(exportName + '.' + path)
  }
  return { values, differences: differing.length, differing }
}
