// Import from code (D028 to D031, D043). Declar reads the repo's styles (the stylesheet with the most custom properties,
// or a DTCG / Tokens Studio file if one holds more), drafts one pending change, asks before it runs anything, starts the
// app with its dev script, captures its pages and marks what each uses. It asks only where it can't decide: a mode the system
// doesn't have yet. It never suggests merging values, near-identical or not: those are Check's findings (D092). Everything Declar keeps about a run sits in its data folder.
import { componentsOf } from './standard.ts'
import { tailwind3Colors, tailwindConfigs, usesTailwind3 } from './tailwind.ts'
import { configDocument, configIssues, configTheme } from './tailwind-colors.ts'
import { loadedSheets, onceFor, pageScheme, repoFiles, unsetVariables } from './loaded.ts'
import { selectorByName, selectorOf, styledClasses } from './found.ts'
import { previewOf, type Preview } from '../shared/preview.ts'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, sep } from 'node:path'
import { inside } from './platform.ts'
import { inflateSync } from 'node:zlib'
import { check, typeSizesIn, type Finding } from '../shared/check.ts'
import { typeScaleDraft } from '../shared/code-tokens.ts'
import { hexOf, toRgb, type DtcgColor } from '../shared/color.ts'
import { shownHex } from '../shared/contrast.ts'
import { cssToResolver, hasPair, readColor, spacedStyles } from '../shared/css-tokens.ts'
import { applyChanges, cssName, exportName, importPlan, importTokens, type ImportPlan, modesOf, resolveToken, themePath, tokenValue, type Change, type System, type Token, keptWhole } from '../shared/system.ts'
import { countTokens, tokensFormat, tokensStudioToDtcg } from '../shared/tokens-file.ts'
import { afterRest, figmaRestToResolver, isFigmaRest } from '../shared/figma-rest.ts'
import { codeNames } from '../shared/generated.ts'
import { howChanged } from '../shared/reimport.ts'
import { appliedSince, importCounts, summaryText, systemAt, unevenName, type SummaryFacts } from '../shared/changes.ts'
import { inSystemNames } from '../shared/figma-names.ts'
import type { ChatMessage, Repo, Thread } from '../shared/workspace.ts'
import { jsTokenPackages, macOnlyLine, readJsTokens, sandboxLayers, type JsRead } from './js-tokens.ts'
import { aliasChains, pagePath, withAliases } from './capture.ts'
import { choicesOf, componentDoc } from './props.ts'
import { addressName, afterSignIn, leftOut, skippedIn, withoutSecrets } from '../shared/left-out.ts'
import { Album, picturesOf } from './pictures.ts'
import { appPages, filled, isPattern, languageOf, mayAct, never, ownPassword, pageAt, serverRoutes, signInPath } from './pages.ts'
import { browser, captureDir, devScript, devScripts, heldPort, installPackages, managerOf, notInstalled, routes, runningApp, shoot, startOwn, viewport, type Browser, type Marks, type Probe, type Running } from './capture.ts'
import { baselineFile, baselineFindings, baselineMember, entryOf, headCommit, nameOf, readReview, reviewOf, sinceCapture } from './review.ts'
import { changePrompt, changesSince, changeText, crop, diffBox, readPng, readSaid, type Compare, type Said } from './compare.ts'
import { textTurn } from './composer.ts'
import type { Redo } from './redo.ts'
import { listed, seesImages, type Provider, providerNames } from '../shared/workspace.ts'
import { dataPath, draftProposal, getSettings, gitSync, readData, readSystem, reviseProposal, saveThread, threads, workspace, writeData } from './store.ts'

// ---------- The repo's files
export { repoFiles }
const sourcePatterns = ['*.css', '*.scss', '*.tsx', '*.jsx', '*.ts', '*.js', '*.vue', '*.svelte', '*.html', '*.astro']
export function sources(repo: Repo) {
  return onceFor('sources\n' + repo.path, () => repoFiles(repo, sourcePatterns, 1_000_000).filter(file => !/\.(test|spec|d)\.[jt]sx?$|\.config\.[jt]s$/.test(file)).map(path => ({ path, text: readFileSync(join(repo.path, path), 'utf8') }))).map(file => ({ ...file }))
}
/** What a Tailwind 3 app's classes can name, as the @theme block Tailwind 4 would write: so bg-blue-600 counts as a use of its token */
const themeOf3 = (repo: Repo) => { const config = tailwind3Colors(repo); return config?.colors.length ? [{ path: config.path + '.css', text: configTheme(config.colors) }] : [] }
/** The files a rename edits: the sources, and tailwind.config, where a Tailwind 3 app reads its variables */
export const written = (repo: Repo) => [...sources(repo), ...tailwindConfigs(repo)]
/** What Check reads: those, and the colors a Tailwind 3 app's classes can name */
export const checked = (repo: Repo) => [...written(repo), ...themeOf3(repo)]

// ---------- Where the styles are
// Every stylesheet with custom properties and every DTCG / Tokens Studio file is read (bug 4 in the design's
// research/system-meets-app.md: only the biggest one used to be, and the rest were ignored without a word). The biggest
// file leads (a tokens file before any stylesheet); a token two files define keeps the leading file's value, and each token remembers the file it came from.
type Part = { file: string; kind: 'css' | 'dtcg' | 'tokens-studio' | 'js'; /** D096: the one line for another version of the system found and left out */ leftOut?: string; /** A JavaScript tokens package (D097): its app files, version and the themes the app uses */ js?: { name: string; version?: string; files: string[]; used: string[]; themes: number }; document: unknown; modes: string[]; issues: string[]; count: number; /** A stylesheet's text */ text?: string; rest?: { names: Record<string, string>; missing: Set<string> } }
type Read = Part & { parts: Part[] }
/** The app's own stylesheets: the ones it loads, when the repo shows which (server/loaded.ts) */
export function styles(repo: Repo) {
  const loaded = loadedSheets(repo)
  return repoFiles(repo, ['*.css']).filter(file => !loaded || loaded.has(file))
}
/** Whether a tokens document holds any value */
const holds = (node: unknown): boolean => !!node && typeof node === 'object' && (Object.hasOwn(node, '$value') || Object.values(node).some(holds))
// A JavaScript tokens package is read once per installed version: the sandbox is a process of its own (D097)
const jsCache = new Map<string, JsRead>()
/** The app's JavaScript tokens packages (D097), read only when it has no tokens file: those ship tokens only as code */
/** The app's own files that import a package, by path, and the names they import from it, in order (PRD section 2) */
export function importersOf(repo: Repo, name: string) {
  const quoted = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const from = new RegExp('(?:import|export)\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*[\'"]' + quoted + '[\'"]', 'g')
  const files: string[] = [], used: string[] = []
  for (const source of sources(repo).sort((a, b) => a.path.localeCompare(b.path))) {
    if (!source.text.includes(name)) continue
    let hit = false
    for (const match of source.text.matchAll(from)) { hit = true; for (const part of match[1].split(',')) { const item = part.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '').trim(); if (item && !used.includes(item)) used.push(item) } }
    if (hit || new RegExp('[\'"]' + quoted + '[\'"]').test(source.text)) files.push(source.path)
  }
  return { files, used }
}
export function jsReads(repo: Repo): (JsRead & { files?: string[] })[] {
  return jsTokenPackages(repo.path).map(name => {
    const { files, used } = importersOf(repo, name)
    return { ...readCached(repo, name, used), files }
  })
}
function readCached(repo: Repo, name: string, used: string[]): JsRead {
  {
    let stamp = ''
    try { const file = join(repo.path, 'node_modules', name, 'package.json'); stamp = file + statSync(file).mtimeMs + used.join(',') } catch { return readJsTokens(repo.path, name, used) }
    const cached = jsCache.get(stamp)
    if (cached) return cached
    const read = readJsTokens(repo.path, name, used)
    // A failure is read again on Try again; a read package stays read until it's installed again
    if (read.installed && !('error' in read)) jsCache.set(stamp, read)
    return read
  }
}
/** `js` reads the JavaScript packages; Scan passes one that remembers, so a package that fails isn't run twice */
function read(repo: Repo, js: () => (JsRead & { files?: string[] })[] = () => jsReads(repo)): Read | undefined {
  const parts: Part[] = []
  const sheets = styles(repo).map(file => ({ file, css: readFileSync(join(repo.path, file), 'utf8') }))
  const letterSpacing = spacedStyles(sheets.map(item => item.css))
  const readers = [sheets.some(item => hasPair(item.css)) ? pageScheme(repo) : '', ...sheets.map(item => item.css.replace(/\/\*[\s\S]*?\*\//g, '')), ...tailwindConfigs(repo).map(item => item.text)].join('\n')
  for (const { file, css } of sheets) {
    const count = (css.match(/--[\w-]+\s*:/g) || []).length
    if (!count) continue
    const { resolver, modes, issues } = cssToResolver(css, { name: repo.name, letterSpacing, readers })
    // Variables of one rule only (.card { --pad: 8px }) are no tokens: a stylesheet with nothing else holds none
    if (!holds(resolver) && !issues.length) continue
    parts.push({ file, kind: 'css', document: resolver, modes, issues, count, text: css })
  }
  const { parts: versions, taken } = resolvers(repo)
  parts.push(...versions)
  for (const file of repoFiles(repo, ['*.tokens.json', '*.tokens', 'tokens.json', '**/tokens.json', '**/tokens/*.json', '*.dtcg.json'], 5_000_000)) {
    if (taken(file)) continue
    let json: unknown
    try { json = JSON.parse(readFileSync(join(repo.path, file), 'utf8')) } catch { continue }
    const kind = tokensFormat(json)
    const count = kind ? countTokens(json) : 0
    if (!kind || !count || parts.some(part => part.file === file)) continue
    // figma/sds's scripts/tokens/tokens.json: Figma's REST/plugin export, read whole with every collection's modes (D072, B3)
    if (isFigmaRest(json)) { const out = figmaRestToResolver(json as Record<string, unknown>, repo.name); parts.push({ file, kind, document: out.document, modes: [], issues: out.issues, count: out.count, rest: out }) }
    else if (kind === 'dtcg') parts.push({ file, kind, document: json, modes: [], issues: [], count })
    else { const converted = tokensStudioToDtcg(json, repo.name); parts.push({ file, kind, document: converted.document, modes: converted.modes, issues: converted.issues, count }) }
  }
  if (!parts.some(part => part.kind !== 'css')) for (const item of js()) {
    // Never a node_modules path: the app's file that imports it, else the package (PRD section 2)
    if (item.installed && !('error' in item) && item.count) parts.push({ file: item.files?.[0] ?? item.name, kind: 'js', js: { name: item.name, version: item.version, files: item.files ?? [], used: item.used, themes: item.modes.length }, document: item.document, modes: item.modes, issues: item.issues, count: item.count })
  }
  // A tokens file leads over stylesheets: CSS made from it repeats its tokens, so the source's values win (build questions,
  // 13 Dec 11:55: import the source, never its generated output). Then the biggest first.
  parts.sort((a, b) => Number(a.kind === 'css') - Number(b.kind === 'css') || b.count - a.count || a.file.localeCompare(b.file))
  // A Tailwind 3 app's colors are in its config and in Tailwind itself. They come after what the app's own files declare
  const config = tailwind3Colors(repo)
  if (config?.colors.length) parts.push({ file: config.path, kind: 'css', document: configDocument(config.colors, config.path), modes: [], issues: configIssues(config.path, config.text, config.files), count: config.colors.length, text: configTheme(config.colors) })
  return parts.length ? { ...parts[0], parts } : undefined
}

/** D096 (card 13 Dec 20:52): a DTCG resolver (2025.10) names the files of one version of a system, and its modes. Each is
 *  read whole, its file $refs brought inline, so its themes come in as modes and no file is read twice. When one resolver sits
 *  inside another's folder (Carbon's next/themes.resolver.json under themes.resolver.json), it is another version of the same
 *  system: the outer one is the version the repo ships, and the other is found and left out, said in one line. */
function resolvers(repo: Repo) {
  const files = repoFiles(repo, ['*.resolver.json', '**/*.resolver.json'], 5_000_000)
  const dir = (file: string) => file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : ''
  const inside = (file: string, other: string) => file !== other && dir(file) !== dir(other) && dir(file).startsWith(dir(other))
  const outer = files.filter(file => !files.some(other => inside(file, other)))
  const left = files.filter(file => !outer.includes(file))
  const read = new Set<string>()
  const parts: Part[] = []
  for (const file of outer) {
    let doc: unknown
    try { doc = JSON.parse(readFileSync(join(repo.path, file), 'utf8')) } catch { continue }
    if (!isRecord(doc) || !Array.isArray(doc.resolutionOrder)) continue
    const issues: string[] = [], mine = new Set<string>()
    const inline = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(inline)
      if (!isRecord(node)) return node
      if (typeof node.$ref === 'string' && !node.$ref.startsWith('#')) {
        const path = posix.normalize(dir(file) + node.$ref)
        if (path.startsWith('..') || path.startsWith('/')) { issues.push(file + ' points to ' + node.$ref + ', outside this repo. Declar left it out.'); return {} }
        try { const json = JSON.parse(readFileSync(join(repo.path, path), 'utf8')); read.add(path); mine.add(path); return json }
        catch { issues.push(file + ' points to ' + node.$ref + ', which Declar couldn’t read.'); return {} }
      }
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, inline(value)]))
    }
    const document = { ...doc, sets: inline(doc.sets), modifiers: inline(doc.modifiers) }
    const count = [...mine].reduce((sum, path) => { try { return sum + countTokens(JSON.parse(readFileSync(join(repo.path, path), 'utf8'))) } catch { return sum } }, 0)
    // The one line for a version left out, on the version read
    const others = left.filter(item => inside(item, file)).map(dir)
    const leftOut = others.length ? 'I found another version in ' + others.join(' and ') + ' and left it out: ' + file + ' points at the one this repo ships.' : undefined
    if (count) parts.push({ file, kind: 'dtcg', document, modes: [], issues, count, ...(leftOut ? { leftOut } : {}) })
  }
  // A version left out is not read file by file either
  const taken = (file: string) => read.has(file) || left.some(other => file.startsWith(dir(other)))
  return { parts, taken }
}
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** A custom property's value as the stylesheet first writes it, comments out */
function declared(css: string, variable: string) {
  const found = new RegExp('(?:^|[;{\\s])' + variable.replace(/[-]/g, '\\-') + '\\s*:\\s*([^;{}]+?)\\s*(?:;|})').exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))
  return found?.[1]
}

/** The CSS variable code uses for a token: its generated name when the import found one (D072 §2), else Declar's */
const codeVariable = (id: string, token: Token) => {
  const code = token.extensions?.['org.declar.code'] as { variable?: unknown } | undefined
  return typeof code?.variable === 'string' && /^--[A-Za-z0-9_-]+$/.test(code.variable) ? code.variable : cssName(id)
}

