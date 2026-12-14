// Capturing the app's real pages (D029): Declar starts the app with the repo's own dev script, finds its pages from the
// links on the first one, and photographs each in Light (and Dark when the system has it) with Playwright. In each
// capture it marks what the page uses: the system's tokens (rules that read them, counted on visible elements), the
// system's components, and values written out where a token fits (Check's findings), with where they sit on the image.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Repo } from '../shared/workspace.ts'

// ---------- The dev script
export type DevScript = { command: string; manager: string; script: string; /** What package.json runs for it */ line: string; /** Storybook: components only, not the app */ storybook?: boolean }
// A script whose command starts a dev server (build questions, usability rerun 7c80981: vite, next dev, astro dev, nuxt dev,
// remix dev, webpack serve, react-scripts start, storybook dev)
const devServer = /(?:^|[\s;&|(])(?:vite(?![\w-]|\s+(?:build|preview|optimize))|next\s+dev|astro\s+dev|nuxt\s+dev|nuxi\s+dev|remix\s+dev|webpack\s+serve|webpack-dev-server|react-scripts\s+start|storybook\s+dev|start-storybook)/

/** The scripts that start the app: the "dev" (or start, serve) script alone when there is one; otherwise every script whose
 *  command starts a dev server, the app's before Storybook's */
export function devScripts(repo: Repo): DevScript[] {
  let pkg: { scripts?: Record<string, string>; packageManager?: unknown }
  try { pkg = JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')) } catch { return [] }
  const scripts = Object.entries(pkg.scripts ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  const manager = managerOf(repo, pkg)
  const of = ([script, line]: [string, string]): DevScript => ({ manager, script, line, command: manager + ' run ' + script, ...(/storybook/.test(line) ? { storybook: true } : {}) })
  const plain = ['dev', 'start', 'serve'].map(name => scripts.find(([key]) => key === name)).find(Boolean)
  if (plain) return [of(plain)]
  const found = scripts.filter(([, line]) => devServer.test(line)).map(of)
  return [...found.filter(item => !item.storybook), ...found.filter(item => item.storybook)]
}
/** The repo's package manager (build questions, 13 Dec 17:32): package.json "packageManager" first ("pnpm@9.1.0"), else the
 *  lockfile (pnpm-lock.yaml, yarn.lock, bun.lock or bun.lockb, package-lock.json), else npm */
export function managerOf(repo: Repo, pkg: { packageManager?: unknown }) {
  const named = typeof pkg.packageManager === 'string' ? /^(npm|pnpm|yarn|bun)@/.exec(pkg.packageManager)?.[1] : undefined
  if (named) return named
  const has = (file: string) => existsSync(join(repo.path, file))
  return has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
}
/** The app's packages aren't installed: no node_modules folder next to its package.json */
export const notInstalled = (repo: Repo) => existsSync(join(repo.path, 'package.json')) && !existsSync(join(repo.path, 'node_modules'))

/** Installs the app's packages with its own manager, in its folder. Rejects with the last error line, and the output. */
export function installPackages(repo: Repo, manager: string, signal: AbortSignal, timeout = 600000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(manager, ['install'], { cwd: repo.path, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0', CI: '1' } })
    let output = '', settled = false
    const stop = () => { try { if (child.pid) process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') } }
    const done = (error?: string) => { if (settled) return; settled = true; clearTimeout(timer); if (error) { stop(); reject(Object.assign(new Error(error), { output })) } else resolve() }
    const timer = setTimeout(() => done(manager + ' install took over ' + Math.round(timeout / 60000) + ' minutes'), timeout)
    signal.addEventListener('abort', () => done('Stopped'), { once: true })
    const read = (data: Buffer) => { output = (output + data.toString()).replace(ansi, '').slice(-8000) }
    child.stdout!.on('data', read); child.stderr!.on('data', read)
    child.once('error', error => done((error as NodeJS.ErrnoException).code === 'ENOENT' ? manager + ' isn’t installed' : error.message))
    child.once('exit', code => code ? done(reason(output) || manager + ' install exited with code ' + code) : done())
  })
}

/** The script that starts the app: the one picked, else the first */
export function devScript(repo: Repo, script?: string): DevScript | undefined {
  const all = devScripts(repo)
  return all.find(item => item.script === script) ?? all[0]
}

export type Running = { url: string; child: ChildProcess; stop: () => void }
const ansi = /\u001b\[[0-9;]*[A-Za-z]/g

/** Starts the dev script and resolves with the address it prints, once it answers. Rejects with the reason it stopped. */
export function startApp(repo: Repo, dev: DevScript, signal: AbortSignal, timeout = 60000): Promise<Running> {
  return new Promise((resolve, reject) => {
    const child = spawn(dev.manager, ['run', dev.script], { cwd: repo.path, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', CI: '1' } })
    let output = '', settled = false
    const stop = () => { try { if (child.pid) process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') } }
    // The error carries the output, which the conversation folds under "see what I did" (build questions, 13 Dec 17:32)
    const fail = (reason: string) => { if (settled) return; settled = true; clearTimeout(timer); stop(); reject(Object.assign(new Error(reason), { output })) }
    const timer = setTimeout(() => fail('No address after ' + Math.round(timeout / 1000) + 's'), timeout)
    signal.addEventListener('abort', () => fail('Stopped'), { once: true })
    const read = (data: Buffer) => {
      output = (output + data.toString()).replace(ansi, '').slice(-8000)
      const found = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+[^\s'"]*/.exec(output)
      if (!found || settled) return
      const url = found[0].replace('0.0.0.0', 'localhost').replace(/[.,;)]+$/, '')
      void waitFor(url, signal).then(() => { if (settled) return; settled = true; clearTimeout(timer); resolve({ url, child, stop }) }, error => fail((error as Error).message))
    }
    child.stdout!.on('data', read); child.stderr!.on('data', read)
    child.once('error', error => fail((error as NodeJS.ErrnoException).code === 'ENOENT' ? dev.manager + ' isn’t installed' : error.message))
    child.once('exit', code => fail(reason(output) || dev.command + ' exited' + (code ? ' with code ' + code : '')))
  })
}

// ---------- An app that is already running
// Before starting the dev script, Declar looks for the repo's own server already listening (the person often has npm run dev
// open in a terminal): a process whose working folder is inside the repo and that answers on its port. lsof is on macOS and most
// Linux; where it is missing, nothing is found and the dev script runs as before.
export async function runningApp(repo: Repo): Promise<string | undefined> {
  const listing = await out('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'])
  if (!listing) return undefined
  const ports = new Map<number, Set<number>>()
  let pid = 0
  for (const line of listing.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid && pid !== process.pid) { const port = Number(/:(\d+)$/.exec(line)?.[1]); if (port) ports.set(pid, (ports.get(pid) ?? new Set()).add(port)) }
  }
  const root = realpath(repo.path)
  for (const [owner, set] of ports) {
    const cwd = /\nn(.+)/.exec('\n' + (await out('lsof', ['-a', '-p', String(owner), '-d', 'cwd', '-Fn']) ?? ''))?.[1]
    if (!cwd || !(realpath(cwd) + '/').startsWith(root + '/')) continue
    for (const port of [...set].sort((a, b) => a - b)) {
      const url = 'http://localhost:' + port + '/'
      if (await answers(url)) return url
    }
  }
  return undefined
}
/** A port the dev script found taken: when what holds it answers like a web app, that is most likely this app, already running. */
export async function heldPort(error: string): Promise<string | undefined> {
  const port = /(?:EADDRINUSE :|Port )(\d{2,5})/.exec(error)?.[1]
  if (!port) return undefined
  const url = 'http://localhost:' + port + '/'
  return await answers(url) ? url : undefined
}
async function answers(url: string) {
  try { const res = await fetch(url, { signal: AbortSignal.timeout(2500) }); return res.status < 500 && /html/i.test(res.headers.get('content-type') ?? '') } catch { return false }
}
function realpath(path: string) { try { return realpathSync(path) } catch { return path } }
function out(file: string, args: string[]) {
  return new Promise<string | undefined>(done => execFile(file, args, { timeout: 4000, maxBuffer: 4_000_000 }, (error, stdout) => done(error && !stdout ? undefined : stdout)))
}

/** The line that says why a dev server stopped, shortened: EADDRINUSE :4370, or the last error line. */
export function reason(output: string) {
  const inUse = /EADDRINUSE[^\d]*(?:[\w.:[\]]*?:)?(\d{2,5})/.exec(output)
  if (inUse) return 'EADDRINUSE :' + inUse[1]
  const port = /port (\d{2,5}) is (?:already )?in use/i.exec(output)
  if (port) return 'Port ' + port[1] + ' is in use'
  const line = output.split('\n').map(l => l.trim()).filter(l => /error|cannot|failed|not found/i.test(l)).pop()
  return line?.slice(0, 120)
}

async function waitFor(url: string, signal: AbortSignal) {
  for (let i = 0; i < 60; i++) {
    if (signal.aborted) throw new Error('Stopped')
    try { const res = await fetch(url, { signal: AbortSignal.timeout(3000) }); if (res.status < 500) return } catch { /* not yet */ }
    await new Promise(done => setTimeout(done, 500))
  }
  throw new Error(url + ' didn’t answer')
}

// ---------- The browser that takes the pictures (12 Dec: pixel-accurate captures without asking for Playwright)
// Declar ships playwright-core (no browser download) and drives a Chromium the computer already has: Google Chrome, then
// Microsoft Edge, both real Chromium, so a capture renders as the app does there. A Playwright install (Declar's own browsers,
// or the repo's Playwright, often there for tests) is the next choice. Only with none of these does Declar say what to install.
type Browser = { newContext: (options: object) => Promise<any>; close: () => Promise<void> }
export async function browser(repo: Repo): Promise<Browser> {
  const tries: { place: string; name: string; channel?: string }[] = [
    { place: import.meta.url, name: 'playwright-core', channel: 'chrome' },
    { place: import.meta.url, name: 'playwright-core', channel: 'msedge' },
    { place: import.meta.url, name: 'playwright-core' },
    ...['playwright', '@playwright/test', 'playwright-core'].map(name => ({ place: pathToFileURL(join(repo.path, 'package.json')).href, name }))
  ]
  let lastError = 'Declar needs Google Chrome or Microsoft Edge to photograph the pages.'
  for (const item of tries) {
    let path: string
    try { path = createRequire(item.place).resolve(item.name) } catch { continue }
    const module = await import(pathToFileURL(path).href)
    const chromium = module.chromium ?? module.default?.chromium
    if (!chromium) continue
    try { return await chromium.launch({ headless: true, ...(item.channel ? { channel: item.channel } : {}) }) } catch (error) {
      if (item.channel) continue
      const message = (error as Error).message
      if (!/Executable doesn.t exist|install/i.test(message)) lastError = message.split('\n')[0]
    }
  }
  throw new Error(lastError)
}

// ---------- One capture
export type Box = { x: number; y: number }
export type Crop = { x: number; y: number; w: number; h: number }
export type Marks = {
  title: string
  tokens: { key: string; count: number }[]
  /** crop: the first instance's rectangle in pixels of the 1440x900 screen, and bg the surface it sits on (the nearest opaque
   *  background behind it), so the component pages show it as it really appears (sc-components, sc-component) */
  components: { name: string; count: number; at?: Box; crop?: Crop; bg?: string
    /** Each variant found on the screen: how many, and its first instance (sc-component "Variants in your app") */ variants?: { word: string; count: number; crop: Crop; bg: string }[]
    /** The tokens the rules that style it read, aliases resolved (sc-component "Tokens") */ tokens?: string[]
    /** Every variant word the source names, found here or not */ words?: string[] }[]
  findings: { id: string; label: string; why: string; at?: Box }[]
}
export type Probe = { vars: Record<string, string>
  /** A token that points at others (color.action → color.brand): an element reading it uses those too (usability recheck-3378320) */ through?: Record<string, string[]>; components: { name: string; selector: string; /** The variant prop's words, the default last-resort (sc-component) */ variants?: { words: string[]; fallback?: string } }[]; findings: { id: string; label: string; why: string; selectors: string[] }[] }

export const viewport = { width: 1440, height: 900 }

/** Pages linked from the first one, same origin, the first one first. Hash routes count as pages. */
/** A page's path as capture keys it: a hash route is part of it ("/#/settings"), but "#/" alone is the page itself, so "/"
 *  and "/#/" are one page (design questions, 14 Dec 09:00, D104) */
export function pagePath(target: URL) {
  return target.pathname + (target.hash.startsWith('#/') && target.hash !== '#/' ? target.hash : '')
}

/** The app's own custom properties that read a token's variable (`--blue: var(--action-primary)`) use that token too: they join
 *  the probe's variables, through any chain of them, so a rule reading --blue counts for action.primary (design questions,
 *  14 Dec 09:00, D104). Only a value that is one var() (a fallback allowed) is an alias. */
export function withAliases(vars: Record<string, string>, css: string[]) {
  const out = { ...vars }
  const alias = new Map<string, string>()
  for (const text of css) for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*(?:,[^;{}]*)?\)\s*(?:!important\s*)?(?=[;}])/g)) if (!Object.hasOwn(vars, m[1])) alias.set(m[1], m[2])
  for (const name of alias.keys()) {
    let at = name
    for (let i = 0; i < 12 && alias.has(at) && !Object.hasOwn(vars, at); i++) at = alias.get(at)!
    if (Object.hasOwn(vars, at)) out[name] = vars[at]
  }
  return out
}

/** Each alias token's chain of targets in a system's tokens ({color.brand} → color.brand, and on), for Probe.through */
export function aliasChains(tokens: Record<string, { value?: unknown }>) {
  const ref = (value: unknown) => typeof value === 'string' && /^\{[^}]+\}$/.test(value) ? value.slice(1, -1) : undefined
  const out: Record<string, string[]> = {}
  for (const key of Object.keys(tokens)) {
    const chain: string[] = []
    for (let at = ref(tokens[key].value); at && Object.hasOwn(tokens, at) && !chain.includes(at) && at !== key && chain.length < 12; at = ref(tokens[at].value)) chain.push(at)
    if (chain.length) out[key] = chain
  }
  return out
}

/** The variant prop of a component's source, read narrowly (design answer 14 Dec 09:25; Props wait for react-docgen): the
 *  first prop typed as a union of two or more string literals, its words in source order, and its default from a destructuring
 *  `prop = 'word'`. Nothing else in the file is read. */
export function variantsIn(text: string): { prop: string; words: string[]; fallback?: string } | undefined {
  const m = /\b(\w+)\??\s*:\s*((?:['"][\w-]+['"]\s*\|\s*)+['"][\w-]+['"])/.exec(text)
  if (!m) return undefined
  const words = [...m[2].matchAll(/['"]([\w-]+)['"]/g)].map(w => w[1])
  const fallback = new RegExp('\\b' + m[1] + '\\s*=\\s*[\'"]([\\w-]+)[\'"]').exec(text)?.[1]
  return { prop: m[1], words, ...(fallback && words.includes(fallback) ? { fallback } : {}) }
}

export async function routes(page: any, url: string, limit: number): Promise<{ path: string; title: string }[]> {
  const origin = new URL(url).origin
  const links: { href: string; text: string }[] = await page.$$eval('a[href]', (anchors: HTMLAnchorElement[]) => anchors.map(a => ({ href: a.href, text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) })))
  const out = [{ path: pagePath(new URL(url)), title: '' }]
  for (const link of links) {
    let target: URL
    try { target = new URL(link.href) } catch { continue }
    if (target.origin !== origin || /\.(png|jpe?g|svg|pdf|zip|css|js|json|xml|txt|ico)$/i.test(target.pathname)) continue
    const path = pagePath(target)
    if (out.some(item => item.path === path)) continue
    out.push({ path, title: link.text })
    if (out.length >= limit) break
  }
  return out
}

export async function shoot(context: any, url: string, file: string, dark: boolean, probe: Probe, timeout = 30000): Promise<Marks> {
  const page = await context.newPage()
  try {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
    await page.goto(url, { waitUntil: 'load', timeout })
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
    // Themes switch on a class or attribute as often as on the system setting (shadcn/ui's .dark, data-theme)
    await page.evaluate((isDark: boolean) => {
      const root = document.documentElement
      if (isDark) { root.classList.add('dark'); root.dataset.theme = 'dark' } else { root.classList.remove('dark'); if (root.dataset.theme === 'dark') root.dataset.theme = 'light' }
    }, dark)
    await page.waitForTimeout(250)
    await page.screenshot({ path: file, type: 'png' })
    return await page.evaluate(mark, probe)
  } finally { await page.close() }
}

// Runs in the page. Kept free of outside names: Playwright sends its source.
function mark(probe: Probe): Marks {
  const W = innerWidth, H = innerHeight
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W && getComputedStyle(el).visibility !== 'hidden' }
  const at = (el: Element) => { const r = el.getBoundingClientRect(); return { x: Math.round(Math.min(W - 10, Math.max(10, r.left + Math.min(r.width / 2, 24))) / W * 1000) / 10, y: Math.round(Math.min(H - 10, Math.max(10, r.top + r.height / 2)) / H * 1000) / 10 } }
  const all = (selector: string) => { try { return [...document.querySelectorAll(selector)].filter(visible) } catch { return [] } }
  const counts = new Map<string, Set<Element>>()
  // Each component's elements, so the rules that style them name its tokens
  const compEls = probe.components.map(c => new Set(all(c.selector)))
  const compTokens = probe.components.map(() => new Set<string>())
  const rules: CSSStyleRule[] = []
  const walk = (list: CSSRuleList) => { for (const rule of [...list]) { if ('selectorText' in rule) rules.push(rule as CSSStyleRule); if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules) } }
  for (const sheet of [...document.styleSheets]) { try { walk(sheet.cssRules) } catch { /* another origin */ } }
  for (const rule of rules) {
    const text = rule.style.cssText
    const names = [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]).filter(name => probe.vars[name])
    if (!names.length || /^\s*(:root|html|\*)\s*$/.test(rule.selectorText)) continue
    const elements = all(rule.selectorText)
    // Counted per token, not per variable: an app alias (--color-action: var(--color-brand)) and the token's own variable add
    // up to one count for the token, each element once (usability recheck-3378320)
    for (const name of names) for (const key of [probe.vars[name], ...(probe.through?.[probe.vars[name]] ?? [])]) { const set = counts.get(key) ?? new Set(); elements.forEach(el => set.add(el)); counts.set(key, set) }
    compEls.forEach((set, i) => { if (elements.some(el => set.has(el))) for (const name of names) compTokens[i].add(probe.vars[name]) })
  }
  const tokens = [...counts].map(([key, set]) => ({ key, count: set.size })).filter(t => t.count).sort((a, b) => b.count - a.count)
  const surface = (el: Element) => { for (let node: Element | null = el.parentElement; node; node = node.parentElement) { const bg = getComputedStyle(node).backgroundColor; const alpha = /rgba?\([^)]*?,\s*([\d.]+)\)/.exec(bg)?.[1]; if (bg !== 'transparent' && (alpha === undefined ? /^rgb\(/.test(bg) : Number(alpha) >= 1)) return bg } return 'rgb(255, 255, 255)' }
  const box = (el: Element) => { const r = el.getBoundingClientRect(); const x = Math.max(0, Math.floor(r.left)), y = Math.max(0, Math.floor(r.top)); return { x, y, w: Math.max(1, Math.min(W, Math.ceil(r.right)) - x), h: Math.max(1, Math.min(H, Math.ceil(r.bottom)) - y) } }
  // A variant is the word in an element's class or a data-* attribute; an element with none is the prop's default (design
  // answer 14 Dec 09:25: Declar's own .d-btn is Secondary, .d-btn.primary Primary)
  const variantOf = (el: Element, words: string[], fallback?: string) => {
    const marks = [...el.classList, ...[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.value)].map(v => v.toLowerCase())
    return words.find(word => marks.some(m => m === word.toLowerCase() || m.endsWith('-' + word.toLowerCase()) || m.endsWith('--' + word.toLowerCase()))) ?? fallback
  }
  const components = probe.components.map((c, i) => {
    const els = [...compEls[i]]
    if (!els.length) return { name: c.name, count: 0 }
    const variants: { word: string; count: number; crop: ReturnType<typeof box>; bg: string }[] = []
    if (c.variants) for (const el of els) {
      const word = variantOf(el, c.variants.words, c.variants.fallback)
      if (!word) continue
      const seen = variants.find(v => v.word === word)
      if (seen) seen.count++; else variants.push({ word, count: 1, crop: box(el), bg: surface(el) })
    }
    return { name: c.name, count: els.length, at: at(els[0]), crop: box(els[0]), bg: surface(els[0]), ...(c.variants ? { words: c.variants.words } : {}), ...(variants.length ? { variants } : {}), ...(compTokens[i].size ? { tokens: [...compTokens[i]] } : {}) }
  }).filter(c => c.count)
  const findings = probe.findings.map(f => { const el = f.selectors.flatMap(all)[0]; return el ? { id: f.id, label: f.label, why: f.why, at: at(el) } : undefined }).filter((f): f is NonNullable<typeof f> => !!f)
  return { title: document.title, tokens, components, findings }
}

export function captureDir(dataPath: string, repo: Repo) {
  const dir = join(dataPath, 'workspaces', repo.id, 'captures')
  mkdirSync(dir, { recursive: true })
  return dir
}
