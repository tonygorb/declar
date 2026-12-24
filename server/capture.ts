// Capturing the app's real pages (D029): Declar starts the app with the repo's own dev script, finds its pages from the
// links on the first one, and photographs each in Light (and Dark when the system has it) with Playwright. In each
// capture it marks what the page uses: the system's tokens (rules that read them, counted on visible elements), the
// system's components, and values written out where a token fits (Check's findings), with where they sit on the image.
import { withoutSecrets } from '../shared/left-out.ts'
import type { Box as ShutIn } from './box.ts'
import { createServer } from 'node:net'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { here } from '../shared/platform.ts'
import { endsWithDeclar, inside, launch, stopTree, which, windows } from './platform.ts'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { find, type Candidate, type ChoicePics, type Pic } from './pictures.ts'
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
/** What a cleanup says when it needs them (sc-clean-packages, sc-clean-group-packages), after the reason, and its one button */
export function installFirst(repo: Repo, why: string, again: string) {
  let pkg = {}
  try { pkg = JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')) as object } catch { /* npm, then */ }
  return { text: why + ', because your app’s packages aren’t installed yet. Nothing was changed.\n\nRun ' + managerOf(repo, pkg) + ' install in its folder, then try again.',
    next: [{ icon: 'arrows-clockwise', label: 'Try again', action: 'again:' + again }] }
}

/** Installs the app's packages with its own manager, in its folder. Rejects with the last error line, and the output. */
export function installPackages(repo: Repo, manager: string, signal: AbortSignal, timeout = 600000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = launch(manager, ['install'])
    const child = spawn(start.file, start.args, { ...start.options, cwd: repo.path, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0', CI: '1' } })
    let output = '', settled = false
    endsWithDeclar(child)
    const stop = () => stopTree(child)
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
export function startApp(repo: Repo, dev: DevScript, signal: AbortSignal, timeout = 60000, env: Record<string, string> = {}, /** Runs it shut in */ box?: ShutIn): Promise<Running> {
  return new Promise((resolve, reject) => {
    const start = launch(dev.manager, ['run', dev.script])
    const at = box ? box.wrap(start) : start
    const child = spawn(at.file, at.args, { ...start.options, cwd: repo.path, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', CI: '1', ...env } })
    let output = '', settled = false
    endsWithDeclar(child)
    const stop = () => stopTree(child)
    // The error carries the output, which the conversation folds under "see what I did" (build questions, 13 Dec 17:32)
    const fail = (reason: string) => { if (settled) return; settled = true; clearTimeout(timer); stop(); reject(Object.assign(new Error(reason), { output })) }
    // A script that says its port is taken and doesn't end is a taken port too
    const timer = setTimeout(() => { const why = reason(output); fail(why && /^(EADDRINUSE|Port )/.test(why) ? why : 'No address after ' + Math.round(timeout / 1000) + 's') }, timeout)
    signal.addEventListener('abort', () => fail('Stopped'), { once: true })
    const read = (data: Buffer) => {
      output = (output + data.toString()).replace(ansi, '').slice(-8000)
      // An address in a line that says the port is taken is another program's, not one this script opened: Declar capturing itself
      // said it had started an app that never ran (22 Dec). The script then ends, and who holds the port is looked at (startOwn)
      const found = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+[^\s'"]*/.exec(output.split('\n').filter(line => !/EADDRINUSE|\bin use\b/i.test(line)).join('\n'))
      // Create React App says its address only when nothing in the app has a warning. Started on a port it was given, that is where it is
        ?? (env.PORT && /\breact-scripts\b/.test(dev.line) && /Compiled with warnings|webpack compiled with \d+ warning/.test(output) ? ['http://localhost:' + env.PORT] : null)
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
    if (!cwd || realpath(cwd) !== root && !inside(realpath(cwd), root)) continue
    for (const port of [...set].sort((a, b) => a - b)) {
      const url = 'http://localhost:' + port + '/'
      if (await answers(url)) return url
    }
  }
  return undefined
}
/** A port the dev script found taken: this app when the process holding it runs in this repo's folder, or when no folder can be read
 *  (no lsof). Another project's app is never captured as this one (test round 9, Tess: her pages showed another copy, still orange);
 *  the port that is free is where this app starts instead. */
export async function heldPort(repo: Repo, error: string): Promise<{ url: string } | { free: number } | undefined> {
  const port = /(?:EADDRINUSE :|Port )(\d{2,5})/.exec(error)?.[1]
  if (!port) return undefined
  const holders = (await out('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t']) ?? '').split('\n').filter(Boolean)
  const folders: string[] = []
  for (const pid of holders) { const cwd = /\nn(.+)/.exec('\n' + (await out('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']) ?? ''))?.[1]; if (cwd) folders.push(realpath(cwd) + '/') }
  if (folders.length && !folders.some(folder => folder.startsWith(realpath(repo.path) + '/'))) return { free: await freePort() }
  const url = 'http://localhost:' + port + '/'
  return await answers(url) ? { url } : undefined
}
/** Starts the app; when another project holds its port, starts it on a free one, as PORT asks (Next, Remix, Nuxt and most dev servers read it) */
export const startOwn = (repo: Repo, dev: DevScript, signal: AbortSignal) => startApp(repo, dev, signal).catch(async (error: Error) => {
  const held = await heldPort(repo, error.message)
  // Stop pressed while Declar looked at who holds the port
  if (signal.aborted) throw error
  if (held && 'free' in held) return startApp(repo, dev, signal, undefined, { PORT: String(held.free) })
  throw error
})
export const freePort = () => new Promise<number>((done, fail) => { const server = createServer(); server.once('error', fail); server.listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => done(port)) }) })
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
  // Create React App: "Something is already running on port 3000."
  const port = /port (\d{2,5}) is (?:already )?in use/i.exec(output) ?? /already running on port (\d{2,5})/i.exec(output)
  if (port) return 'Port ' + port[1] + ' is in use'
  // The package manager itself failed to load (journey sims round 5, F8: "Cannot find module …corepack…"): plain words in the
  // sentence; the raw line stays in the output, under see what I did
  if (/Cannot find module '[^']*[\\/](corepack|pnpm|yarn|npm)[\\/]/.test(output)) return 'the package manager couldn’t run on ' + here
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
export type Browser = { newContext: (options: object) => Promise<any>; close: () => Promise<void>; on: (event: 'disconnected', then: () => void) => unknown }
export async function browser(repo: Repo, args: string[] = [], /** A window for the person to use, in place of one nobody sees */ window = false): Promise<Browser> {
  const tries: { place: string; name: string; channel?: string; executablePath?: string }[] = [
    { place: import.meta.url, name: 'playwright-core', channel: 'chrome' },
    { place: import.meta.url, name: 'playwright-core', channel: 'msedge' },
    // Linux: the Chromium its own store installs
    ...['chromium', 'chromium-browser'].flatMap(name => { const executablePath = process.platform === 'linux' && which(name); return executablePath ? [{ place: import.meta.url, name: 'playwright-core', executablePath }] : [] }),
    { place: import.meta.url, name: 'playwright-core' },
    ...['playwright', '@playwright/test', 'playwright-core'].map(name => ({ place: pathToFileURL(join(repo.path, 'package.json')).href, name }))
  ]
  let lastError = 'Declar needs Google Chrome or Microsoft Edge to photograph the pages.', cause: unknown
  for (const item of tries) {
    let path: string
    try { path = createRequire(item.place).resolve(item.name) } catch { continue }
    const module = await import(pathToFileURL(path).href)
    const chromium = module.chromium ?? module.default?.chromium
    if (!chromium) continue
    try { return await chromium.launch({ headless: !window, args, ...(item.channel ? { channel: item.channel } : {}), ...(item.executablePath ? { executablePath: item.executablePath } : {}) }) } catch (error) {
      cause ??= error
      if (item.channel) continue
      const message = (error as Error).message
      if (!/Executable doesn.t exist|install/i.test(message)) lastError = message.split('\n')[0]
    }
  }
  throw new Error(lastError, { cause })
}

// ---------- One capture
export type Box = { x: number; y: number }
export type Crop = { x: number; y: number; w: number; h: number }
export type Marks = { /** The page's own heading, when it has one short one */ heading?: string;
  title: string
  /** boxes: the elements that read the token (the winning declaration only), up to 50 in reading order, each named by its
   *  component or its tag and the property that reads it, so a token's Used on row opens the spotlight viewer (design 14 Dec 11:19) */
  tokens: { key: string; count: number; boxes?: { crop: Crop; el: string; prop: string }[] }[]
  /** crop: the first instance's rectangle in pixels of the 1440x900 screen, and bg the surface it sits on (the nearest opaque
   *  background behind it), so the component pages show it as it really appears (sc-components, sc-component) */
  components: { name: string; count: number; /** On the page with nothing of its own to show, like a dialog nobody opened */ closed?: number; /** Not seen, where Declar couldn't have known it: never called missing */ unsure?: boolean; at?: Box; crop?: Crop; bg?: string
    /** Each variant found on the screen: how many, and its first instance (sc-component "Variants in your app") */ variants?: { word: string; count: number; crop?: Crop; bg?: string }[]
    /** The tokens the rules that style it read, aliases resolved (sc-component "Tokens") */ tokens?: string[]
    /** Every instance on the screen (up to 50) and its variant, so a screen opened from Used on rings each one (sc-component-used-on) */ boxes?: { crop: Crop; word?: string }[]
    /** Every variant word the source names, found here or not, and the prop that takes them */ words?: string[]; prop?: string
    /** Its picture, whole and sharp, taken on this page (server/pictures.ts), and each choice of its look seen here */ pic?: Pic; choices?: ChoicePics }[]
  findings: { id: string; label: string; why: string; at?: Box }[]
  /** The page answered with an HTTP error (a 500 under Next.js's error dialog): the shot is kept, since the error is about the
   *  app, but it isn't the page's design, so Screens says so instead of "No findings" (journey sims round 2) */ http?: number
}
export type Probe = { vars: Record<string, string>
  /** A token that points at others (color.action → color.brand): an element reading it uses those too (usability recheck-3378320) */ through?: Record<string, string[]>; components: { name: string; selector: string; /** The function the app's code draws it with (Button), found exactly in React's development build */ drawn?: string; /** Its source is React's (.jsx, .tsx), so what React recorded decides */ react?: true; /** It draws an icon itself */ icon?: true; /** React won't record it under its own name */ unnamed?: true; /** The variant prop's words, the default last-resort (sc-component) */ variants?: { prop?: string; words: string[]; fallback?: string }; /** Its look props with the words each takes (variant, size), for its pictures */ choices?: { prop: string; words: string[]; fallback?: string }[] }[]; findings: { id: string; label: string; why: string; selectors: string[] }[] }

export const viewport = { width: 1440, height: 900 }

/** Pages linked from the first one, same origin, the first one first. Hash routes count as pages. */
/** A page's path as capture keys it: a hash route is part of it ("/#/settings"), but "#/" alone is the page itself, so "/"
 *  and "/#/" are one page (design questions, 14 Dec 09:00, D104) */
export function pagePath(target: URL) {
  // "//other.site/x" read again beside the app's address would be another site: the path never names one
  return target.pathname.replace(/^[/\\]+/, '/') + (target.hash.startsWith('#/') && target.hash !== '#/' ? target.hash : '')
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

export async function routes(page: any, url: string, limit: number): Promise<{ path: string; title: string }[]> {
  const origin = new URL(url).origin
  const links: { href: string; text: string }[] = await page.$$eval('a[href]', (anchors: HTMLAnchorElement[]) => anchors.map(a => {
    // A menu's words name its page, without the count beside them ("Approvals 3"); a link in the text ("Read more") doesn't
    const walk = document.createTreeWalker(a, NodeFilter.SHOW_TEXT)
    let text = ''
    if (a.closest('nav, aside, header, footer, [role="navigation"], [class*="nav" i], [class*="side" i], [class*="menu" i]')) while (!text && walk.nextNode()) { const part = (walk.currentNode.textContent || '').trim().replace(/\s+/g, ' '); if (/\p{L}{2}/u.test(part)) text = part.slice(0, 40) }
    return { href: a.href, text }
  }))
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

export async function shoot(context: any, url: string, file: string, dark: boolean, probe: Probe, timeout = 30000,
  /** opened: the page stands and is about to be kept, unless this throws; taken: its picture and marks are done, and it is still open */ also?: { opened?: (page: any, http: number, errors: string[]) => Promise<void>; taken?: (page: any, marks: Marks, found: Candidate[][]) => Promise<void> }): Promise<Marks> {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => { if (errors.length < 5) errors.push(withoutSecrets(error.message.split('\n')[0].slice(0, 4000)).slice(0, 300)) })
  try {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
    const answer = await page.goto(url, { waitUntil: 'load', timeout })
    const http: number = answer?.status() ?? 0
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
    // Themes switch on a class or attribute as often as on the system setting (shadcn/ui's .dark, data-theme)
    await page.evaluate((isDark: boolean) => {
      const root = document.documentElement
      if (isDark) { root.classList.add('dark'); root.dataset.theme = 'dark' } else { root.classList.remove('dark'); if (root.dataset.theme === 'dark') root.dataset.theme = 'light' }
    }, dark)
    // Next.js draws its dev tools badge over every page in development and animates it as it compiles; it isn't the app's
    // design, so it leaves the shot (its error dialog, which is about the app, stays)
    await page.evaluate(() => {
      for (const portal of document.querySelectorAll('nextjs-portal'))
        for (const badge of portal.shadowRoot?.querySelectorAll('[data-next-badge-root]') ?? []) ((badge.closest('[data-nextjs-toast]') ?? badge) as HTMLElement).style.visibility = 'hidden'
    }).catch(() => undefined)
    await page.waitForTimeout(250)
    // A page that is still moving (a typing terminal, a carousel, a toast) would look different on every capture. As Playwright's
    // toHaveScreenshot does: animations stopped, caret hidden, and shots taken until two in a row match. The shots are a second
    // apart, so a page that changes on a timer (a terminal typing a line every 500ms) can't match between two of its steps; at most 8s
    const shot = () => page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }) as Promise<Buffer>
    let last = await shot()
    for (const until = Date.now() + 8000; Date.now() < until;) {
      await page.waitForTimeout(1000)
      const next = await shot()
      if (next.equals(last)) break
      last = next
    }
    await also?.opened?.(page, http, errors)
    writeFileSync(file, last)
    // Down the page once and back: what fades in or loads on the way there stands before the components are looked for
    await page.evaluate(async () => { for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 12000); y += 700) { scrollTo(0, y); await new Promise(done => setTimeout(done, 60)) } scrollTo(0, 0); await new Promise(done => setTimeout(done, 60)) })
    const found: Candidate[][] = await page.evaluate(find, probe)
    const marks: Marks = await page.evaluate(mark, probe)
    await also?.taken?.(page, marks, found)
    return http >= 400 ? { ...marks, http } : marks
  } finally { await page.close() }
}