/** Imports every file read: the leading file's tokens first; another file adds the tokens it alone has. Each token's file is in `from`. */
function importRead(best: Read, existing: System['tokens'], modes?: string[]) {
  let merged: ReturnType<typeof importTokens> | undefined
  const from: Record<string, string> = {}
  const files: { file: string; tokens: number; kept: number; colors: number }[] = []
  // D072 §2: a CSS variable that is a source token's code name (generated CSS), and what it names
  const named = new Map<string, string>()
  const shadow: System['tokens'] = {}
  const renamed = (value: unknown): unknown => typeof value === 'string' ? value.replace(/\{([^{}]+)\}/g, (whole, id: string) => named.has(id) ? '{' + named.get(id) + '}' : whole)
    : Array.isArray(value) ? value.map(renamed) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renamed(v)])) : value
  for (const part of best.parts) {
    // A file whose tokens point at another file's (var(--brand) in a second stylesheet) is read with those tokens known
    const fromSource = !!merged && part.kind === 'css' && best.parts.some(other => other.kind !== 'css' && other !== part)
    const result = importTokens(part.document, { ...existing, ...merged?.tokens, ...shadow }, { modes: part.modes.length ? part.modes : merged?.modes ?? modes })
    if (part.rest) afterRest(result, part.rest)
    let own = Object.entries(result.tokens).filter(([key]) => !(merged && key in merged.tokens) && !(key in shadow))
    if (fromSource && merged) {
      const names = codeNames({ tokens: merged.tokens, modes: merged.modes ?? [], unread: merged.unread }, { tokens: Object.fromEntries(own), modes: part.modes }, best.parts.find(other => other.kind !== 'css')!.file)
      for (const [cssId, sourceId] of names.match) {
        // A font family's fallback list is code's own: kept as the stylesheet writes it, on this record only
        const given = own.find(([key]) => key === cssId)?.[1]
        const written = given?.type === 'fontFamily' && !(typeof given.value === 'string' && /^\{[^{}]+\}$/.test(given.value)) ? declared(part.text ?? '', cssName(cssId)) : undefined
        // A color a Tailwind 3 config holds is reached by its place there, never by a variable
        const code = { 'org.declar.code': themePath(given) ? given!.extensions!['org.declar.code'] : { variable: cssName(cssId), file: part.file, ...(written ? { value: written } : {}) } }
        const kept = merged.unread?.[sourceId]
        if (kept) { merged.unread![sourceId] = { ...kept, extensions: { ...kept.extensions, ...code } }; continue }
        named.set(cssId, sourceId)
        shadow[cssId] = { ...merged.tokens[sourceId], value: '{' + sourceId + '}', modes: undefined } as Token
        const token = merged.tokens[sourceId]
        merged.tokens[sourceId] = { ...token, extensions: { ...token.extensions, ...code } } as Token
      }
      // What stays its own: its aliases point at the source tokens, and its modes are the source modes its blocks equal
      own = own.filter(([key]) => !names.match.has(key)).map(([key, token]) => {
        const value = renamed(token.value)
        const modesOf = token.modes ? Object.fromEntries(Object.entries(token.modes).map(([mode, given]) => [names.modes.get(mode) ?? mode, renamed(given)]).filter(([, given]) => JSON.stringify(given) !== JSON.stringify(value))) : undefined
        const { modes: _, ...rest } = token
        return [key, { ...rest, value, ...(modesOf && Object.keys(modesOf).length ? { modes: modesOf } : {}) } as Token]
      })
      // A block no source mode equals comes in as a mode of its own only where a variable that stays its own has a value in it
      const used = new Set(own.flatMap(([, token]) => Object.keys(token.modes ?? {})))
      const unmapped = names.unmapped.filter(item => used.has(item.mode))
      result.modes = (result.modes ?? []).map(mode => names.modes.get(mode) ?? mode).filter(mode => (merged!.modes ?? []).includes(mode) || used.has(mode))
      part.issues.push(...unmapped.map(item => item.reason), ...own.map(([key]) => names.reasons.get(key)).filter((reason): reason is string => !!reason))
    } else if (named.size) own = own.map(([key, token]) => [key, { ...token, value: renamed(token.value), ...(token.modes ? { modes: renamed(token.modes) as Token['modes'] } : {}) } as Token])
    for (const [key] of own) from[key] = part.file
    // What this file alone keeps as written, so the files' counts add up to comeIn (one count on every path)
    const kept = Object.keys(result.unread ?? {}).filter(key => !(merged?.unread && key in merged.unread) && !(merged && key in merged.tokens)).length
    files.push({ file: part.file, tokens: own.length, kept, colors: own.filter(([, token]) => token.type === 'color').length })
    // A stylesheet's :root holds every mode's base: a variable its dark block leaves out has no Dark value of its own
    if (part.kind === 'css') delete result.given
    // A value kept as written points at the source tokens too, not at a variable that is their code name
    if (named.size && result.unread) result.unread = Object.fromEntries(Object.entries(result.unread).map(([key, item]) => [key, { ...item, value: renamed(item.value), ...(item.modes ? { modes: renamed(item.modes) as typeof item.modes } : {}) }]))
    if (!merged) { merged = { ...result, issues: [...part.issues, ...result.issues] }; continue }
    merged = { ...merged, tokens: { ...merged.tokens, ...Object.fromEntries(own) }, unread: { ...result.unread, ...merged.unread }, groups: { ...result.groups, ...merged.groups }, settings: { ...result.settings, ...merged.settings }, order: [...new Set([...(merged.order ?? []), ...(result.order ?? [])])], modes: [...(merged.modes ?? []), ...(result.modes ?? []).filter(mode => !(merged!.modes ?? []).includes(mode))], issues: [...merged.issues, ...part.issues.map(issue => part.file + ': ' + issue), ...result.issues.map(issue => part.file + ': ' + issue)] }
  }
  // Counted once every file is read: a name one stylesheet leaves out can come in from another, or be a token already
  const uneven = new Set(merged!.issues.flatMap(issue => { const name = unevenName(issue); return name && !(name in merged!.tokens) && !(name in (merged!.unread ?? {})) && !named.has(name) && !Object.hasOwn(existing, name) ? [name] : [] })).size
  return { result: merged!, uneven, from, files: files.filter(file => file.tokens || file.kept) }
}

/** The one count of a JavaScript package's import (Fluent walk 1b6818b: 448, 535 and 459 disagreed): every token that comes in, a
 *  value kept as written included. The dialog, the overview and the receipt all say this number. */
// A token with one mode Declar can't read is a token, that mode kept as written (D091): counted once, as importCounts counts it
export const comeIn = (result: { tokens: Record<string, unknown>; unread?: Record<string, unknown> }) => Object.keys(result.tokens).length + Object.keys(result.unread ?? {}).filter(key => !(key in result.tokens)).length
export type Scan = { /** The variables the app's styles read and nothing in the repo sets, when they outnumber the tokens found: the import is only a part (sc-code-import-partial) */ unset?: string[]
  /** A JavaScript tokens package and how its read went (D097): the dialog's sentence, or its red line with Try again */ js?: { name: string; state: 'read' | 'missing' | 'failed' | /** Only a Mac can read it: no install to ask for, and nothing to try again */ 'mac'; reason?: string }
  /** Why the colors in the app's Tailwind config aren't read, when nothing else is either (D110): what follows "I can't read its colors yet:" */ tailwind?: string
  file?: string; kind?: Read['kind']; colors: number; tokens: number; modes: string[]; issues: string[]; dev?: string; summary?: string; /** The other files read, after the source */ files?: string[]
  /** What Check finds once the import is applied, for the first run's result (sc-first-run-done: "2 findings to look at in the project") */ findings?: number
  /** Every color value the source writes, each theme's too: the way step's "holds 39 colors" and the result's "Read <file> · 39 colors" */ colorValues?: number }
function unreadConfig(repo: Repo) {
  const configs = tailwindConfigs(repo)
  if (configs.length > 1 && usesTailwind3(repo)) return 'this app has ' + configs.length + ' Tailwind configs, and nothing says which one a page uses'
  return configs[0] && configIssues(configs[0].path, configs[0].text, sources(repo)).length ? configs[0].path + ' works them out or brings them in from other files, which only running it would show' : undefined
}
export function scan(repo: Repo): Scan {
  let memo: (JsRead & { files?: string[] })[] | undefined
  const js = () => memo ??= jsReads(repo)
  const best = read(repo, js)
  const dev = devScript(repo)?.command
  // sc-code-import-js, -install, -failed: the package read, not installed yet, or couldn't be read
  const tried = best?.parts.some(part => part.kind !== 'css' && part.kind !== 'js') ? [] : js()
  const missing = tried.find(item => !item.installed), failed = tried.find(item => item.installed && 'error' in item)
  const state: Scan['js'] = !sandboxLayers().macSandbox && (failed || missing) ? { name: (failed ?? missing)!.name, state: 'mac' } : best?.kind === 'js' ? { name: best.js!.name, state: 'read' } : failed && failed.installed && 'error' in failed ? { name: failed.name, state: 'failed', reason: failed.error }
    : missing && !best ? { name: missing.name, state: 'missing' } : undefined
  // D110: when nothing is read and a Tailwind config holds colors Declar can't follow, the dialog says so and why
  const tailwind = best || state ? undefined : unreadConfig(repo)
  if (!best) return { colors: 0, tokens: 0, modes: [], issues: [], dev, ...(tailwind ? { tailwind } : {}), ...(state ? { js: state } : {}), ...(state?.state === 'missing' ? { summary: 'Found ' + state.name + ', but it isn’t installed yet. Declar asks before installing it.' } : {}) }
  const { result } = importRead(best, {})
  // Stylesheets whose every value Declar can't read bring nothing in, so the app says it found nothing it can read (23 Dec)
  if (best.kind === 'css' && !comeIn(result)) return { colors: 0, tokens: 0, modes: [], issues: [...new Set(best.parts.flatMap(part => part.issues))], dev }
  const colors = Object.values(result.tokens).filter(token => token.type === 'color').length
  const modes = result.modes ?? best.modes
  const colorValues = Object.values(result.tokens).filter(token => token.type === 'color').reduce((total, token) => total + 1 + Object.keys(token.modes ?? {}).filter(mode => mode !== modes[0] && modes.includes(mode)).length, 0)
  const unset = best.kind === 'css' ? unsetVariables(repo) : []
  let findings: number | undefined
  try { const made = codeSystem(repo); findings = made ? check(made.system, checked(repo), { shadcn: existsSync(join(repo.path, 'components.json')) }).findings.length : 0 } catch { /* no count */ }
  return { findings, colorValues, ...(unset.length > comeIn(result) ? { unset } : {}), ...(state ? { js: state } : {}), file: best.file, kind: best.kind, colors, tokens: comeIn(result), modes: result.modes ?? best.modes, issues: [...new Set([...best.issues, ...result.issues])], dev, summary: scanSummary(repo, best, result.modes ?? best.modes, comeIn(result)), ...(best.parts.length > 1 ? { files: best.parts.slice(1).map(part => part.file) } : {}) }
}

