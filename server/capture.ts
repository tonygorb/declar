// Capturing the app's real pages (D029): Declar starts the app with the repo's own dev script, finds its pages from the
// links on the first one, and photographs each in Light (and Dark when the system has it) with Playwright. In each
// capture it marks what the page uses: the system's tokens (rules that read them, counted on visible elements), the
// system's components, and values written out where a token fits (Check's findings), with where they sit on the image.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Repo } from '../shared/workspace.ts'

// ---------- The dev script
export type DevScript = { command: string; manager: string; script: string }
export function devScript(repo: Repo): DevScript | undefined {
  let pkg: { scripts?: Record<string, string> }
  try { pkg = JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')) } catch { return undefined }
  const script = ['dev', 'start', 'serve'].find(name => typeof pkg.scripts?.[name] === 'string')
  if (!script) return undefined
  const manager = existsSync(join(repo.path, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(repo.path, 'yarn.lock')) ? 'yarn' : existsSync(join(repo.path, 'bun.lockb')) || existsSync(join(repo.path, 'bun.lock')) ? 'bun' : 'npm'
  return { manager, script, command: manager + ' run ' + script }
}

export type Running = { url: string; child: ChildProcess; stop: () => void }
const ansi = /\u001b\[[0-9;]*[A-Za-z]/g

/** Starts the dev script and resolves with the address it prints, once it answers. Rejects with the reason it stopped. */
export function startApp(repo: Repo, dev: DevScript, signal: AbortSignal, timeout = 60000): Promise<Running> {
  return new Promise((resolve, reject) => {
    const child = spawn(dev.manager, ['run', dev.script], { cwd: repo.path, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', CI: '1' } })
    let output = '', settled = false
    const stop = () => { try { if (child.pid) process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') } }
    const fail = (reason: string) => { if (settled) return; settled = true; clearTimeout(timer); stop(); reject(new Error(reason)) }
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

// ---------- Playwright: Declar's own if installed, else the repo's (it's often there for tests)
type Browser = { newContext: (options: object) => Promise<any>; close: () => Promise<void> }
export async function browser(repo: Repo): Promise<Browser> {
  const places = [import.meta.url, pathToFileURL(join(repo.path, 'package.json')).href]
  let lastError = 'Playwright isn’t installed'
  for (const place of places) for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
    let path: string
    try { path = createRequire(place).resolve(name) } catch { continue }
    const module = await import(pathToFileURL(path).href)
    const chromium = (module.chromium ?? module.default?.chromium)
    if (!chromium) continue
    try { return await chromium.launch({ headless: true }) } catch (error) {
      lastError = /Executable doesn’t exist|Executable doesn't exist|install/i.test((error as Error).message) ? 'Playwright’s Chromium isn’t installed (npx playwright install chromium)' : (error as Error).message.split('\n')[0]
    }
  }
  throw new Error(lastError)
}

// ---------- One capture
export type Box = { x: number; y: number }
export type Marks = {
  title: string
  tokens: { key: string; count: number }[]
  components: { name: string; count: number; at?: Box }[]
  findings: { id: string; label: string; why: string; at?: Box }[]
}
export type Probe = { vars: Record<string, string>; components: { name: string; selector: string }[]; findings: { id: string; label: string; why: string; selectors: string[] }[] }

export const viewport = { width: 1440, height: 900 }

/** Pages linked from the first one, same origin, the first one first. Hash routes count as pages. */
export async function routes(page: any, url: string, limit: number): Promise<{ path: string; title: string }[]> {
  const origin = new URL(url).origin
  const links: { href: string; text: string }[] = await page.$$eval('a[href]', (anchors: HTMLAnchorElement[]) => anchors.map(a => ({ href: a.href, text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) })))
  const out = [{ path: new URL(url).pathname + new URL(url).hash, title: '' }]
  for (const link of links) {
    let target: URL
    try { target = new URL(link.href) } catch { continue }
    if (target.origin !== origin || /\.(png|jpe?g|svg|pdf|zip|css|js|json|xml|txt|ico)$/i.test(target.pathname)) continue
    const path = target.pathname + (target.hash.startsWith('#/') ? target.hash : '')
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
  const rules: CSSStyleRule[] = []
  const walk = (list: CSSRuleList) => { for (const rule of [...list]) { if ('selectorText' in rule) rules.push(rule as CSSStyleRule); if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules) } }
  for (const sheet of [...document.styleSheets]) { try { walk(sheet.cssRules) } catch { /* another origin */ } }
  for (const rule of rules) {
    const text = rule.style.cssText
    const names = [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]).filter(name => probe.vars[name])
    if (!names.length || /^\s*(:root|html|\*)\s*$/.test(rule.selectorText)) continue
    const elements = all(rule.selectorText)
    for (const name of names) { const set = counts.get(name) ?? new Set(); elements.forEach(el => set.add(el)); counts.set(name, set) }
  }
  const tokens = [...counts].map(([name, set]) => ({ key: probe.vars[name], count: set.size })).filter(t => t.count).sort((a, b) => b.count - a.count)
  const components = probe.components.map(c => { const els = all(c.selector); return { name: c.name, count: els.length, ...(els[0] ? { at: at(els[0]) } : {}) } }).filter(c => c.count)
  const findings = probe.findings.map(f => { const el = f.selectors.flatMap(all)[0]; return el ? { id: f.id, label: f.label, why: f.why, at: at(el) } : undefined }).filter((f): f is NonNullable<typeof f> => !!f)
  return { title: document.title, tokens, components, findings }
}

export function captureDir(dataPath: string, repo: Repo) {
  const dir = join(dataPath, 'workspaces', repo.id, 'captures')
  mkdirSync(dir, { recursive: true })
  return dir
}