// Runs in the page. Kept free of outside names: Playwright sends its source.
function mark(probe: Probe): Marks {
  const W = innerWidth, H = innerHeight
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W && getComputedStyle(el).visibility !== 'hidden' }
  const at = (el: Element) => { const r = el.getBoundingClientRect(); return { x: Math.round(Math.min(W - 10, Math.max(10, r.left + Math.min(r.width / 2, 24))) / W * 1000) / 10, y: Math.round(Math.min(H - 10, Math.max(10, r.top + r.height / 2)) / H * 1000) / 10 } }
  const all = (selector: string) => { try { return [...document.querySelectorAll(selector)].filter(visible) } catch { return [] } }
  // Each component's elements (server/pictures.ts find), so the rules that style them name its tokens
  type Found = { els: Element[]; choices: Record<string, string> }[] & { closed?: number; unsure?: boolean }
  const found = (window as unknown as { __declarFound: Found[] }).__declarFound
  const compEls = found.map(list => new Set(list.flatMap(group => group.els)))
  const compTokens = probe.components.map(() => new Set<string>())
  // Only the declaration that wins counts, as the browser resolves it (usability color-usage-c5905ef): for each element and
  // property, the matched rule with the highest !important, layer, specificity and source order, unless the element's own style
  // sets it. `button { background: var(--action) }` doesn't count for a `button.secondary` whose own background wins.
  type Rule = { rule: CSSStyleRule; order: number; layer: number }
  const rules: Rule[] = []
  const layers: string[] = []
  const layerRank = (name: string) => { if (!layers.includes(name)) layers.push(name); return layers.indexOf(name) }
  const walk = (list: CSSRuleList, layer: string | undefined) => {
    for (const rule of [...list]) {
      if ('selectorText' in rule) { rules.push({ rule: rule as CSSStyleRule, order: rules.length, layer: layer === undefined ? Infinity : layerRank(layer) }); continue }
      // A layer statement fixes the order of the layers it names
      if (rule.constructor.name === 'CSSLayerStatementRule') { for (const name of (rule as unknown as { nameList: string[] }).nameList) layerRank(layer ? layer + '.' + name : name); continue }
      if ('media' in rule && rule.constructor.name === 'CSSMediaRule' && !matchMedia((rule as CSSMediaRule).media.mediaText).matches) continue
      if (rule.constructor.name === 'CSSSupportsRule' && !CSS.supports((rule as CSSSupportsRule).conditionText)) continue
      const named = rule.constructor.name === 'CSSLayerBlockRule' ? (rule as unknown as { name: string }).name || ('anonymous' + rules.length) : undefined
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules, named !== undefined ? (layer ? layer + '.' + named : named) : layer)
    }
  }
  for (const sheet of [...document.styleSheets]) { try { if (!sheet.media.mediaText || matchMedia(sheet.media.mediaText).matches) walk(sheet.cssRules, undefined) } catch { /* another origin */ } }
  // Selector specificity (Selectors 4): ids, then classes, attributes and pseudo-classes, then types and pseudo-elements;
  // :where() adds nothing, :is(), :not() and :has() add their most specific argument
  const split = (text: string) => { const out: string[] = []; let depth = 0, start = 0; for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; else if (c === ',' && !depth) { out.push(text.slice(start, i)); start = i + 1 } } out.push(text.slice(start)); return out.map(t => t.trim()).filter(Boolean) }
  const add = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const more = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
  const specificity = (selector: string): number[] => {
    let total = [0, 0, 0]
    for (let i = 0; i < selector.length;) {
      const c = selector[i]
      if (c === '#') { total = add(total, [1, 0, 0]); i++; while (i < selector.length && /[\w\u0080-\uffff-]/.test(selector[i])) i++ }
      else if (c === '.') { total = add(total, [0, 1, 0]); i++; while (i < selector.length && /[\w\u0080-\uffff-]/.test(selector[i])) i++ }
      else if (c === '[') { total = add(total, [0, 1, 0]); let depth = 0; for (; i < selector.length; i++) { if (selector[i] === '[') depth++; else if (selector[i] === ']' && !--depth) { i++; break } } }
      else if (c === ':') {
        const element = selector[i + 1] === ':'; i += element ? 2 : 1
        let name = ''; while (i < selector.length && /[\w-]/.test(selector[i])) name += selector[i++]
        let args = ''
        if (selector[i] === '(') { let depth = 0; const from = i; for (; i < selector.length; i++) { if (selector[i] === '(') depth++; else if (selector[i] === ')' && !--depth) { i++; break } } args = selector.slice(from + 1, i - 1) }
        if (element || ['before', 'after', 'first-line', 'first-letter'].includes(name)) total = add(total, [0, 0, 1])
        else if (name === 'where') { /* nothing */ }
        else if (['is', 'not', 'has', 'matches'].includes(name)) total = add(total, split(args).map(specificity).reduce((a, b) => more(a, b) >= 0 ? a : b, [0, 0, 0]))
        else if (/^nth-(last-)?child$/.test(name) && / of /.test(args)) total = add(add(total, [0, 1, 0]), split(args.split(/ of /)[1]).map(specificity).reduce((a, b) => more(a, b) >= 0 ? a : b, [0, 0, 0]))
        else total = add(total, [0, 1, 0])
      }
      // A type: always moves past its first character, so a name in any script can't stall the loop
      else if (/[a-zA-Z_-]/.test(c) || c.charCodeAt(0) > 127) { total = add(total, [0, 0, 1]); i++; while (i < selector.length && /[\w\u0080-\uffff-]/.test(selector[i])) i++; if (selector[i] === '|') i++ }
      else i++
    }
    return total
  }
  // The longhands a declaration sets: `background: var(--x)` sets background-color among others
  const longhands = new Map<string, string[]>()
  const longhandsOf = (property: string) => {
    if (property.startsWith('--')) return [property]
    let list = longhands.get(property)
    if (!list) { const style = document.createElement('div').style; style.setProperty(property, 'inherit'); list = [...style]; if (!list.length) list = [property]; longhands.set(property, list) }
    return list
  }
  const declarations = (text: string) => split(text.replace(/,/g, '\u0000').replace(/;/g, ',')).map(d => d.replace(/\u0000/g, ',')).map(d => { const at = d.indexOf(':'); return at < 0 ? undefined : { property: d.slice(0, at).trim().toLowerCase(), value: d.slice(at + 1).trim() } }).filter(d => !!d) as { property: string; value: string }[]
  type Win = { important: boolean; layer: number; spec: number[]; order: number; names: string[]; prop: string }
  const wins = new Map<Element, Map<string, Win>>()
  const beats = (a: Win, b: Win) => a.important !== b.important ? a.important
    : a.layer !== b.layer ? (a.important ? a.layer < b.layer : a.layer > b.layer)
    : more(a.spec, b.spec) ? more(a.spec, b.spec) > 0 : a.order > b.order
  for (const { rule, order, layer } of rules) {
    if (/^\s*(:root|html|\*)\s*$/.test(rule.selectorText)) continue
    const decls = declarations(rule.style.cssText)
    if (!decls.length) continue
    const selectors = split(rule.selectorText).map(text => ({ text, spec: specificity(text) }))
    for (const el of all(rule.selectorText)) {
      const spec = selectors.filter(sel => { try { return el.matches(sel.text) } catch { return false } }).map(sel => sel.spec).reduce((a, b) => more(a, b) >= 0 ? a : b, [-1, 0, 0])
      if (spec[0] < 0) continue
      const own = (el as HTMLElement).style
      const mine = wins.get(el) ?? new Map<string, Win>(); wins.set(el, mine)
      for (const decl of decls) {
        const important = /!\s*important\s*$/i.test(decl.value)
        const names = [...decl.value.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]).filter(name => probe.vars[name])
        for (const property of longhandsOf(decl.property)) {
          // The element's own style wins over any rule that isn't !important
          if (own && own.getPropertyValue(property) && !important) continue
          const win: Win = { important, layer, spec, order, names, prop: decl.property }
          const held = mine.get(property)
          if (!held || beats(win, held)) mine.set(property, win)
        }
      }
    }
  }
  const counts = new Map<string, Map<Element, string>>()
  for (const [el, mine] of wins) for (const win of mine.values()) for (const name of win.names) {
    // Counted per token, not per variable: an app alias (--color-action: var(--color-brand)) and the token's own variable add
    // up to one count for the token, each element once (usability recheck-3378320)
    for (const key of [probe.vars[name], ...(probe.through?.[probe.vars[name]] ?? [])]) { const set = counts.get(key) ?? new Map<Element, string>(); if (!set.has(el)) set.set(el, win.prop); counts.set(key, set) }
    compEls.forEach((set, i) => { if (set.has(el)) compTokens[i].add(probe.vars[name]) })
  }
  const surface = (el: Element) => { for (let node: Element | null = el.parentElement; node; node = node.parentElement) { const bg = getComputedStyle(node).backgroundColor; const alpha = /rgba?\([^)]*?,\s*([\d.]+)\)/.exec(bg)?.[1]; if (bg !== 'transparent' && (alpha === undefined ? /^rgb\(/.test(bg) : Number(alpha) >= 1)) return bg } return 'rgb(255, 255, 255)' }
  const box = (el: Element) => { const r = el.getBoundingClientRect(); const x = Math.max(0, Math.floor(r.left)), y = Math.max(0, Math.floor(r.top)); return { x, y, w: Math.max(1, Math.min(W, Math.ceil(r.right)) - x), h: Math.max(1, Math.min(H, Math.ceil(r.bottom)) - y) } }
  // Counted over the whole page; the first one, and the ones a screen opened from Used on rings, are those in the picture. A variant
  // is the word React was given, or the one its class or a data-* attribute holds
  const components = probe.components.map((c, i) => {
    const list = found[i], all = list.map(group => ({ el: group.els[0], word: c.variants?.prop ? group.choices[c.variants.prop] : undefined }))
    if (!all.length) return { name: c.name, count: 0, closed: list.closed, unsure: list.unsure } as { name: string; count: number; closed?: number; unsure?: boolean }
    const inView = all.filter(item => visible(item.el))
    const variants: { word: string; count: number; crop?: ReturnType<typeof box>; bg?: string }[] = []
    for (const { el, word } of [...inView, ...all.filter(item => !inView.includes(item))]) {
      if (!word) continue
      const seen = variants.find(v => v.word === word)
      if (seen) seen.count++; else variants.push({ word, count: 1, ...(visible(el) ? { crop: box(el), bg: surface(el) } : {}) })
    }
    const boxes = inView.slice(0, 50).map(({ el, word }) => ({ crop: box(el), ...(word ? { word } : {}) }))
    const at1 = inView[0]?.el
    return { name: c.name, count: all.length, boxes, ...(at1 ? { at: at(at1), crop: box(at1), bg: surface(at1) } : {}), ...(c.variants ? { words: c.variants.words, prop: c.variants.prop } : {}), ...(variants.length ? { variants } : {}), ...(compTokens[i].size ? { tokens: [...compTokens[i]] } : {}) }
  }).filter(c => c.count || (c as { closed?: number }).closed || (c as { unsure?: boolean }).unsure)
  // A token's places, for the spotlight viewer: the ones on the capture (an element with no box or outside the 1440 x 900 view
  // has nowhere to ring), in reading order, the first 50
  const named = (el: Element) => { const i = compEls.findIndex(set => set.has(el)); return i < 0 ? el.tagName.toLowerCase() : probe.components[i].name }
  const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < H && r.left < W }
  const tokens = [...counts].map(([key, set]) => ({ key, count: set.size,
    boxes: [...set].filter(([el]) => seen(el)).map(([el, prop]) => ({ crop: box(el), el: named(el), prop })).sort((a, b) => a.crop.y - b.crop.y || a.crop.x - b.crop.x).slice(0, 50) }))
    .filter(t => t.count).sort((a, b) => b.count - a.count)
  const findings = probe.findings.map(f => { const el = f.selectors.flatMap(all)[0]; return el ? { id: f.id, label: f.label, why: f.why, at: at(el) } : undefined }).filter((f): f is NonNullable<typeof f> => !!f)
  const heads = all('h1').map(el => (el as HTMLElement).innerText.trim().replace(/\s+/g, ' ')).filter(text => text && text.length <= 40)
  return { title: document.title, ...(heads.length === 1 ? { heading: heads[0] } : {}), tokens, components, findings }
}

export function captureDir(dataPath: string, repo: Repo) {
  const dir = join(dataPath, 'workspaces', repo.id, 'captures')
  mkdirSync(dir, { recursive: true })
  return dir
}