/** Where a CSS file writes a mode, as the person would say it: [data-theme=dark], .dark or the media query. */
function themeSelector(css: string, mode: string) {
  const found = new RegExp('\\[data-theme=["\']?' + mode + '["\']?\\]|\\.' + mode + '\\b|prefers-color-scheme:\\s*' + mode, 'i').exec(css)?.[0].replace(/["']/g, '')
  return found && (/^prefers/i.test(found) ? '@media (prefers-color-scheme: ' + mode.toLowerCase() + ')' : found)
}

/** The one sentence the Import from code dialog shows: the tokens the import finds, and the file's other themes. It counts
 *  tokens, as the first run does, because the next step lists tokens; distinct values are not shown (build questions 13 Dec 12:25). */
function scanSummary(repo: Repo, best: Read, modes: string[], tokens: number) {
  if (best.kind === 'js') return 'Found ' + plural(tokens, 'token') + ' in ' + best.js!.name + '.' + (modes.length > 1 ? ' Its ' + modes.length + ' themes come in as modes.' : '')
  // The other files read are the dialog's folded row (build questions, 13 Dec 16:57), not a list in this sentence
  const more = ''
  // One count on every path (Carbon walk: the dialog said 244, the overview and the change 554): what comes in, values kept as
  // written included, the number comeIn gives the change and the overview. A file that leads others says so, so the count
  // is never pinned on one file that holds fewer (usability rerun 86a9fb3: 351 for a file of 337)
  const others = best.parts.length - 1
  if (best.kind !== 'css') return best.file + (others ? ' and ' + plural(others, 'more file') + ' hold ' : ' holds ') + plural(tokens, 'token') + (modes.length > 1 ? ' in ' + series(modes) : '') + '.' + more + (best.leftOut ? ' ' + best.leftOut : '')
  const text = readFileSync(join(repo.path, best.file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const themes = modes.slice(1).map(mode => { const where = themeSelector(text, mode); return where ? 'a ' + mode + ' theme under ' + where : undefined }).filter(Boolean)
  return best.file + (others ? ' and ' + plural(others, 'more file') + ' hold ' : ' holds ') + plural(tokens, 'token') + (themes.length ? ', with ' + themes.join(' and ') : '') + '.' + more
}
/** "white, g10, g90 and g100" */
const series = (items: string[]) => items.length < 3 ? items.join(' and ') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]

function importOf(repo: Repo, system: System) {
  const best = read(repo)
  if (!best) throw new Error('Declar found no colors, sizes or fonts to import here.')
  const current = modesOf(system)
  const imported = importRead(best, system.tokens, current.length ? current : undefined)
  // Onto a system from Figma, the code is read in the system's names: its modes and its variables by Figma id (D089)
  const { read: result, ids } = inSystemNames(imported.result, system), files = imported.files
  const from = Object.fromEntries(Object.entries(imported.from).map(([id, file]) => [ids.get(id) ?? id, file]))
  const plan = importPlan(result, system)
  // D118: the app's components come in with the tokens (sc-std-components). One the system has, by file or by name, stays as it is
  const have = new Set(Object.entries(system.components).flatMap(([id, c]) => [id, c.source + '#' + c.name]))
  const idOf = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  const components = componentsOf(repo, sources(repo)).filter(c => !have.has(idOf(c.name)) && !have.has(c.file + '#' + c.name)).map(c => ({ kind: 'component' as const,
    id: idOf(c.name),
    // shadcn's file names are the kinds Declar draws specimens for (button.tsx, input.tsx, card.tsx, badge.tsx, select.tsx, switch.tsx)
    value: { name: c.name, description: '', source: c.file, example: '', story: '', ...specimenOf(c.file) } }))
  return { best, result, plan, changes: [...plan.changes, ...components], from, files, uneven: imported.uneven }
}

/** The tokens an app holds only in its CSS (or a tokens file), as Import from code reads them: the changes that would make its
 *  system, and that system. Undefined when there's nothing to read (a move-in then is a plain one, D077). */
export function codeSystem(repo: Repo) {
  if (!read(repo)) return undefined
  const empty: System = { version: 2, name: repo.name, description: '', tokens: {}, components: {}, guidelines: {} }
  const { best, changes } = importOf(repo, empty)
  if (!changes.length) return undefined
  return { file: best.file, changes, system: applyChanges(empty, changes) }
}

const specimens: Record<string, 'button' | 'input' | 'badge' | 'card' | 'select' | 'toggle'> = { button: 'button', input: 'input', badge: 'badge', card: 'card', select: 'select', switch: 'toggle' }
const specimenOf = (file: string) => { const kind = specimens[file.replace(/^.*\//, '').replace(/\.[jt]sx$/, '')]; return kind ? { specimen: kind } : {} }

// One pending change with every token the styles hold. Nothing is written to the repo until it's applied.
export function adopt(repo: Repo, author: string) {
  const { system } = readSystem(repo)
  const { best, result, changes } = importOf(repo, system)
  if (!changes.length) throw new Error('The system already has every token in ' + best.file + '.')
  return draftProposal(repo, { title: 'Import the styles in this repo', rationale: `Read ${best.file}: ${comeIn(result)} tokens${result.modes?.length ? ' in ' + series(result.modes) : ''}.`, changes }, author)
}

// ---------- The import run
export type Step = { text: string; value: string; bad?: boolean }
export type Capture = { id: string; name: string; path: string; mode: string; status: 'waiting' | 'capturing' | 'done' | 'failed'; error?: string; file?: string; marks?: Marks
  /** Why a page has no picture (24 Dec): it needs a sign-in, its address holds a value no link gave, it opens another page, it
   *  shows an error (detail: what the app said) or it stays blank */ why?: 'signin' | 'address' | 'opens' | 'error' | 'blank' | 'link'; detail?: string; /** The code that draws it, when Declar knows */ from?: string
  /** The capture record the review loop reads (design, D103; server/review.ts): the repo's HEAD when
   *  the screen was captured, when, and its pixels' fingerprint (pixelsOf) */
  commit?: string; at?: string; pixels?: string; /** Captured after the person signed in: what it shows may be theirs alone */ member?: boolean; /** server/review.ts knownAs */ known?: string; /** A page's Dark beside its Light: shared/workspace.ts listed */ beside?: boolean
  /** A screen In review: before and after, kept with the capture (sc-review-compare) */ compare?: Compare
  /** Declar's redo of a rejection (sc-review-redo, sc-review-rejected; server/redo.ts) */ redo?: Redo }
export type Question = { id: string; kind: 'mode' | 'fontsize' | 'type'; text: string; options: { id: string; label: string; recommended?: boolean }[]; answer?: string; keys?: [string, string]; mode?: string; values?: number; where?: string; /** kind type: the token the import brings, held until the answer */ token?: Token }
export type ImportRun = {
  thread: string; started: string; finished?: string
  status: 'asking' | 'starting' | 'capturing' | 'wont-start' | 'done' | 'stopped'
  steps: Step[]; ask?: 'run' | 'url'; command?: string; /** The script picked (no "dev" script: one of `scripts`) */ script?: string
  /** No "dev" script: the scripts that start a dev server, the app's first (build questions, usability rerun 7c80981) */ scripts?: { script: string; command: string; storybook?: boolean }[]
  /** The window where the person signs in (sc-app-screens-signin): opening, or open */ signin?: 'opening' | 'open'
  folder: string; url?: string; error?: string; trusted?: boolean; /** The Declar that is capturing, while it is */ pid?: number
  /** The app's packages aren't installed: the install command Declar runs before the dev script, asked in the same card */ install?: string
  /** The failed dev script's output, folded under "see what I did" */ output?: string
  /** Capture again (design answer, 13 Dec 18:46): only the screens again. The import's own conversation stays as it was
   *  (history); progress shows on Screens; the line at the end, and any question, go to the conversation open when it began. */
  recapture?: { thread: string; started: string; history: Pick<ImportRun, 'steps' | 'status' | 'started' | 'finished' | 'captures'> & { ask?: ImportRun['ask']; error?: string; output?: string; install?: string }; before: Record<string, string>; line?: string
    /** Started from "Your app changed since the last capture" (sc-review-behind): the commits it was behind by, from this one */ behind?: number; from?: string
    /** Started because Declar's pull request merged (sc-std-published): the merge line, said with the capture's result */ merged?: { number: number; text: string } }
  /** The last capture followed a merge (sc-std-preview-merged): Screens says so, and how many screens moved */ afterMerge?: { number: number; moved: number }
  /** Pages added by address (Add screen, D104): kept in the list, so Capture again captures them too, as Percy's list of pages */ added?: { path: string; name: string }[]
  /** Pages taken off Screens (sc-app-screen-menu): Capture again leaves them out; Undo puts their captures back */ removed?: { path: string; captures: Capture[]; added?: { path: string; name: string } }[]
  /** A JavaScript tokens package to read once the install the card asks for has run (D097) */ pending?: string
  /** Links in the app whose page isn't there */ dead?: string[]
  captures: Capture[]; /** The screens there were when Capture again began: back in place when it captures none */ held?: Capture[]; proposal?: string; /** The type scale drafted after the import was applied (answer "Make a type scale now") */ typeScale?: string; /** D124: the import is applied and the code writes its styles by hand: Declar's agent cleans it up next (sc-clean-report) */ cleanup?: 'due' | 'started'; questions: Question[]; changes: Change[]; summary: string; /** What the summary says, written out again when read */ facts?: SummaryFacts
  source: { file: string; kind: Read['kind']; tokens: number; colors: number; modes: string[]; /** Every file read, when there was more than one, and the file each token came from */ files?: string[]; from?: Record<string, string> }
}
const runFile = 'import.json'
const active = new Map<string, { abort: AbortController; app?: Running }>()
// A run saved before D092 may hold a merge question: it's gone, and both values stay as they came in
export function importRun(repo: Repo) {
  const run = readData<ImportRun | null>(repo, runFile, null)
  if (!run) return run
  run.questions = run.questions.filter(q => (q.kind as string) !== 'merge')
  if (run.facts) run.summary = summaryText(run.facts)
  // Declar closed in the middle of a capture: nothing finishes it, and Screens said "Finding your pages" for good, over the
  // screens there were (test round 9, Vera). It ends as a capture that failed does. Another Declar's (its agents' tools read
  // the same run) is left alone while that one is open
  if ((run.status === 'capturing' || run.status === 'starting') && !active.has(repo.id) && !alive(repo, run.pid)) {
    // The window went with it, and the screens there were are as they were
    if (run.signin) return asBefore(repo, run)
    for (const item of run.captures) if (item.status === 'capturing' || item.status === 'waiting') { item.status = 'failed'; item.error = 'Declar closed before it finished' }
    run.steps.push({ text: 'Stopped', value: 'Declar closed before it finished', bad: true })
    return finish(repo, run, 'stopped')
  }
  return run
}
// A number the Mac gave to another program since: a capture writes its run at least once in twenty minutes
const alive = (repo: Repo, pid?: number) => { if (!pid || pid === process.pid) return false; try { if (Date.now() - statSync(join(dataPath, 'workspaces', repo.id, runFile)).mtimeMs > 20 * 60_000) return false } catch { return false } try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' } }
const save = (repo: Repo, run: ImportRun) => { if (active.has(repo.id)) run.pid = process.pid; else delete run.pid; writeData(repo, runFile, run); return run }
/** D124: the cleanup after the import, due once Check has run and started when Declar's agent takes it */
export function markCleanup(repo: Repo, cleanup: NonNullable<ImportRun['cleanup']>) { const run = importRun(repo); if (run) save(repo, { ...run, cleanup }) }
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
const home = (path: string) => inside(path, homedir()) ? '~' + path.slice(homedir().length) : path

/** The font sizes the repo's stylesheets write out, as px, each once. */
export function fontSizesIn(files: { path: string; text: string }[]) {
  const sizes = new Map<string, number>()
  for (const { path, text } of files) if (/\.(css|scss)$/.test(path)) for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/font-size\s*:\s*([\d.]+)(px|rem)\b/g)) sizes.set(m[1] + m[2], parseFloat(m[1]) * (m[2] === 'rem' ? 16 : 1))
  return [...sizes.values()].filter((px, i, all) => all.indexOf(px) === i)
}
const trimPx = (px: number) => String(Math.round(px * 100) / 100) + 'px'

/** Starts an import: reads the code, drafts the change, asks before it runs the app (or, trusted, starts it). */
/** What an import reads and drafts: its receipt, questions, one pending change and its summary */
function prepare(repo: Repo) {
  const { system, initialized } = readSystem(repo)
  const { best, result, plan, changes, from, files, uneven } = importOf(repo, system)
  if (!changes.length) throw new Error('The system already has every token in ' + best.file + '.')
  const tokens = Object.entries(result.tokens)
  const colors = tokens.filter(([, token]) => token.type === 'color').length
  // The receipt lists every file read and what came from it (bug 4)
  // A JavaScript package's row reads as the PRD has it: "JavaScript · @fluentui/tokens · 7 themes" (D072 section 2)
  const steps: Step[] = files.map(file => { const part = best.parts.find(item => item.file === file.file)!
    // "JavaScript · src/theme.ts, from @fluentui/tokens 1.0.0-alpha.25 · 7 themes · 459 tokens" (PRD section 2)
    if (part.kind === 'js') { const js = part.js!, where = js.files.length ? js.files[0] + (js.files.length > 1 ? ' and ' + (js.files.length - 1) + ' more' : '') + ', from ' : ''
      return { text: 'JavaScript · ' + where + js.name + (js.version ? ' ' + js.version : '') + (js.themes > 1 ? ' · ' + js.themes + ' themes' : ''), value: plural(comeIn(result), 'token') } }
    return { text: 'Read ' + file.file, value: part.kind === 'css' ? plural(file.colors, 'color') : plural(file.tokens + file.kept, 'token') } })
  const modes = result.modes ?? []
  if (modes.length > 1) {
    const others = modes.slice(1)
    const values = tokens.filter(([, token]) => token.modes && others.some(mode => token.modes && mode in token.modes)).length
    // JavaScript: the themes are counted, not listed (design questions, "D097 follow-ups from 8660d21")
    if (best.kind === 'js') steps.push({ text: 'Found ' + modes.length + ' themes in ' + best.js!.name + ', each one a mode', value: plural(values, 'value') })
    // A resolver counts its themes, the base one included (build questions, 14 Dec 00:01): "Found 4 themes in themes.resolver.json, each one a mode."
    else if (best.file.endsWith('.resolver.json')) steps.push({ text: 'Found ' + modes.length + ' themes in ' + best.file.split('/').pop() + ', each one a mode', value: plural(values, 'value') })
    else steps.push({ text: 'Found ' + (others.length === 1 ? 'a ' + others[0] + ' theme' : series(others) + ' themes') + (best.kind === 'css' ? ' in the CSS' : ' in the file'), value: plural(values, 'value') })
  }
  // An import only adds modes (bug 1): a token with no value in one of the system's modes uses the first mode's value there
  const first = modesOf(applyChanges(system, changes))[0]
  for (const mode of [...new Set(plan.missing.map(item => item.mode))]) {
    const n = plan.missing.filter(item => item.mode === mode).length
    steps.push({ text: 'No ' + mode + ' value for ' + plural(n, 'token') + '; ' + (n === 1 ? 'it uses ' : 'they use ') + first, value: plan.missing.filter(item => item.mode === mode).slice(0, 3).map(item => item.key).join(', ') + (n > 3 ? '…' : '') })
  }
  // Real doubts only (D028): a mode an existing system doesn't have
  const questions: Question[] = []
  const after = applyChanges(system, changes)
  // An import never suggests merging or repointing values, near-identical or not (D072, D092): everything comes in as it is,
  // and near-duplicates are Check's findings
  // Same name, another type (bug 3): never replaced on its own; the token is left out until the person says otherwise
  const source = best.kind === 'css' ? 'CSS' : best.kind === 'js' ? 'JavaScript tokens' : 'tokens file'
  for (const clash of plan.clashes) questions.push({ id: 'type:' + clash.key, kind: 'type', keys: [clash.key, clash.key], token: clash.to,
    text: 'Your ' + source + ' has ' + clash.key + ' as a ' + typeName(clash.to.type) + ', but in the system it’s a ' + typeName(clash.from) + '. Replace it?',
    options: [{ id: 'keep', label: 'Keep the system’s ' + typeName(clash.from), recommended: true }, { id: 'replace', label: 'Replace it with the ' + typeName(clash.to.type) }] })
  const newModes = initialized && modesOf(system).length ? modes.filter(mode => !modesOf(system).includes(mode)) : []
  for (const mode of newModes) {
    const n = tokens.filter(([, token]) => token.modes && mode in token.modes).length
    const css = best.kind === 'css' ? readFileSync(join(repo.path, best.file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') : ''
    questions.push({ id: 'mode:' + mode, kind: 'mode', mode, values: n, where: themeSelector(css, mode), text: 'Your ' + (best.kind === 'css' ? 'CSS' : 'tokens file') + ' has a ' + mode + ' theme the system doesn’t know about: ' + plural(n, 'value') + '. Add ' + mode + ' as a mode?',
      options: [{ id: 'add', label: 'Add ' + mode + ' as a mode', recommended: true }, { id: 'leave', label: 'Leave it in the ' + (best.kind === 'css' ? 'CSS' : 'file') }] })
  }
  // The font sizes the code writes out, when the system has no type tokens for them (declar has 19): make a type scale now (a second change, drafted once
  // this one is applied) or keep them as they are.
  // A size a type token already holds (figma/sds: 16px is typography_primitives.scale-03) is that token's, never asked about
  // (usability capture-6304973); only the sizes no type token holds are
  const held = typeSizesIn(after)
  const sizes = fontSizesIn(sources(repo)).filter(px => !held.has(px)).sort((a, b) => a - b)
  if (sizes.length) {
    const half = sizes.filter(px => px % 1)
    questions.push({ id: 'fontsize', kind: 'fontsize', values: sizes.length, text: 'Your CSS writes out ' + plural(sizes.length, 'font size') + (sizes.length > 1 ? ', from ' + trimPx(sizes[0]) + ' to ' + trimPx(sizes[sizes.length - 1]) : ', ' + trimPx(sizes[0])) + (half.length ? ', ' + half.length + ' of them ' + (half.every(px => px % 1 === 0.5) ? 'on half pixels' : 'between whole pixels') : '') + ', and the system has no type ' + (sizes.length === 1 ? 'token for it.' : 'tokens for them.'),
      options: [{ id: 'scale', label: 'Make a type scale now' }, { id: 'keep', label: 'Keep the font sizes for now', recommended: true }] })
  }
  const proposal = draftProposal(repo, { title: 'Import the styles in this repo', rationale: `Read ${files.map(file => file.file).join(', ')}: ${plural(tokens.length, 'token')}${modes.length ? ' in ' + modes.join(' and ') : ''}.`, changes }, 'Declar')
  const facts = { ...summaryFacts(best, result, plan, questions, changes), ...(uneven ? { uneven } : {}) }
  return { steps, questions, changes, proposal: proposal.id, summary: summaryText(facts), facts,
    source: { file: best.file, kind: best.kind, tokens: tokens.length, colors, modes, ...(files.length > 1 ? { files: files.map(file => file.file), from } : {}) } as ImportRun['source'] }
}

export function startImport(repo: Repo) {
  if (active.has(repo.id)) throw new Error('An import is already running.')
  const previous = importRun(repo)
  // Only a JavaScript tokens package that isn't installed yet (sc-code-import-js-install): the existing card asks before
  // installing it, and the tokens are read once it is (D097)
  const wanted = !read(repo) ? jsReads(repo) : []
  if (wanted.length && !sandboxLayers().macSandbox) throw new Error(macOnlyLine(wanted[0].name))
  const pending = wanted.find(item => !item.installed)?.name
  const thread: Thread = { id: randomUUID(), title: 'Import from code', provider: getSettings().profile.provider, created: new Date().toISOString(),
    messages: [{ role: 'user', text: 'Import the styles already in this repo.' }] }
  const all = devScripts(repo)
  const dev = all.find(item => item.script === previous?.script) ?? all[0]
  const listed = all.length && !['dev', 'start', 'serve'].includes(all[0].script) ? all.map(({ script, line, storybook }) => ({ script, command: line, ...(storybook ? { storybook } : {}) })) : undefined
  let installer: string | undefined
  if (pending) { try { installer = managerOf(repo, JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8'))) + ' install' } catch { throw new Error(pending + ' isn’t installed, and this folder has no package.json to install it into.') } }
  const prepared: ReturnType<typeof prepare> = pending ? { steps: [], questions: [], changes: [], proposal: undefined as unknown as string, summary: '', facts: undefined as unknown as SummaryFacts,
    source: { file: 'node_modules/' + pending, kind: 'js', tokens: 0, colors: 0, modes: [] } } : prepare(repo)
  // Importing again keeps the screens there are, and the pages added or taken off by hand, as Capture again does: they come back
  // when it takes none, and a skip took them for good (24 Dec)
  const held = previous?.captures.some(item => item.status === 'done') ? previous.captures : previous?.held
  const run: ImportRun = {
    thread: thread.id, started: thread.created, finished: new Date().toISOString(), status: 'asking', folder: home(repo.path), captures: [], ...(held ? { held } : {}),
    ...(previous?.added ? { added: previous.added } : {}), ...(previous?.removed ? { removed: previous.removed } : {}), ...prepared, ...(pending ? { pending, proposal: undefined, facts: undefined } : {}),
    command: dev?.command, script: dev?.script, ...(listed ? { scripts: listed } : {}), ask: dev ? 'run' : 'url', trusted: previous?.trusted,
    ...(dev && notInstalled(repo) ? { install: dev.manager + ' install' } : {}), ...(pending ? { install: installer, ask: 'run' as const } : {})
  }
  saveThread(repo, thread)
  save(repo, run)
  if (dev && run.trusted && !run.install) return answerImport(repo, { choice: 'run', script: dev.script })
  return run
}

const typeName = (type: string) => ({ fontFamily: 'font family', fontWeight: 'font weight', cubicBezier: 'easing curve', strokeStyle: 'stroke style' } as Record<string, string>)[type] ?? type
function swatch(system: System, key: string) {
  try { const rgb = toRgb(resolveToken(system.tokens, key).value as DtcgColor); return rgb ? hexOf(rgb) : key } catch { return key }
}

function summaryFacts(best: Read, result: ReturnType<typeof importTokens>, imported: ImportPlan, questions: Question[], changes: Change[]): SummaryFacts {
  const tokens = Object.entries(result.tokens)
  const colors = tokens.filter(([, token]) => token.type === 'color').length, { components } = importCounts(changes)
  // D072 (design questions, bug 93): nothing is dropped; what Declar can't read yet comes in as written, counted with the
  // same count the change's card and page show (shared importCounts)
  return { kind: best.kind, ...(best.parts.some(part => part.kind === 'css' && !/\.(css|scss|sass|less|pcss)$/.test(part.file)) ? { config: true as const } : {}), ...(best.leftOut ? { leftOut: best.leftOut } : {}), ...(best.js ? { source: best.js.name, used: best.js.used } : {}), colors, other: tokens.length - colors, modes: result.modes ?? [], matching: imported.matching, replaced: imported.replaced.length, moded: imported.moded.length, newModes: imported.newModes, clashes: imported.clashes.length, added: imported.added.length, ...(components ? { components } : {}), kept: importCounts(imported.changes).kept, questions: questions.length, tokens: tokens.length }
}

/** Capture again sets the screens aside, and brings them back when it takes none: a capture that failed left Screens empty (test
 *  round 9: Ben and Yuki lost four each) */
const hold = (run: ImportRun) => { if (run.captures.some(item => item.status === 'done')) run.held = run.captures; run.captures = [] }
const putBack = (run: ImportRun) => {
  const none = !run.captures.some(item => item.status === 'done') && !!run.held
  if (none) run.captures = run.held!
  delete run.held
  return none
}
function finish(repo: Repo, run: ImportRun, status: ImportRun['status']) {
  run.status = status
  const why = run.steps.findLast(step => step.bad)?.value, back = putBack(run)
  // Screens skipped or taken from an address: the package never got installed, so nothing came from it
  if (run.pending && !run.summary) run.summary = 'Nothing came in from ' + run.pending + ': it isn’t installed yet.'
  run.finished = new Date().toISOString()
  active.delete(repo.id)
  // Capture again that took nothing says why in the conversation it began in: it ended without a word, and Screens looked as if
  // nothing had been pressed (test round 9, Vera). A Stop you pressed needs no line
  if (why && run.recapture && !run.recapture.line && !run.steps.some(step => step.text === 'Stopped' && !step.bad)) {
    run.recapture.line = 'I couldn’t capture your app this time: ' + why + '.' + (back ? ' The screens from before are still here.' : '')
    const open = threads(repo).find(item => item.id === run.recapture!.thread)
    if (open) { open.messages.push({ role: 'assistant', text: run.recapture.line }); saveThread(repo, open) }
  }
  // A capture-only run (Capture screens from Preview or Screens, no import) says what it captured, in the past tense, once:
  // its conversation draws run.summary itself, so no copy goes into the thread (journey sims round 1, S4)
  if (!run.source.file) {
    const left = leftOut(run.captures, '', skippedIn(run.steps).limit)
    const done = run.captures.filter(capture => capture.status === 'done'), names = [...new Set(done.map(capture => capture.name.replace(/, (Dark|Light)$/, '')))]
    run.summary = run.steps.some(step => step.text === 'Skipped screens') ? 'Screens skipped. Capture them from Screens when you’re ready.'
      : back ? 'I couldn’t capture your app this time' + (why ? ': ' + why : '') + '. The screens from before are still here.'
      : !done.length ? left?.first ?? 'No pages were captured.'
      : left ? left.first + ' Screens shows ' + (left.done === 1 ? 'it' : 'them') + ' now.'
      : 'Captured ' + names.length + ' page' + (names.length === 1 ? '' : 's') + (names.length > 8 ? '' : ': ' + names.join(', ')) + '. Screens shows them now.'
    return save(repo, run)
  }
  const thread = threads(repo).find(item => item.id === run.thread)
  // The summary is written once. A change applied while a question was still open (Before I capture your screens) already
  // said "Applied, as version 1." in this thread: the summary still comes in, ahead of that reply, where it belongs
  const said = (message: ChatMessage) => message.role === 'assistant' && (!!message.facts || (!!run.proposal && !!message.proposals?.includes(run.proposal)) || !!message.next?.some(item => item.action === 'install-js'))
  if (thread && !run.recapture && !thread.messages.some(said)) {
    const at = thread.messages.findIndex(message => message.role === 'user') + 1
    thread.messages.splice(at, 0, { role: 'assistant', text: run.summary, ...(run.facts ? { facts: run.facts } : {}), proposals: run.proposal ? [run.proposal] : [],
      ...(run.pending ? { next: [{ icon: 'download-simple', label: 'Install it', action: 'install-js' }] } : {}) })
    saveThread(repo, thread)
  }
  return save(repo, run)
}

/** After the install: the JavaScript tokens package is read and the import drafted, or the one line says why it couldn't be */
function readPending(repo: Repo, run: ImportRun) {
  const name = run.pending!
  delete run.pending
  const js = jsReads(repo).find(item => item.name === name)
  if (js?.installed && 'error' in js) { run.steps.push({ text: 'JavaScript · ' + name, value: js.error, bad: true }); run.summary = 'Couldn’t read ' + name + ': ' + js.error + '.'; return }
  try { const prepared = prepare(repo); Object.assign(run, prepared, { steps: [...run.steps, ...prepared.steps] }) }
  catch (error) { run.summary = (error as Error).message }
}

/** The person's answer to Declar's ask: run the dev script, use an address, or skip screens. */
export function answerImport(repo: Repo, input: { choice: 'run' | 'url' | 'skip' | 'install'; url?: string; remember?: boolean; script?: string }) {
  const run = importRun(repo)
  // Install only (D097): the JavaScript tokens package, from the card when the repo has no dev script, or "Install it" after
  // screens were skipped. Nothing else runs; once it's in, the tokens are read and the import drafted
  if (input.choice === 'install') {
    if (!run?.pending || active.has(repo.id)) throw new Error('Declar isn’t waiting to install anything.')
    const manager = managerOf(repo, JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')))
    const abort = new AbortController()
    active.set(repo.id, { abort })
    const after = run.status
    run.status = 'starting'; run.install = manager + ' install'; delete run.ask
    save(repo, run)
    void installPackages(repo, manager, abort.signal).then(() => {
      const current = importRun(repo)
      if (!current || abort.signal.aborted) return
      active.delete(repo.id)
      current.steps.push({ text: 'Installed the app’s packages', value: manager + ' install' })
      delete current.install
      readPending(repo, current)
      if (after === 'done') {
        current.status = 'done'
        const thread = threads(repo).find(item => item.id === current.thread)
        if (thread) saveThread(repo, { ...thread, messages: [...thread.messages.map(message => message.next ? { ...message, next: undefined } : message), { role: 'assistant', text: current.summary, ...(current.facts ? { facts: current.facts } : {}), proposals: current.proposal ? [current.proposal] : [] }] })
        return save(repo, current)
      }
      // No dev script: the screens are the next question, as they are for any repo without one
      current.status = 'asking'; current.ask = 'url'; current.finished = new Date().toISOString()
      save(repo, current)
    }, (error: Error) => {
      const current = importRun(repo)
      active.delete(repo.id)
      if (!current || abort.signal.aborted) return
      current.steps.push({ text: manager + ' install', value: error.message, bad: true })
      current.status = after === 'done' ? 'done' : 'asking'; current.ask = after === 'done' ? undefined : 'run'; current.error = error.message
      save(repo, current)
    })
    return run
  }
  if (!run || (run.status !== 'asking' && run.status !== 'wont-start')) throw new Error('Declar isn’t waiting for an answer.')
  if (input.remember) run.trusted = true
  if (input.choice === 'skip') { run.steps.push({ text: 'Skipped screens', value: '' }); delete run.ask; return finish(repo, run, 'done') }
  let url: URL | undefined
  if (input.choice === 'url') {
    try { url = new URL(input.url || '') } catch { throw new Error('Type the app’s address, like http://localhost:3000.') }
    if (!/^https?:$/.test(url.protocol)) throw new Error('Type an http or https address.')
  }
  // The script picked from the list (no "dev" script), else the one Declar asked about
  if (input.script !== undefined && !devScripts(repo).some(item => item.script === input.script)) throw new Error('That script doesn’t start a dev server.')
  const dev = devScript(repo, input.script ?? run.script)
  if (input.choice === 'run' && !dev) throw new Error('This repo has no dev script in package.json.')
  if (input.choice === 'run' && dev) { run.script = dev.script; run.command = dev.command; run.steps = run.steps.filter(step => !step.text.startsWith('Using ')) }
  // Packages missing: install them first, with the manager the card named (build questions, 13 Dec 17:32). Only after the
  // card that names the install was answered: when it wasn't (the packages went missing after the ask, or Capture again went
  // straight to running), Declar asks first and installs nothing (usability capture-9879839)
  const missing = input.choice === 'run' && dev && notInstalled(repo) ? dev.manager + ' install' : undefined
  if (missing && run.install !== missing) {
    run.install = missing; run.status = 'asking'; run.ask = 'run'; run.finished = new Date().toISOString(); delete run.error; delete run.output
    return save(repo, run)
  }
  const install = missing
  const abort = new AbortController()
  active.set(repo.id, { abort })
  delete run.ask; delete run.error; delete run.output
  if (url) {
    run.url = url.href
    // sc-adopt-found: the address you gave is a step, as "Found the app already running" is
    run.steps = run.steps.filter(step => !step.text.startsWith('Using '))
    run.steps.push({ text: 'Using ' + url.origin + (url.pathname === '/' ? '' : url.pathname) + ', as you asked', value: url.port ? ':' + url.port : url.host })
    run.status = 'capturing'
    save(repo, run)
    void capture(repo, abort.signal)
    return run
  }
  run.status = 'starting'
  if (install) run.install = install; else delete run.install
  save(repo, run)
  // The app may already be running (a terminal's npm run dev): use it instead of starting a second copy
  const already = (found: string, text: string) => {
    const current = importRun(repo)
    if (!current || abort.signal.aborted) return
    current.url = found
    current.steps.push({ text, value: ':' + new URL(found).port })
    current.status = 'capturing'
    save(repo, current)
    return capture(repo, abort.signal)
  }
  const failed = (command: string, error: Error & { output?: string }) => {
    const current = importRun(repo)
    if (!current || abort.signal.aborted) return
    active.delete(repo.id)
    current.steps.push({ text: command, value: error.message, bad: true })
    // The time beside Declar's name stops where it stopped to ask (sc-adopt-wont-start: "22s"), not while you decide
    if (current.held) current.captures = current.held
    current.status = 'wont-start'; current.ask = 'url'; current.error = error.message; current.finished = new Date().toISOString()
    if (error.output) current.output = error.output.trim().split('\n').slice(-60).join('\n')
    if (dev && notInstalled(repo)) current.install = dev.manager + ' install'; else delete current.install
    save(repo, current)
  }
  const installed = () => !install ? Promise.resolve(true) : installPackages(repo, dev!.manager, abort.signal).then(() => {
    const current = importRun(repo)
    if (!current || abort.signal.aborted) return false
    current.steps.push({ text: 'Installed the app’s packages', value: install })
    delete current.install
    if (current.pending) readPending(repo, current)
    save(repo, current)
    return true
  }, error => { failed(install, error); return false })
  void installed().then(ok => { if (ok) void runningApp(repo).then(found => found ? already(found, 'Found the app already running') : start(), () => start()) })
  const start = () => startOwn(repo, dev!, abort.signal).then(app => {
    const job = active.get(repo.id)
    if (!job || abort.signal.aborted) { app.stop(); return }
    job.app = app
    const current = importRun(repo)!
    current.url = app.url
    current.steps.push({ text: 'Started ' + dev!.command + (current.trusted ? '' : ', as you allowed'), value: ':' + new URL(app.url).port })
    current.status = 'capturing'
    save(repo, current)
    return capture(repo, abort.signal)
  }, async error => {
    // The port was taken: when what holds it answers, it's most likely this app, started before
    const held = await heldPort(repo, (error as Error).message)
    if (held && 'url' in held) return already(held.url, 'Found the app already running')
    failed(dev!.command, error as Error)
  })
  return run
}

/** Probes for a capture: the system's variables (as it will be after the import), its components, Check's findings. */
/** The component's variant words from its source file, when it names one Declar may read (sc-component), and every prop that
 *  changes its look, for its pictures: cva's variants, else the variant prop react-docgen read */
function variantProbe(repo: Repo, component: { source: string; name: string }, text = '') {
  let found: ReturnType<typeof componentDoc>
  try { found = componentDoc(repo, component.source, component.name) } catch { /* no source to read */ }
  const doc = found?.variants, choices = choicesOf(text, component.name), first = choices.find(c => c.prop === 'variant')
  const variants = doc ?? first
  const all = [...choices, ...(doc?.prop && !choices.some(c => c.prop === doc.prop) ? [{ prop: doc.prop, words: doc.words, ...(doc.fallback ? { fallback: doc.fallback } : {}) }] : [])]
  return { ...(/\.[jt]sx$/.test(component.source) ? { react: true as const, ...(drawsIcon(text, component.name) ? { icon: true as const } : {}), ...(unnamed(text, component.name) ? { unnamed: true as const } : {}) } : {}), ...(variants ? { variants: { prop: variants.prop, words: variants.words, fallback: variants.fallback } } : {}), ...(all.length ? { choices: all } : {}) }
}

/** React won't record it under its own name: it is another component's second name (const Form = FormProvider), or a function
 *  nobody named (forwardRef((props) => …) without a displayName) */
export function unnamed(text: string, name: string) {
  const own = name.replace(/\W/g, ''), is = new RegExp('(?:const|let|var)\\s+' + own + '\\b[^=]*=\\s*([\\s\\S]{0,400})').exec(text)?.[1]
  if (!own || is === undefined) return false
  if (/^[A-Za-z_$][\w$.]*\s*(?:as\b[^\n;]*)?(?:;|\n|$)/.test(is)) return true
  return /^(?:React\.)?(?:forwardRef|memo)\b/.test(is) && !/^[^(]*\(\s*(?:async\s+)?(?:function\s+[A-Za-z_$]|[A-Z]\w*\s*[),])/.test(is) && !new RegExp('\\b' + own + '\\.displayName\\s*=').test(text)
}

/** Whether what the component draws is an icon: its first element is an svg, or one of an icon library's */
function drawsIcon(text: string, name: string) {
  const own = text.slice(Math.max(0, text.search(new RegExp('(?:function|const|class)\\s+' + name.replace(/\W/g, '') + '\\b'))))
  const root = /(?:return|=>)\s*\(?\s*<([\w.]+)/.exec(own)?.[1] ?? ''
  return root === 'svg' || /icon/i.test(root) || (/^[A-Z]\w*$/.test(root) && new RegExp('import\\s*(?:type\\s*)?\\{[^}]*\\b' + root + '\\b[^}]*\\}\\s*from\\s*[\'"][^\'"]*(?:lucide|icon|phosphor|tabler)', 'i').test(text))
}

/** A component's own file, when it is code Declar may read */
function codeOfComponent(repo: Repo, source: string) {
  if (!/\.([cm]?[jt]sx?|vue|svelte)$/.test(source)) return undefined
  try { const path = realpathSync(join(repo.path, source)); return path.startsWith(realpathSync(repo.path) + sep) ? readFileSync(path, 'utf8') : undefined } catch { return undefined }
}

export function probeFor(repo: Repo, run: ImportRun): { probe: Probe; findings: Finding[] } {
  const { system } = readSystem(repo)
  let after = system
  try { const item = workspace(repo).proposals.find(p => p.id === run.proposal); if (item?.status === 'pending') after = applyChanges(system, item.changes) } catch { /* the system as it is */ }
  const vars = withAliases(Object.fromEntries(Object.keys(after.tokens).map(key => [cssName(key), key])), sources(repo).filter(file => /\.(css|scss|less)$/i.test(file.path)).map(file => file.text))
  const builtIn: Record<string, string> = { button: 'button, [role="button"], .btn, .button', input: 'input:not([type="hidden"]), textarea', select: 'select, [role="combobox"]', card: '[class*="card"]', badge: '[class*="badge"], [class*="tag"], [class*="chip"]', toggle: '[role="switch"], input[type="checkbox"]' }
  // A kind Declar knows is found by what it is; any other by what its own code puts on the page, else by its name
  const styled = styledClasses(sources(repo).filter(file => /\.(css|scss|less)$/i.test(file.path)).map(file => file.text))
  const components = Object.values(after.components).map(c => ({ name: c.name, drawn: exportName(c), ...variantProbe(repo, c, codeOfComponent(repo, c.source)),
    selector: (c.specimen && builtIn[c.specimen]) || selectorOf(c, codeOfComponent(repo, c.source), styled) || builtIn[c.name.toLowerCase()] || selectorByName(c.name) }))
  const findings = check(after, checked(repo)).findings.filter(f => f.kind === 'hard-coded')
  return {
    findings,
    probe: { vars, through: aliasChains(after.tokens), components, findings: findings.map(f => ({ id: f.id, label: f.title, why: f.places![0].file + ':' + f.places![0].line + ' · ' + f.action, selectors: [...new Set(f.places!.map(p => p.selector))].slice(0, 20) })) }
  }
}

/** What a picture's component sits on, read at the picture's corner; undefined when it is one flat color, so nothing shows */
const surfaceOf = (png: Buffer) => {
  const image = readPng(png)
  if (!image) return undefined
  const { data, channels: step } = image
  for (let i = step; i < data.length; i += step) if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 6) return `rgb(${data[0]}, ${data[1]}, ${data[2]})`
}
/** Pages found only by links: a site with hundreds (posts, products) shows this many of them, and says how many it left out */
const mostLinked = 40
type Not = Pick<Capture, 'error' | 'why' | 'detail'>
const importStep = (repo: Repo, step: Step) => { const run = importRun(repo)!; run.steps.push(step); save(repo, run) }

/** What stands on a page instead of the page itself: a sign-in, another page, an error or nothing. Never kept under its name */
async function whatElse(page: any, item: Capture, http: number, errors: string[], base: string, /** Declar read the app's pages in its code */ coded: boolean): Promise<Not | undefined> {
  const at = new URL(page.url()), asked = new URL(item.path, base)
  const seen: { password: boolean; fields: number; links: number; blank: boolean; lost: boolean; error?: string } = await page.evaluate(() => {
    const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden' }
    const next = [...document.querySelectorAll('nextjs-portal')].map(p => p.shadowRoot?.querySelector('[data-nextjs-dialog]')).find(d => !!d)
    const vite = document.querySelector('vite-error-overlay')?.shadowRoot?.querySelector('.message-body, .message')
    const pack = document.querySelector('iframe#webpack-dev-server-client-overlay')
    const said = (next?.querySelector('#nextjs__container_errors_desc, [data-nextjs-dialog-body]') ?? next ?? vite) as HTMLElement | null | undefined
    return { password: [...document.querySelectorAll('input[type="password"]')].some(shown), fields: [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')].filter(shown).length, links: [...document.querySelectorAll('a[href]')].filter(shown).length,
      lost: /\b404\b|not found|doesn.t exist|does not exist/i.test(document.title + ' ' + document.body.innerText.slice(0, 600)),
      blank: !document.body.innerText.trim() && ![...document.querySelectorAll('img, svg, canvas, video, iframe, input, button')].some(shown),
      ...(next || vite || pack ? { error: (said?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 4000) || 'An error covers the page' } : {}) }
  })
  // Before it is cut: a key cut in half isn't known as one
  if (seen.error) seen.error = withoutSecrets(seen.error).slice(0, 300)
  const path = (url: URL) => pagePath(url).replace(/\/$/, '') || '/', moved = at.origin !== asked.origin || path(at) !== path(asked)
  // Sent to a sign-in, or shown one in the page's place. The first page may be the sign-in itself: then it is that screen
  const sent = moved && (at.origin !== asked.origin || signInPath.test(path(at)) || seen.password)
  const inPlace = !moved && !item.id.startsWith('p0-') && seen.password && seen.fields <= 3 && seen.links <= 5 && !ownPassword.test(path(asked))
  const outside = at.origin !== asked.origin
  if (outside || !signInPath.test(path(asked)) && (http === 401 || sent || inPlace)) return { why: 'signin', error: 'Needs a sign-in', ...(sent && !outside ? { detail: path(at) } : {}) }
  // A link in the app that leads nowhere is the link's fault, not a page: the code has no page there, and it answers so
  const nowhere = !item.from && !item.id.startsWith('p0-') && !seen.error && (http === 404 || (coded && (seen.blank || seen.lost)))
  if (nowhere) return { why: 'link', error: 'This page isn’t there' }
  if (seen.error || http >= 400) return http === 404 && !seen.error ? { why: 'error', error: 'This page isn’t there (404)', detail: 'It answers 404' } : { why: 'error', error: 'This page shows an error', detail: seen.error ?? errors[0] ?? 'It answers ' + http }
  if (seen.blank) return errors.length ? { why: 'error', error: 'This page shows an error', detail: errors[0] } : { why: 'blank', error: 'This page is blank' }
  // The first page may send you on: it is still the page you start at
  if (moved && !item.id.startsWith('p0-')) return { why: 'opens', error: 'Opens ' + nameOf(path(at)) + ' instead', detail: path(at) }
  return undefined
}
/** "Captured 17 of 18 pages": each page once, whatever the modes, or "Captured 18 pages" */
export function capturedStep(run: Pick<ImportRun, 'captures'>): Step {
  const paths = new Set(run.captures.map(c => c.path)), done = new Set(run.captures.filter(c => c.status === 'done').map(c => c.path))
  // The reasons are in the reply and on each page's tile. With nothing captured the step has the reason, for the line that says so
  const why = [...new Set(run.captures.filter(c => c.status === 'failed').map(c => c.why === 'signin' ? 'every page needs a sign-in' : c.error ?? ''))]
  return { text: 'Captured ' + (done.size < paths.size ? done.size + ' of ' : '') + plural(paths.size, 'page'), value: done.size || why.length !== 1 ? '' : why[0], bad: done.size < paths.size }
}

/** A link's words aren't always its page's name ("Only in this browser", to /settings/data; "Login", to the dashboard at /app).
 *  One that shares no word with the address or the page's own title and heading gives way to the heading, a short title, or the
 *  address. A greeting isn't a name ("Good morning, Tom") */
export function pageName(name: string, path: string, page: Pick<Marks, 'title' | 'heading'>, taken: string[]) {
  const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2)
  const own = new Set([...words(nameOf(path)), ...words(page.heading ?? ''), ...words(page.title)])
  if (words(name).some(w => own.has(w)) || !words(name).length) return name
  const parts = page.title.split(/\s+[|·—–-]\s+/), title = parts.length > 1 && parts[0].split(' ').length < 3 ? parts[0] : undefined
  return [page.heading, title, nameOf(path)].find((one): one is string => !!one && !/[,!?.:]|\d/.test(one) && !taken.includes(one)) ?? name
}

/** An address that only leads to another page of the app, which is on Screens itself, isn't a screen of its own */
function tidy(repo: Repo) {
  const run = importRun(repo)!, kept = new Set(run.captures.filter(c => c.why !== 'opens').map(c => c.path.replace(/\/$/, '')))
  // A page under it (/app sends you to /app/home), or a link no page of the code stands for
  const door = (c: Capture) => c.why === 'opens' && kept.has(c.detail!.replace(/\/$/, '')) && (!c.from || c.detail!.startsWith(c.path.replace(/\/$/, '') + '/'))
  const doors = new Set(run.captures.filter(c => door(c) || (c.why === 'link' && !run.added?.some(page => page.path === c.path))).map(c => c.path))
  const dead = run.captures.filter(c => c.why === 'link' && doors.has(c.path)).map(c => c.path)
  if (doors.size) save(repo, { ...run, captures: run.captures.filter(c => !doors.has(c.path)), ...(dead.length ? { dead } : { dead: undefined }) })
  if (dead.length) importStep(repo, { text: plural(dead.length, 'link') + (dead.length === 1 ? ' leads' : ' lead') + ' nowhere', value: dead.slice(0, 3).join(', ') + (dead.length > 3 ? ' and ' + (dead.length - 3) + ' more' : '') })
}

async function capture(repo: Repo, signal: AbortSignal, only?: string, /** The person just signed in: only the pages that waited for it */ signedIn = false) {
  let run = importRun(repo)!
  const dir = captureDir(dataPath, repo)
  const { probe } = probeFor(repo, run)
  const modes = run.source.modes.length > 1 ? run.source.modes : modesOf(readSystem(repo).system)
  const first = modes[0] || 'Light'
  const dark = modes.find(mode => /dark/i.test(mode))
  let instance: Awaited<ReturnType<typeof browser>> | undefined
  try {
    instance = await browser(repo)
    const context = await instance.newContext({ viewport, deviceScaleFactor: 1 })
    // The pages that need it, and only those, open with the person's sign-in
    const session = sessions.get(repo.id), member = session && sameApp(session, run.url!, !!active.get(repo.id)?.app) ? await instance.newContext({ viewport, deviceScaleFactor: 1,
      // The app may be on another port this time, and its storage goes by the whole address
      storageState: { cookies: session.state.cookies, origins: session.state.origins.map(o => ({ ...o, origin: new URL(run.url!).origin })) } }) : undefined
    // Every page the app's code names, and the ones its links lead to; a page linked from another page counts too
    const known = appPages(repo), home = new URL(run.url!)
    let root = home.pathname.replace(/\/$/, '')
    const addressOf = (path: string) => pagePath(new URL(root + (known.hash ? '/#' + path : path) || '/', home))
    const inApp = (path: string) => { const at = path.startsWith(root + '/') || path === root ? path.slice(root.length) || '/' : path; return known.hash ? (/^\/?#(\/.*)/.exec(at)?.[1] ?? '/') : at.replace(/#.*$/, '') }
    const given = new Map<string, string>()
    /** The patterns whose value was first met while signed in: a page under one holds the same private value */
    const theirsGiven = new Set<string>()
    let linked = 0
    /** A page joins Screens once, in both modes */
    const join1 = (path: string, name: string, more: Partial<Capture> = {}, chosen = false) => {
      // The address that is opened, not the page it stands for: its own part and a hash router's, each on its own
      if (!chosen && (never.test(path.replace(/#.*$/, '')) || never.test(path.replace(/^[^#]*#?/, '')))) return
      const now = importRun(repo)!
      if (now.captures.some(c => c.path === path) || (now.removed ?? []).some(item => item.path === path)) return
      let n = new Set(now.captures.map(c => c.path)).size
      while (now.captures.some(c => c.id === 'p' + n + '-' + modeSlug(first))) n++
      // Two pages of one name say where each belongs: "Schedule", then "Crew schedule"
      const above = path.replace(/^\/?#/, '').split('/').filter(Boolean).at(-2)
      if (above && now.captures.some(c => c.name === name)) name = nameOf(above) + ' ' + name.replace(/^\w(?=[a-z])/, c => c.toLowerCase())
      const page: Capture = { id: 'p' + n + '-' + modeSlug(first), name, path, mode: first, status: 'waiting', ...more }
      const after = now.captures.findIndex(c => c.mode !== first)
      now.captures.splice(after < 0 ? now.captures.length : after, 0, page)
      // Every page in Dark too, so no component card shows a Light picture in Dark (22 Dec)
      if (dark && page.status === 'waiting') now.captures.push(besideOf(page, dark))
      save(repo, now)
    }
    /** A page has its address now, so the line that asked for one goes */
    const addressMet = (pattern: string) => {
      const now = importRun(repo)!, kept = now.captures.filter(c => c.why !== 'address' || c.path !== addressOf(pattern))
      if (kept.length < now.captures.length) { now.captures = kept; save(repo, now) }
    }
    const follow = (links: { path: string; title: string }[], /** Found on a page behind the person's sign-in */ inside = false) => {
      if (only) return
      for (const link of links) {
        const at = inApp(link.path), page = pageAt(at, known.pages)
        if (never.test(at) || pageAt(at, server) || pageAt(link.path, server) || pageAt(at.slice(languageOf(at).length), server)) continue
        // Many addresses of one kind (/blog/one, /blog/two) are one screen: the first one stands for it
        if (page && isPattern(page.path)) { if (!given.has(page.path)) { given.set(page.path, at); if (inside) theirsGiven.add(page.path)
          addressMet(page.path)
          join1(link.path, inside ? addressName(page.path) : link.title || nameOf(link.path), { from: page.file, ...(inside ? { known: page.path } : {}) }) } continue }
        if (page) { join1(link.path, (!inside && link.title) || nameOf(link.path), { from: page.file }); continue }
        if (importRun(repo)!.captures.some(c => c.path === link.path)) continue
        if (inside) { theirs.add(link.path); continue }
        if (coded) { stray.add(link.path); continue }
        if (mayAct(at)) { if (!risky.includes(link.path)) risky.push(link.path); continue }
        if (linked < mostLinked) { linked++; join1(link.path, link.title || nameOf(link.path)) } else over.add(link.path)
      }
    }
    // Pages the code has whose address may do something when it opens (/orders/cancel): said, never opened
    const over = new Set<string>(), risky: string[] = []
    /** Links the code has no page for, and those met only while signed in: said, never opened. An address the server answers can act */
    const stray = new Set<string>(), theirs = new Set<string>(), server = serverRoutes(repo)
    /** The code says which addresses are pages, and it is this app's code: its links are among them */
    let coded = importRun(repo)!.captures.some(c => c.from)
    if (signedIn && dark) for (const c of importRun(repo)!.captures) if (c.status === 'waiting' && c.mode === first && !importRun(repo)!.captures.some(o => o.path === c.path && o.mode === dark)) { const now = importRun(repo)!; now.captures.push(besideOf(c, dark)); save(repo, now) }
    if (!only && !signedIn) {
      const page = await context.newPage()
      await page.goto(run.url!, { waitUntil: 'load', timeout: 30000 })
      // An app that draws itself in the browser has no links yet when the page loads: settled first, as each capture is, or the
      // same app gave 1, 3 or 7 pages by chance
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
      const found = await routes(page, run.url!, 500), landed = pagePath(new URL(page.url()))
      await page.close()
      run = importRun(repo)!
      // Capture ids name their files: a safe slug of the mode ("sds_light", "SDS Light" → sds-light), as the file route allows
      const off = new Set((run.removed ?? []).map(item => item.path))
      run.captures = off.has(found[0].path) ? [] : [{ id: 'p0-' + modeSlug(first), name: nameOf(found[0].path), path: found[0].path, mode: first, status: 'waiting' }]
      if (dark && run.captures.length) run.captures.push({ ...besideOf(run.captures[0], dark), beside: undefined })
      save(repo, run)
      // The address the first page ended on gives its pattern a value (/en for /:lang), which the pages under it need
      const language = languageOf(inApp(landed))
      if (language && !pageAt(language, known.pages)) root += language
      const at = inApp(landed), start = pageAt(at, known.pages)
      if (start && isPattern(start.path)) given.set(start.path, at)
      const titles = new Map(found.map(item => [item.path, item.title]))
      for (const page of known.pages) {
        const real = isPattern(page.path) ? filled(page.path, given) : page.path
        if (never.test(page.path)) risky.push(page.path)
        if (!real || never.test(real)) continue
        const path = addressOf(real)
        // The first page's own address, where it sends you
        if (path === landed && landed !== found[0].path) continue
        join1(path, titles.get(path) || nameOf(path), { from: page.file })
      }
      coded = known.pages.some(page => page.path !== '/' && !isPattern(page.path) && found.some(item => inApp(item.path).replace(/[?#].*$/, '').replace(/(.)\/$/, '$1') === page.path)) || (known.pages.length > 0 && (found.length === 1 || !!pageAt(at, known.pages)))
      follow(found.slice(1).filter(item => item.path !== landed))
      // Pages added by address that no link reaches stay on Screens (D104)
      for (const page of run.added ?? []) {
        const at = inApp(page.path), known1 = pageAt(at, known.pages)
        if (known1 && isPattern(known1.path) && !given.has(known1.path)) given.set(known1.path, at)
        join1(page.path, page.name, known1 ? { from: known1.file } : {}, true)
      }
    }
    const named = (item: Capture, marks: Marks) => {
      const now = importRun(repo)!
      if ((now.added ?? []).some(one => one.path === item.path)) return
      const name = pageName(item.name, item.path, marks, now.captures.filter(c => c.path !== item.path).map(c => c.name))
      if (name === item.name) return
      for (const c of now.captures) if (c.path === item.path) c.name = c.name.replace(item.name, () => name)
      save(repo, now)
    }
    const albums = new Map<string, Album>()
    const capturePage = async (item: Capture, context: any): Promise<void> => {
      update(repo, item.id, { status: 'capturing', error: undefined, compare: undefined, why: undefined, detail: undefined })
      const file = item.id + '.png', album = albums.get(item.mode) ?? new Album()
      albums.set(item.mode, album)
      try {
        const address = new URL(item.path, run.url!)
        if (address.origin !== home.origin) throw new Error('Not a page of this app')
        const marks = await shoot(context, address.href, join(dir, file), item.mode !== first, probe, undefined, {
          opened: async (page, http, errors) => { const not = await whatElse(page, item, http, errors, run.url!, known.pages.length > 0); if (not) throw Object.assign(new Error(not.error), { not }) },
          taken: async (page, marks, found) => {
            if (item.mode === first) follow(await routes(page, run.url!, 500).then(list => list.slice(1)), context === member || !!item.known)
            for (const taken of await picturesOf(page, probe, found, album, dir, n => item.id + '-c' + n + '.png', surfaceOf)) {
              const mark = marks.components.find(c => c.name === taken.name) ?? marks.components[marks.components.push({ name: taken.name, count: 0 }) - 1]
              if (taken.pic) mark.pic = taken.pic
              if (taken.choices) mark.choices = taken.choices
            }
          }
        })
        if (item.mode === first && context !== member && !item.known) named(item, marks)
        const page = context === member ? pageAt(inApp(item.path), known.pages) : undefined
        update(repo, item.id, { status: 'done', file, marks, member: context === member ? true : undefined,
          // Its address may be the person's (/invoices/7731): the code's own, or a short name for one they typed. Any other was
          // met before they signed in
          known: item.known ? item.known : context !== member ? undefined : page ? (isPattern(page.path) ? page.path : undefined) : run.added?.some(one => one.path === item.path) ? '/signed-in/' + createHash('sha256').update(repo.id + item.path).digest('hex').slice(0, 8) : undefined, commit: headCommit(repo), at: new Date().toISOString(), pixels: pixelsOf(join(dir, file)) })
      } catch (error) {
        const message = (error as Error).message, not = (error as { not?: Not }).not
        // As the person, only a page the code has, one they added or one they signed in for: any other link still waits for them
        if (not?.why === 'signin' && member && context !== member && (item.from || session!.paths.has(item.path) || run.added?.some(page => page.path === item.path))) return capturePage(item, member)
        if (not && item.mode === first) { const now = importRun(repo)!; save(repo, { ...now, captures: now.captures.filter(c => c.path !== item.path || c.mode === first || c.status === 'done') }) }
        update(repo, item.id, { status: 'failed', member: context === member ? true : undefined, file: undefined, marks: undefined, pixels: undefined, ...(not ?? { error: /Timeout/i.test(message) ? 'Still loading after 30s' : context === member ? 'This page didn’t open' : message.split('\n')[0].slice(0, 120) }) })
        // The sign-in it was sent to is a screen of the app too
        if (not?.why === 'signin' && not.detail && item.mode === first) follow([{ path: not.detail, title: '' }])
      }
    }
    // Two pages at a time: a dev server builds each page when it is first opened, and more at once made it slower
    let open = 0
    const line = async () => {
      while (!signal.aborted) {
        const all = importRun(repo)!.captures
        // A page's Dark after its Light: a page that isn't there in Light has none
        const item = all.find(c => c.status === 'waiting' && (!only || c.id === only || c.beside) && (c.mode === first || !all.some(o => o.path === c.path && o.mode === first && (o.status === 'waiting' || o.status === 'capturing'))))
        // The other one may still find pages
        if (!item) { if (!open) return; await new Promise(done => setTimeout(done, 200)); continue }
        open++
        try { await capturePage(item, signedIn && member ? member : context) } finally { open-- }
      }
    }
    await Promise.all([line(), line()])
    if (!only && !signal.aborted) {
      // A page whose address holds a value: the addresses met on the way may give it now; the rest say what they need
      for (const page of known.pages) if (isPattern(page.path) && !given.has(page.path) && !never.test(page.path)) {
        const real = filled(page.path, given), path = addressOf(real ?? page.path)
        if (real) addressMet(page.path)
        const inside = !!real && [...theirsGiven].some(from => page.path.startsWith(from + '/'))
        join1(path, real && !inside ? nameOf(real) : addressName(page.path), real ? { from: page.file, ...(inside ? { known: page.path } : {}) } : { from: page.file, status: 'failed', why: 'address', error: 'Needs a real address' })
      }
      await Promise.all([line(), line()])
      tidy(repo)
      if (risky.length) importStep(repo, { text: 'Didn’t open ' + plural(risky.length, 'page') + ' that may change something', value: risky.slice(0, 3).join(', ') + (risky.length > 3 ? '…' : '') })
      if (stray.size) importStep(repo, { text: plural(stray.size, 'link') + (stray.size === 1 ? ' has' : ' have') + ' no page in your code', value: [...stray].slice(0, 3).join(', ') + (stray.size > 3 ? ' and ' + (stray.size - 3) + ' more' : '') })
      // Counted only: such an address can hold the person's own data
      if (theirs.size) importStep(repo, { text: 'Didn’t open ' + plural(theirs.size, 'link') + ' found while signed in', value: '' })
      if (over.size) importStep(repo, { text: 'Stopped at ' + mostLinked + ' linked pages', value: over.size + ' left out' })
    }
    run = importRun(repo)!
    const pages = listed(run.captures), done = new Set(pages.filter(c => c.status === 'done').map(c => c.path)).size
    if (signedIn) run.steps = run.steps.filter(step => !/^Captured .*pages?$/.test(step.text))
    if (!only) run.steps.push(capturedStep(run))
    // The conversation said how many pages waited for a sign-in: what came of it
    const asked = signedIn && !signal.aborted && run.recapture ? threads(repo).find(item => item.id === run.recapture!.thread) : undefined
    if (asked) {
      const left = leftOut(run.captures, providerNames[asked.provider], skippedIn(run.steps).limit)
      run.recapture!.line = afterSignIn(run.captures, run.steps)
      asked.messages.push({ role: 'assistant', text: run.recapture!.line + (left?.then ? '\n\n' + left.then : ''), proposals: [],
        ...(left?.request ? { next: [{ icon: 'copy', label: 'Copy request', action: 'copy:' + left.request }, { icon: 'arrows-clockwise', label: 'Check again', action: 'capture' }] } : {}) })
      saveThread(repo, asked)
    }
    // Capture again ends on one line in the conversation open when it began: how many screens, and how many look different
    if (!only && !signedIn && run.recapture && !signal.aborted) {
      const looks = new Set(pages.filter(c => { if (c.status !== 'done' || !c.file) return false; const was = run.recapture!.before[c.path + '\n' + c.mode]; return was !== undefined && was !== pixelsOf(join(dir, c.file)) }).map(c => c.path)).size
      const why = run.steps.findLast(step => step.bad)?.value
      run.recapture.line = !done ? 'I couldn’t capture your app this time' + (why ? ': ' + why : '') + '. The screens from before are still here.'
        : !Object.keys(run.recapture.before).length ? 'Captured ' + plural(done, 'screen')
        : 'Captured ' + plural(done, 'screen') + ' again · ' + (looks ? looks + (looks === 1 ? ' looks' : ' look') + ' different' : 'none changed')
      const thread = threads(repo).find(item => item.id === run.recapture!.thread)
      // Once screens have a review state (D103), "different" is against each screen's approved baseline, and a capture that
      // began from "Your app changed" says so, with the first screen to review (sc-review-changed)
      const review = reviewOf(repo, run.captures)
      const changed = run.captures.filter(c => review.states[c.id] === 'in-review')
      // Each changed screen's before and after, written once and kept with the capture; its why goes in this reply too
      // (recheck-7654ad5, 4)
      await compareScreens(repo, changed, thread?.provider ?? getSettings().profile.provider)
      run.captures = importRun(repo)!.captures
      let message: ChatMessage = { role: 'assistant', text: run.recapture.line, proposals: [] }
      if (done && Object.keys(review.states).length) {
        const names = changed.map(c => c.name)
        const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
        // The result only, with "Review <screen>": the commits and the why stay on the compare page (design answer 14 Dec 09:20, a)
        const screens = new Set(changed.map(c => c.path)).size
        const different = screens ? screens + ' of ' + plural(done, 'screen') + (screens === 1 ? ' looks' : ' look') + ' different: ' + list + '.' : 'None of ' + plural(done, 'screen') + ' looks different.'
        run.recapture.line = 'I captured your app again. ' + different
        // More than one screen waits (sc-review-big): what changed in a few words, the style files that changed, and Import from
        // code when they did (D091: it merges, never removes)
        // A page captured before and not reviewed yet is still New on Screens, but it wasn't found just now
        const fresh = run.captures.filter(c => review.states[c.id] === 'new' && run.recapture!.before[c.path + '\n' + c.mode] === undefined), gone = review.gone
        const big = changed.length + fresh.length + gone.length > 1
        let styles = ''
        if (big && run.recapture.from) try {
          const named = gitSync(repo.path, 'diff', '--name-status', run.recapture.from, 'HEAD', '--', '.', ':(exclude).declar').split('\n').map(line => line.split('\t')).filter(([, path]) => path && /\.(css|scss|sass|less|pcss)$/.test(path))
          const edited = named.filter(([state]) => state !== 'A').map(([, path]) => path), added = named.filter(([state]) => state === 'A').length
          const parts = [...edited.slice(0, 2), ...(edited.length > 2 ? [plural(edited.length - 2, 'other CSS file')] : []), ...(added ? [plural(added, 'new CSS file')] : [])]
          if (parts.length) styles = ' Your styles changed too: ' + (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0]) + ', so your system may be behind your code.'
        } catch { /* not a commit this repo has: no style line */ }
        if (big) {
          const said = [screens && plural(screens, 'screen') + (screens === 1 ? ' looks' : ' look') + ' different', fresh.length && 'I found ' + plural(new Set(fresh.map(c => c.path)).size, 'new page'), gone.length && plural(gone.length, 'page') + (gone.length === 1 ? ' wasn’t' : ' weren’t') + ' found'].filter(Boolean) as string[]
          run.recapture.line = (run.recapture.behind ? 'Your app changed a lot since the last capture: ' + plural(run.recapture.behind, 'commit') + '. I captured it again. ' : 'I captured your app again. ')
            + (said.length > 1 ? said.slice(0, -1).join(', ') + ', and ' + said.at(-1) : said[0]).replace(/^\w/, c => c.toUpperCase()) + '.' + styles
        }
        const seconds = Math.max(1, Math.round((Date.now() - Date.parse(run.recapture.started)) / 1000))
        message = { role: 'assistant', text: run.recapture.line, proposals: [], seconds, done: 'Captured ' + plural(done, 'screen'), at: new Date().toISOString(),
          log: run.steps.map(step => ({ label: step.text, detail: step.value ?? '', ...(step.bad ? { bad: true } : {}) })),
          ...(big ? { next: [...(styles ? [{ icon: 'file-code', label: 'Import from code', action: 'import-code' }] : []), { icon: 'eye', label: 'Review screens', action: 'open:screens' }] }
            : changed.length ? { next: [{ icon: 'eye', label: 'Review ' + changed[0].name, action: 'screen:' + changed[0].id }] } : {}) }
      }
      // After Declar's pull request merged (sc-std-published): one message, the merge and what the capture found
      const merged = run.recapture.merged
      if (merged) {
        const moved = listed(run.captures).filter(c => { if (c.status !== 'done' || !c.file) return false; const was = run.recapture!.before[c.path + '\n' + c.mode]; return was !== undefined && was !== pixelsOf(join(dir, c.file)) })
        const names = [...new Set(listed(run.captures).filter(c => c.status === 'done').map(c => c.name))]
        const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
        run.afterMerge = { number: merged.number, moved: moved.length }
        message = { ...message, text: merged.text + (moved.length ? ' ' + run.recapture.line : names.length ? ' I captured it again: ' + list + (names.length === 1 ? ' looks' : ' look') + ' exactly as before.' : ''),
          ...(moved.length ? {} : { next: [{ icon: 'images', label: 'See the screens', action: 'open:screens' }] }) }
      }
      // The pages it left out, each with its reason, and the request for the ones that show an error
      const left = done ? leftOut(run.captures, providerNames[thread?.provider ?? getSettings().profile.provider], skippedIn(run.steps).limit) : undefined
      if (left) message = { ...message, text: [message.text, [left.signin ? plural(left.signin, 'page') + (left.signin === 1 ? ' needs' : ' need') + ' a sign-in.' : '', left.then ?? ''].filter(Boolean).join(' ')].filter(Boolean).join('\n\n'),
        ...(left.request && !message.next ? { next: [{ icon: 'copy', label: 'Copy request', action: 'copy:' + left.request }, { icon: 'arrows-clockwise', label: 'Check again', action: 'capture' }] } : {}) }
      if (thread) { thread.messages.push(message); saveThread(repo, thread) }
    }
  } catch (error) {
    run = importRun(repo)!
    const raw = (error as Error).message
    const host = run.url ? new URL(run.url).host : 'The app'
    const message = /Timeout/i.test(raw) ? host + ' timed out' : /ERR_CONNECTION_REFUSED/.test(raw) ? 'nothing answers at ' + host : raw.split('\n')[0].slice(0, 120)
    run.steps.push({ text: 'Couldn’t capture the pages', value: message, bad: true })
    for (const item of run.captures) if (item.status !== 'done') { item.status = 'failed'; item.error = message }
  } finally {
    await instance?.close().catch(() => undefined)
    // The app stops when the capture ends, as Declar said it would
    active.get(repo.id)?.app?.stop()
  }
  finish(repo, run, signal.aborted ? 'stopped' : 'done')
}

/** A mode as a file name part: lowercase letters, digits and single dashes only */
export const modeSlug = (mode: string) => mode.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'mode'
/** How long Declar's agent has to describe one changed screen before the page says the facts only */
const describeLimit = Number(process.env.DECLAR_DESCRIBE_MS) || 90_000

/** Before and after for each screen In review (sc-review-compare): the changed area, what git says changed since the approved
 *  capture, and the words, from Declar's agent when it can see pictures and answers in time, else the facts alone */
async function compareScreens(repo: Repo, changed: Capture[], provider: Provider) {
  const review = readReview(repo)
  const dir = captureDir(dataPath, repo)
  for (const capture of changed) {
    if (!capture.file) continue
    const entry = entryOf(review, capture)
    const before = readPng(baselineFile(repo, capture)), after = readPng(join(dir, capture.file))
    const box = before && after ? diffBox(before, after) : undefined
    let git: ReturnType<typeof changesSince> = { commits: [], files: [] }
    try { if (entry?.approved?.commit) git = changesSince(repo, entry.approved.commit) } catch { /* not a commit this repo has: no git facts */ }
    const was = baselineFindings(repo, capture), theirs = capture.member || baselineMember(repo, capture), now = (capture.marks?.findings ?? []).map(f => f.label)
    const facts = { mode: capture.mode, ...git, gone: was ? was.filter(label => !now.includes(label)) : [], added: was ? now.filter(label => !was.includes(label)) : [] }
    let said: Said | undefined
    // A page behind the person's sign-in, now or when it was approved, isn't sent anywhere to be described: the facts alone
    if (box && before && after && !theirs && seesImages(provider)) {
      try {
        const answer = await textTurn(repo, provider, changePrompt(facts), 'You describe what looks different on one screen of an app, for the person who approves it. Only what the pictures show.',
          [{ name: capture.id + '-before', png: crop(before, box) }, { name: capture.id + '-after', png: crop(after, box) }], describeLimit)
        said = readSaid(answer)
      } catch { /* no agent, a failed turn or no answer in time: the facts alone */ }
    }
    const text = changeText(facts, said)
    const [latest] = git.commits
    const compare: Compare = { ...(box ? { box } : {}), ...(latest ? { commit: latest } : {}), commits: git.commits.length, files: text.files, why: text.why, before: text.before, after: text.after, by: text.by }
    update(repo, capture.id, { compare })
  }
}

export function update(repo: Repo, id: string, patch: Partial<Capture>) {
  const run = importRun(repo)!
  const item = run.captures.find(c => c.id === id)
  if (!item) return
  Object.assign(item, patch)
  for (const key of Object.keys(item) as (keyof Capture)[]) if (item[key] === undefined) delete item[key]
  save(repo, run)
}

/** Stop: ends the app and the capture; what's captured stays. */
export function stopImport(repo: Repo) {
  const job = active.get(repo.id)
  if (importRun(repo)?.signin) return endSignIn(repo)
  job?.abort.abort(); job?.app?.stop()
  const run = importRun(repo)
  if (!run || !job) return run
  for (const item of run.captures) if (item.status === 'capturing' || item.status === 'waiting') { item.status = 'failed'; item.error = 'Stopped' }
  run.steps.push({ text: 'Stopped', value: '' })
  return finish(repo, run, 'stopped')
}

/** Capture one page again (Try again): starts the app again when Declar started it. */
/** A page's Dark capture, beside its Light one */
const besideOf = (page: Capture, dark: string): Capture => ({ id: page.id.replace(/^(p\d+)-.*$/, '$1-' + modeSlug(dark)), name: page.name + ', ' + dark, path: page.path, mode: dark, status: 'waiting', beside: true, ...(page.known ? { known: page.known } : {}), ...(page.from ? { from: page.from } : {}) })

// ---------- Pages behind a sign-in (D029, sc-app-screens-signin)
// The person signs in themselves, in a window of its own. Declar reads nothing in that window: when they say they're in, it takes
// the session the app gave the browser (its cookies and storage, as Playwright's storageState) for the pages that waited. That
// session is held in memory, for this app's address only, and is gone when Declar closes: never in a file, a log or the run.
const sessions = new Map<string, { origin: string; /** Declar started the app itself */ own: boolean; /** The pages the person signed in for: they saw them listed */ paths: Set<string>; state: State }>()
/** The session is for the app the person signed in to: the same address, or the port Declar's own start of it got this time */
export const sameApp = (session: { origin: string; own: boolean }, url: string, own: boolean) => new URL(url).origin === session.origin || (session.own && own && new URL(url).hostname === new URL(session.origin).hostname)
const windows = new Map<string, { window: Browser; context: any }>()

export function openSignIn(repo: Repo) {
  if (active.has(repo.id)) throw new Error('Declar is already capturing.')
  const run = importRun(repo), waiting = run?.captures.find(c => c.why === 'signin')
  if (!run || !waiting) throw new Error('No page needs a sign-in.')
  const abort = new AbortController(), dev = devScript(repo, run.script)
  active.set(repo.id, { abort })
  save(repo, { ...run, status: 'capturing', signin: 'opening' })
  const failed = (error: unknown) => {
    if (abort.signal.aborted) return
    const now = importRun(repo)!
    now.steps.push({ text: 'Couldn’t open the window to sign in', value: (error as Error).message.split('\n')[0].slice(0, 120), bad: true })
    save(repo, now); void endSignIn(repo)
  }
  const open = async (url: string) => {
    const window = await browser(repo, [], true)
    if (abort.signal.aborted) { await window.close(); return }
    const context = await window.newContext({ viewport: null })
    windows.set(repo.id, { window, context })
    const page = await context.newPage()
    // Closed without a word: nothing changes, and the pages still wait
    page.on('close', () => { if (windows.get(repo.id)?.window === window && !context.pages().length) endSignIn(repo) })
    window.on('disconnected', () => { if (windows.get(repo.id)?.window === window) endSignIn(repo) })
    await page.goto(new URL(waiting.path, url).href, { waitUntil: 'load', timeout: 30000 })
    if (!abort.signal.aborted) save(repo, { ...importRun(repo)!, url, signin: 'open' })
  }
  const started = run.steps.some(step => step.text.startsWith('Started '))
  void (started && dev ? startOwn(repo, dev, abort.signal).then(app => { const job = active.get(repo.id); if (!job || abort.signal.aborted) { app.stop(); return } job.app = app; return open(app.url) }) : open(run.url!)).catch(failed)
  return importRun(repo)!
}

type State = { cookies: { domain: string }[]; origins: { origin: string }[] }
/** Only what the app itself keeps: a sign-in through Google or GitHub leaves their cookies in the window, and those are dropped */
export const ownState = (state: State, origin: string, host = new URL(origin).hostname): State => ({ cookies: state.cookies.filter(c => { const domain = c.domain.replace(/^\./, ''); return host === domain || host.endsWith('.' + domain) }), origins: state.origins.filter(o => o.origin === origin) })

/** "I've signed in": the window closes and the pages that waited are captured */
export async function signedIn(repo: Repo) {
  const shown = windows.get(repo.id), job = active.get(repo.id), run = importRun(repo)
  if (!shown || !job || run?.signin !== 'open') throw new Error('The window to sign in is closed. Open it again.')
  windows.delete(repo.id)
  const { origin } = new URL(run.url!)
  try { sessions.set(repo.id, { origin, own: !!job.app, paths: new Set([...sessions.get(repo.id)?.paths ?? [], ...run.captures.filter(c => c.why === 'signin' || c.member).map(c => c.path)]), state: ownState(await shown.context.storageState({ indexedDB: true }), origin) }) } catch { endSignIn(repo); throw new Error('The window to sign in is closed. Open it again.') }
  await shown.window.close().catch(() => undefined)
  const now = importRun(repo)!
  delete now.signin
  // The time the run took leaves out the time the window was open, as Try again does
  if (now.finished) now.started = new Date(Date.now() - (Date.parse(now.finished) - Date.parse(now.started))).toISOString()
  for (const c of now.captures) if (c.why === 'signin') { c.status = 'waiting'; delete c.why; delete c.error; delete c.detail }
  save(repo, now)
  void capture(repo, job.abort.signal, undefined, true)
  return importRun(repo)!
}

/** The window closed, or Stop: everything as it was before it opened */
function endSignIn(repo: Repo) {
  const shown = windows.get(repo.id), job = active.get(repo.id)
  windows.delete(repo.id)
  job?.abort.abort(); job?.app?.stop()
  void shown?.window.close().catch(() => undefined)
  active.delete(repo.id)
  return asBefore(repo, importRun(repo)!)
}
function asBefore(repo: Repo, run: ImportRun) {
  delete run.signin
  run.status = 'done'
  return save(repo, run)
}

export function retryCapture(repo: Repo, id: string) {
  if (active.has(repo.id)) throw new Error('Declar is already capturing.')
  const run = importRun(repo)
  if (!run || !run.captures.some(c => c.id === id)) throw new Error('That capture is gone. Capture again.')
  const abort = new AbortController()
  active.set(repo.id, { abort })
  update(repo, id, { status: 'waiting', error: undefined })
  // Its Dark is taken again with it, so the page's switch and the component cards never show two moments
  const page = run.captures.find(c => c.id === id)!
  for (const item of run.captures) if (item.beside && item.id !== id && item.path === page.path) update(repo, item.id, { status: 'waiting', error: undefined })
  // The import's "Done in" counts work, not the wait before Try again (journey sims round 5, F5: "306m 21s"): the start moves
  // forward by that wait, so the line adds the retry's own seconds to the time the import took
  const current = importRun(repo)!
  const took = current.finished ? Date.parse(current.finished) - Date.parse(current.started) : 0
  save(repo, { ...current, status: 'capturing', ...(current.finished ? { started: new Date(Date.now() - took).toISOString() } : {}) })
  const dev = devScript(repo, run.script)
  const started = run.steps.some(step => step.text.startsWith('Started '))
  if (started && dev) void startOwn(repo, dev, abort.signal).then(app => {
    active.get(repo.id)!.app = app
    save(repo, { ...importRun(repo)!, url: app.url })
    return capture(repo, abort.signal, id)
  }, error => { update(repo, id, { status: 'failed', error: (error as Error).message }); finish(repo, importRun(repo)!, 'done') })
  else void capture(repo, abort.signal, id)
  return importRun(repo)
}

/** Remove from Screens (sc-app-screen-menu): the page's captures leave Screens in every mode, with no confirm; Capture again
 *  leaves the page out, and the app's code is untouched. Undo (the toast) puts it back as it was (D099). */
export function removeScreen(repo: Repo, id: string) {
  if (active.has(repo.id)) throw new Error('Declar is capturing. Remove it when the capture ends.')
  const run = importRun(repo)
  const item = run?.captures.find(c => c.id === id)
  if (!run || !item) throw new Error('That capture is gone. Capture again.')
  const captures = run.captures.filter(c => c.path === item.path), added = run.added?.find(page => page.path === item.path)
  save(repo, { ...run, captures: run.captures.filter(c => c.path !== item.path), added: (run.added ?? []).filter(page => page.path !== item.path),
    removed: [...(run.removed ?? []).filter(page => page.path !== item.path), { path: item.path, captures, ...(added ? { added } : {}) }] })
  return { run: importRun(repo)!, name: captures[0].name, path: item.path }
}
export function restoreScreen(repo: Repo, path: string) {
  const run = importRun(repo)
  const page = run?.removed?.find(item => item.path === path)
  if (!run || !page) throw new Error('That screen is already back.')
  save(repo, { ...run, captures: [...run.captures.filter(c => c.path !== path), ...page.captures], added: page.added ? [...(run.added ?? []), page.added] : run.added,
    removed: run.removed!.filter(item => item.path !== path) })
  return importRun(repo)!
}

/** Add a screen (sc-review-add): a page link-following can't reach (one behind a menu) joins the captures, in the first mode,
 *  and is captured at once. Its address is kept as a path, so it follows the app to whatever port it runs on next. */
export function addScreen(repo: Repo, address: string, name?: string) {
  const run = importRun(repo)
  if (!run?.url) throw new Error('Import from code first.')
  let target: URL
  try { target = new URL(address.trim(), run.url) } catch { throw new Error('Enter the page’s address, like ' + new URL('/settings', run.url).href + '.') }
  if (!/^https?:$/.test(target.protocol)) throw new Error('Enter the page’s address, like ' + new URL('/settings', run.url).href + '.')
  const path = pagePath(target)
  const modes = run.source.modes.length > 1 ? run.source.modes : modesOf(readSystem(repo).system)
  const mode = modes[0] || 'Light'
  if (run.captures.some(c => c.path === path && c.mode === mode)) throw new Error('This screen is already on Screens.')
  let n = run.captures.length
  while (run.captures.some(c => c.id === 'p' + n + '-' + modeSlug(mode))) n++
  const id = 'p' + n + '-' + modeSlug(mode)
  const page = { path, name: name?.trim() || nameOf(path) }, dark = modes.find(item => item !== mode && /dark/i.test(item))
  const light: Capture = { id, ...page, mode, status: 'waiting' }
  // A real address of a page that waited for one takes its place: "/blog/[slug]"
  const stands = (c: Capture) => c.why === 'address' && !!pageAt(path, [{ path: c.path, file: '' }])
  save(repo, { ...run, added: [...(run.added ?? []).filter(item => item.path !== path), page], captures: [...run.captures.filter(c => !stands(c)), light, ...(dark ? [besideOf(light, dark)] : [])] })
  return retryCapture(repo, id)
}

/** Capture again: every page, with the same answer as before. */
/** A run that only captures the app's screens: its own conversation, the same ask before anything runs (D031) */
function captureRun(repo: Repo): ImportRun {
  const thread: Thread = { id: randomUUID(), title: 'Capture your screens', provider: getSettings().profile.provider, created: new Date().toISOString(),
    messages: [{ role: 'user', text: 'Capture my app’s screens.' }] }
  const dev = devScripts(repo)[0]
  const run: ImportRun = { thread: thread.id, started: thread.created, finished: new Date().toISOString(), status: 'asking', folder: home(repo.path), captures: [], steps: [],
    questions: [], changes: [], summary: 'I’ll capture your app’s pages so Screens shows them.', source: { file: '', kind: 'css', tokens: 0, colors: 0, modes: modesOf(readSystem(repo).system) } as ImportRun['source'],
    command: dev?.command, script: dev?.script, ask: dev ? 'run' : 'url', ...(dev && notInstalled(repo) ? { install: dev.manager + ' install' } : {}) }
  saveThread(repo, thread)
  return save(repo, run)
}

export function captureAgain(repo: Repo, open?: string, fromBehind?: boolean, merged?: { number: number; text: string }) {
  if (active.has(repo.id)) throw new Error('Declar is already capturing.')
  // Decided overnight (20 Dec, journey sims round 1): an app whose system came in another way (the first run's import, the
  // Library, Figma) has no import run, so Preview's Capture screens starts one that only captures: same ask, nothing read again
  const existing = importRun(repo)
  const run = existing ?? captureRun(repo)
  if (!existing) open = run.thread
  // Declar ran the app before, unless you gave an address: an address step stays, the others go each time, so what was asked and
  // never answered isn't taken for an address (test round 9, Vera: it opened a port where nothing ran any more). An address where
  // nothing answered last time isn't opened again: Declar asks to run the app
  const dead = run.steps.some(step => step.bad && /^nothing answers at /.test(step.value ?? '')) && !!devScript(repo, run.script)
  const gave = !!run.url && !dead && run.steps.some(step => /^(Using |Found the app)/.test(step.text)), started = run.steps.some(step => step.text.startsWith('Started '))
  // Try again from the import's own conversation (a capture failed there) stays in it, as that conversation's next step
  // Capture from "Your app changed" (sc-review-changed) adds its line to the conversation open, the import's own included
  if (open === run.thread && !fromBehind) {
    delete run.recapture
    hold(run)
    run.steps = run.steps.filter(step => !/^(Started|Captured|Couldn’t capture|Skipped|Stopped)/.test(step.text) && !step.bad)
    run.status = 'asking'
    run.ask = gave || !devScript(repo, run.script) ? 'url' : 'run'
    save(repo, run)
    if (started && run.trusted && devScript(repo, run.script)) return answerImport(repo, { choice: 'run' })
    if (gave) return answerImport(repo, { choice: 'url', url: run.url })
    return run
  }
  // The conversation open now gets the line at the end; with none open, Capture again opens its own
  let thread = open ? threads(repo).find(item => item.id === open) : undefined
  if (!thread) {
    thread = { id: randomUUID(), title: 'Capture again', provider: getSettings().profile.provider, created: new Date().toISOString(), messages: [] }
    saveThread(repo, thread)
  }
  const dir = captureDir(dataPath, repo)
  const before: Record<string, string> = {}
  for (const item of run.captures) if (item.status === 'done' && item.file) { const pixels = pixelsOf(join(dir, item.file)); if (pixels) before[item.path + '\n' + item.mode] = pixels }
  const { steps, status, finished, captures, ask, error, output, install } = run
  const history = run.recapture?.history ?? { steps, status, started: run.started, finished, captures, ask, error, output, install }
  // Behind the repo's HEAD when it began (sc-review-behind): its closing message says the app changed (sc-review-changed)
  let since: ReturnType<typeof sinceCapture>
  try { since = sinceCapture(repo, run.captures) } catch { since = undefined }
  run.recapture = { thread: thread.id, started: new Date().toISOString(), history, before, ...(since?.count ? { behind: since.count, from: since.from } : {}), ...(merged ? { merged } : {}) }
  delete run.afterMerge
  run.started = run.recapture.started
  delete run.finished
  hold(run)
  run.steps = run.steps.filter(step => !/^(Started|Captured|Couldn’t capture|Skipped|Stopped|Found the app|Installed)/.test(step.text) && !step.bad)
  run.status = 'asking'
  run.ask = gave || !devScript(repo, run.script) ? 'url' : 'run'
  save(repo, run)
  // Pressed again with "Don't ask again for this project" left off, Declar asks before it runs the app, as Screens says it does
  // (test round 9, Maya and Elif). A merge or "Your app changed" still goes on with the answer it has
  if (started && (run.trusted || fromBehind || merged) && devScript(repo, run.script)) return answerImport(repo, { choice: 'run' })
  // An address you gave is opened again; an app Declar started is asked about, never looked for where it no longer runs
  if (gave) return answerImport(repo, { choice: 'url', url: run.url })
  return run
}

/** A PNG's pixels, as a hash: its header and its inflated image data (two captures of the same pixels match) */
export function pixelsOf(file: string) {
  let data: Buffer
  try { data = readFileSync(file) } catch { return undefined }
  const hash = createHash('sha256')
  const idat: Buffer[] = []
  for (let at = 8; at + 8 <= data.length;) {
    const length = data.readUInt32BE(at), type = data.toString('latin1', at + 4, at + 8)
    const body = data.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') hash.update(body)
    if (type === 'IDAT') idat.push(body)
    at += 12 + length
  }
  try { hash.update(inflateSync(Buffer.concat(idat))) } catch { return undefined }
  return hash.digest('hex')
}

/** "Make a type scale now": once the import is applied, a second pending change turns the font sizes into tokens and swaps the code. */
export function afterImportApplied(repo: Repo) {
  const run = importRun(repo)
  if (!run || run.typeScale || run.questions.find(q => q.kind === 'fontsize')?.answer !== 'scale') return
  const { system } = readSystem(repo)
  const draft = typeScaleDraft(system, sources(repo))
  if (!draft) return
  const proposal = draftProposal(repo, draft, 'Declar')
  run.typeScale = proposal.id
  save(repo, run)
  const thread = threads(repo).find(item => item.id === run.thread)
  if (thread) {
    thread.messages.push({ role: 'assistant', text: 'Drafted the type scale: ' + draft.title.replace('Make a type scale of ', '') + ' become tokens in Typography, and each place in the code reads its token. It’s a second change on the right.', proposals: [proposal.id] })
    saveThread(repo, thread)
  }
}

/** An answer to one of Declar's questions redraws the pending change. */
export function answerQuestion(repo: Repo, id: string, answer: string) {
  const run = importRun(repo)
  const question = run?.questions.find(q => q.id === id)
  if (!run || !question || !question.options.some(o => o.id === answer)) throw new Error('That question is no longer open.')
  question.answer = answer
  let changes = structuredClone(run.changes)
  for (const q of run.questions) {
    if (q.kind === 'type' && q.answer === 'replace' && q.token && q.keys) changes.push({ kind: 'token', id: q.keys[0], value: q.token })
    if (q.kind === 'mode' && q.answer === 'leave' && q.mode) {
      const current = modesOf(readSystem(repo).system)
      changes = changes.flatMap((c): Change[] => {
        if (c.kind === 'modes') { const left = (c.value ?? []).filter(m => m !== q.mode); return left.join('\n') === current.join('\n') ? [] : [{ ...c, value: left.length > 1 ? left : null }] }
        if (c.kind === 'token' && c.value?.modes) { const modes = { ...c.value.modes } as Record<string, unknown>; delete modes[q.mode!]; const { modes: _, ...rest } = c.value; return [{ ...c, value: { ...rest, ...(Object.keys(modes).length ? { modes } : {}) } as Token }] }
        return [c]
      })
    }
  }
  if (run.proposal) reviseProposal(repo, run.proposal, { title: 'Import the styles in this repo', rationale: workspace(repo).proposals.find(p => p.id === run.proposal)?.rationale ?? 'Import from code.', changes })
  return save(repo, run)
}

// ---------- What the proposal page shows: the new tokens by area, each with its values, its variable and how often the code reads it
export type ImportRow = { key: string; type: string; status: 'new' | 'changed' | 'mode'; values: string[]; swatches: (string | undefined)[]; /** Each mode's color as the Color page writes it; `values` keeps it as the source does */ hex?: (string | undefined)[]; /** Each mode's value as a row draws it (shared/preview.ts) */ previews?: (Preview | undefined)[]; variable: string; used: number; area: string; /** The file it came from, when the import read more than one */ file?: string }
export function importDetail(repo: Repo) {
  const run = importRun(repo)
  const ws = workspace(repo)
  const proposal = ws.proposals.find(p => p.id === run?.proposal)
  if (!run || !proposal) return undefined
  // Once applied, the system already holds these tokens, and what later versions added: count against the system as it was before the change
  const base = systemAt(ws.system, ws.proposals, proposal)
  const after = applyChanges(base, proposal.changes)
  const modes = modesOf(after)
  const files = sources(repo)
  const reads = new Map<string, number>()
  for (const { text } of files) for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) reads.set(m[1], (reads.get(m[1]) ?? 0) + 1)
  const rows: ImportRow[] = []
  for (const change of proposal.changes) {
    if (change.kind !== 'token' || !change.value) continue
    const token = after.tokens[change.id]
    const before = base.tokens[change.id]
    if (before && JSON.stringify(before) === JSON.stringify(token)) continue
    // D091 rule 4, as every import path counts it: a token that only gains a Figma id or a used-in-code link isn't a row;
    // one that only gains a value for a new mode is labeled with that mode, not as a change
    const how = before ? howChanged(before, token, modesOf(base)) : 'value'
    if (how === 'same') continue
    const shown = (modes.length ? modes : ['']).map((mode, i) => i === 0 || !!(token.modes && mode in token.modes))
    const previews = (modes.length ? modes : ['']).map((mode, i) => shown[i] ? previewOf(after.tokens, change.id, i ? mode : undefined) : undefined)
    // A composite (a text style, a shadow) reads as its preview's words, never as its raw value
    const values = (modes.length ? modes : ['']).map((mode, i) => !shown[i] ? '' : token.type === 'color' ? tokenValue(token, i ? mode : undefined) : previews[i]!.text || (previews[i]!.kind === 'plain' ? tokenValue(token, i ? mode : undefined) : ''))
    const swatches = (modes.length ? modes : ['']).map((mode, i) => {
      if (token.type !== 'color' || (i > 0 && !(token.modes && mode in token.modes))) return undefined
      try { const rgb = toRgb(resolveToken(after.tokens, change.id, i ? mode : undefined).value as DtcgColor); return rgb ? 'rgba(' + [rgb.r, rgb.g, rgb.b].map(c => Math.round(c * 255)).join(',') + ',' + rgb.a + ')' : undefined } catch { return undefined }
    })
    const hex = token.type !== 'color' ? undefined : (modes.length ? modes : ['']).map((mode, i) => { if (!shown[i]) return undefined; try { return shownHex(resolveToken(after.tokens, change.id, i ? mode : undefined).value as DtcgColor) } catch { return undefined } })
    rows.push({ key: change.id, type: token.type, status: !before ? 'new' : how === 'mode' ? 'mode' : 'changed', values, swatches, ...(hex ? { hex } : {}), previews, variable: codeVariable(change.id, token), used: reads.get(codeVariable(change.id, token)) ?? 0, area: areaName(change.id, token), ...(run.source.from?.[change.id] ? { file: run.source.from[change.id] } : {}) })
  }
  // The colors written in the source file itself: distinct values
  const literals = new Set<string>()
  let text = ''
  for (const file of run.source.files ?? [run.source.file]) if (file.endsWith('.css')) try {
    let body = readFileSync(join(repo.path, file), 'utf8')
    // The lines later versions wrote in it read as they did before them
    if (proposal.status === 'applied') for (const later of appliedSince(ws.proposals, proposal, true)) for (const change of later.changes) if (change.kind === 'code' && change.id === file) for (const edit of change.value?.edits ?? []) body = body.replace(edit.after, () => edit.before)
    text += body + '\n'
  } catch { /* moved */ }
  for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\([^()]*\)/gi)) { const c = readColor(m[0]); const rgb = c && toRgb(c); if (rgb) literals.add(hexOf(rgb) + rgb.a.toFixed(2)) }
  const sizes = new Set<string>(), radii = new Set<string>()
  for (const { path, text: body } of files) if (/\.(css|scss)$/.test(path)) {
    for (const m of body.matchAll(/font-size\s*:\s*([\d.]+(?:px|rem))/g)) sizes.add(m[1])
    for (const m of body.matchAll(/border-radius\s*:\s*([\d.]+(?:px|rem))\s*[;}]/g)) radii.add(m[1])
  }
  const colorRows = rows.filter(r => r.type === 'color')
  const known = Object.values(base.tokens).filter(t => t.type === 'color').length
  return {
    proposal: proposal.id, status: proposal.status, modes, source: run.source,
    newModes: modes.filter(mode => !modesOf(base).includes(mode)),
    counts: { modeColors: colorRows.filter(r => r.status === 'mode').length, colors: colorRows.length, newColors: colorRows.filter(r => r.status === 'new').length, changedColors: colorRows.filter(r => r.status === 'changed').length, keptColors: known - colorRows.filter(r => r.status === 'changed').length, distinctColors: literals.size, typeTokens: rows.filter(r => r.area === 'Typography').length, fontSizes: sizes.size, radii: radii.size, radiusTokens: rows.filter(r => r.area === 'Radius').length, tokens: rows.length },
    areas: ['Color', 'Typography', 'Spacing', 'Radius', 'Other'].map(area => ({ area, rows: rows.filter(r => r.area === area) })).filter(a => a.rows.length)
  }
}
function areaName(key: string, token: Token) {
  if (token.type === 'color') return 'Color'
  if (token.type === 'typography' || token.type === 'fontFamily' || token.type === 'fontWeight') return 'Typography'
  if (/(^|[.-])(radius|radii|rounded|corner)|^r\./i.test(key)) return 'Radius'
  if (/(^|[.-])(space|spacing|spacer|gap|gutter|inset|padding|margin)/i.test(key)) return 'Spacing'
  return 'Other'
}
