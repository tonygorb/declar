// A part is only offered once the app itself showed that nothing moved (component cleanup, 23 Dec). In a temporary copy, with none
// of the app's secrets and nothing of the person's account in reach, the app is checked and built with the change, then opened
// before and after it: the same pages, the same markup, the same picture. The person's own folder is only read.
import { tmpdir } from 'node:os'
import { constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync, copyFileSync, symlinkSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { spawn, execFile, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, posix, sep } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import type { PartAsk, PartProof } from '../shared/part-change.ts'
import { browser, captureDir, devScript, freePort, routes, startApp, type Running } from './capture.ts'
import { diffBox, readPng } from './compare.ts'
import { endsWithDeclar, launch, stopTree, which, ownFolder, windows } from './platform.ts'
import { box, canBox, fontDoor, type Box } from './box.ts'
import { repoFiles } from './adopt.ts'
import { keepParts, makePart, pagesDrawing, readParts, type MadePart } from './parts.ts'
import { dataPath, gitSync } from './store.ts'
import { covering, drawnOn, namesOf, namesOn, readValues, valuesDiffer, whereShown, type Named, type Seen } from './value-proof.ts'

/** Why nothing was drafted, as the design words it (D146) */
export class Unproven extends Error {}
export type Step = (text: string, /** It ended: what is kept in the conversation */ done?: boolean) => void

export const secret = /(^|\/)(\.env([._-][\w.-]*)?|env\.local|\.envrc|\.ssh\/.+|\.aws\/.+|id_(rsa|dsa|ecdsa|ed25519)|\.yarnrc\.yml|\.mcp\.json|\.claude\/settings\.local\.json|\.clasprc\.json|[\w.-]+\.tfstate(\.backup)?|[\w.-]*credentials[\w.-]*\.json|[\w.-]+\.env|\.dev\.vars(\.[\w.-]+)?|secrets?(\.[\w-]+)*\.(json|ya?ml|toml)|[\w.-]+\.tfvars|\.pypirc|\.git-credentials|[\w.-]*firebase-adminsdk[\w.-]*\.json|\.npmrc|\.netrc|[\w.-]+\.(pem|key|p12|pfx|keystore)|service-?account[\w.-]*\.json|credentials(\.json)?)$/i
const example = /\.(example|sample|template)$/i
/** Writes a file in the copy, or takes it away. The app has run there and may have put a link in its place or above it: none is
 *  followed, so nothing outside the copy is ever written (the app can leave links; it can't write through them itself) */
export function placeIn(dir: string, file: string, text: string | undefined) {
  const at = join(dir, file), folders = posix.dirname(file).split('/')
  for (let n = 1; n <= folders.length; n++) if (lstatSync(join(dir, ...folders.slice(0, n)), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Unproven('your app changes its own files while it runs')
  rmSync(at, { force: true })
  if (text !== undefined) { mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text, { flag: 'wx' }) }
}
const caches = /(^|\/)(\.cache|\.vite|\.vite-temp|\.next|\.turbo)$/

/** Whether a file of the project may be in a copy as it is: a file and no link, and not one that holds secrets */
export const mayCopy = (repo: Repo, file: string) => (!secret.test(file) || example.test(file)) && !!lstatSync(join(repo.path, file), { throwIfNoEntry: false })?.isFile() && realpathSync(join(repo.path, file)).startsWith(realpathSync(repo.path) + sep)

/** The app as Git would take it, uncommitted edits included, with its installed packages; no secrets, no history, no remote */
export async function copyApp(repo: Repo, dir: string) {
  copySources(repo, dir)
  await copyPackages(repo, dir)
}
export function copySources(repo: Repo, dir: string) {
  const files = gitSync(repo.path, '-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean)
  for (const file of new Set(files)) {
    if (secret.test(file) && !example.test(file)) continue
    const from = join(repo.path, file), to = join(dir, file), at = lstatSync(from, { throwIfNoEntry: false })
    if (!at) continue
    if (at.isSymbolicLink()) { const target = readlinkSync(from); if (!isAbsolute(target) && !posix.normalize(posix.join(posix.dirname(file), target)).startsWith('..')) { mkdirSync(dirname(to), { recursive: true }); symlinkSync(target, to) } continue }
    if (!at.isFile()) continue
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to, constants.COPYFILE_FICLONE)
  }
}
/** The app's folders with packages of their own */
export const packageFolders = (repo: Repo) => [...new Set(['', ...repoFiles(repo, ['package.json', '**/package.json']).map(f => posix.dirname(f)).map(d => d === '.' ? '' : d)])].filter(at => lstatSync(join(repo.path, at, 'node_modules'), { throwIfNoEntry: false })?.isDirectory())
/** Packages are copied, never linked: what the app writes among them stays in the copy */
export async function copyPackages(repo: Repo, dir: string) {
  for (const at of packageFolders(repo)) {
    const from = join(repo.path, at, 'node_modules'), to = join(dir, at, 'node_modules')
    // A Mac's own cp makes the same copy in less than half the time; what a copy leaves out is then taken away
    if (process.platform === 'darwin' && !existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true })
      const done = await new Promise<boolean>(done => execFile('/bin/cp', ['-cR', from, to], error => done(!error)))
      if (done) {
        const left = await new Promise<string>((done, fail) => execFile('/usr/bin/find', [to, '(', '-type', 'd', '(', ...['.cache', '.vite', '.vite-temp', '.next', '.turbo'].flatMap((n, i) => [...(i ? ['-o'] : []), '-name', n]), ')', '-print0', '-prune', ')', '-o', '(', '-type', 'l', '-lname', '/*', '-print0', ')'], { maxBuffer: 50_000_000 }, (error, out) => error ? fail(error) : done(out)))
        for (const path of left.split('\0').filter(Boolean)) rmSync(path, { recursive: true, force: true })
        continue
      }
      rmSync(to, { recursive: true, force: true })
    }
    await cp(from, join(dir, at, 'node_modules'), { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
      filter: path => { if (caches.test(path)) return false; const s = lstatSync(path); return !s.isSymbolicLink() || !isAbsolute(readlinkSync(path)) } })
  }
}

/** What a program in the copy sees of this computer: how to run, and an empty home. No key, no token, no sign-in */
export function bareEnv(home: string): Record<string, string> {
  const keep = /^(PATH|LANG|LC_\w+|TERM|TMPDIR|TEMP|TMP|SHELL|SystemRoot|SYSTEMROOT|ComSpec|COMSPEC|PATHEXT|windir|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/
  // startApp adds these to its own; a key set to undefined isn't passed on
  const out = Object.fromEntries(Object.keys(process.env).map(key => [key, keep.test(key) ? process.env[key] : undefined])) as Record<string, string>
  return { ...out, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), CI: '1', NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1',
    npm_config_offline: 'true', npm_config_update_notifier: 'false', npm_config_cache: join(home, '.npm'), COREPACK_ENABLE_NETWORK: '0' }
}
function run(file: string, args: string[], cwd: string, env: Record<string, string>, shut: Box, signal: AbortSignal, timeout: number) {
  return new Promise<{ code: number; output: string }>(done => {
    const start = launch(file, args)
    const at = shut.wrap(start)
    const child = spawn(at.file, at.args, { ...start.options, cwd, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    endsWithDeclar(child)
    let output = '', over = false
    const end = (code: number) => { if (over) return; over = true; clearTimeout(timer); signal.removeEventListener('abort', stop); done({ code, output }) }
    const stop = () => { stopTree(child); end(1) }
    const timer = setTimeout(stop, timeout)
    signal.addEventListener('abort', stop, { once: true })
    const read = (data: Buffer) => { output = (output + data).slice(-2_000_000) }
    child.stdout!.on('data', read); child.stderr!.on('data', read)
    child.once('error', () => end(1)); child.once('close', code => end(code ?? 1))
  })
}
/** Ends what still runs from a copy whose Declar is gone: only a program that names that copy's own folder, which no other has */
function endLeft(name: string) {
  if (windows) return
  const said = spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 20_000_000 }).stdout ?? '', own = name.replace(/-(home|box)$/, '')
  for (const line of said.split('\n')) { const m = /^\s*(\d+)\s+(.*)$/.exec(line); if (m && Number(m[1]) !== process.pid && m[2].includes(sep + 'runtime' + sep + own)) try { process.kill(Number(m[1]), 'SIGKILL') } catch { /* gone already */ } }
}
/** Copies a Declar that was closed in the middle of a check left behind: their names start with the number of the program that made them */
export function clearLeft(runtime: string) {
  for (const name of existsSync(runtime) ? readdirSync(runtime) : []) {
    const pid = Number(/^parts-(\d+)-[\da-f]{8}-/.exec(name)?.[1])
    if (!pid) continue
    try { process.kill(pid, 0); continue } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') continue }
    endLeft(name)
    try { rmSync(join(runtime, name), { recursive: true, force: true }) } catch { /* the next check tries again */ }
  }
  // Off a Mac a copy's temporary folder lies in the system's (server/live.ts). Only this person's own are taken away
  for (const name of process.platform === 'darwin' ? [] : readdirSync(tmpdir())) {
    const pid = Number(/^declar-parts-(\d+)-\w{6}$/.exec(name)?.[1]), at = join(tmpdir(), name)
    if (!pid) continue
    try { process.kill(pid, 0); continue } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') continue }
    try { const it = lstatSync(at); if (it.isDirectory() && (!process.getuid || it.uid === process.getuid())) rmSync(at, { recursive: true, force: true }) } catch { /* the next one tries again */ }
  }
}
// ---------- The kinds of apps a component is made in
/** A kind is turned on here, by its word, once two real apps of it passed the check with a real agent (23 Dec) */
const proven: Kind[] = ['next', 'vite', 'react-scripts']
type Kind = keyof typeof kinds
/** Each kind by the program its script runs: what people call it, how it opens the app, and how it builds it */
const kinds = {
  // `next` alone starts next dev (its default command), as Vercel's virtual-event starter has it
  next: { called: 'Next.js', dev: 'next(?:\\s+dev)?', build: 'next\\s*build' },
  vite: { called: 'Vite', dev: 'vite(?:\\s+dev|\\s+serve)?', build: 'vite\\s*build' },
  astro: { called: 'Astro', dev: 'astro\\s+dev', build: 'astro\\s*build' },
  'react-scripts': { called: 'Create React App', dev: 'react-scripts\\s+start', build: 'react-scripts\\s*build' },
  // It changes how react-scripts builds, and keeps react-scripts in the packages
  craco: { called: 'CRACO', dev: 'craco\\s+start', build: 'craco\\s*build' },
  'react-router': { called: 'React Router', dev: 'react-router\\s+dev', build: 'react-router\\s*build' },
  remix: { called: 'Remix', dev: 'remix\\s+vite:dev', build: 'remix(?:\\s+vite:)?\\s*build' }
}
const anyOf = (what: 'dev' | 'build') => '(?:' + proven.map(kind => kinds[kind][what]).join('|') + ')'
/** A build script that only builds. One that also migrates a database or deploys is never run */
const plainBuild = new RegExp('^(?:(?:NODE_ENV=production|NODE_OPTIONS=\\S+|cross-env)\\s+)*(?:(?:vue-)?tsc(?:\\s+-b|\\s+--build|\\s+--noEmit|\\s+-p\\s+[\\w./-]+)*\\s*&&\\s*)?' + anyOf('build') + '(?:\\s+--(?:turbopack|webpack|no-lint|emptyOutDir|mode[ =]\\w+|sourcemap|debug))*$')
/** The same for the script that opens the app: a dev server alone, never one that also seeds a database or starts other things */
const plainDev = new RegExp('^(?:(?:NODE_ENV=development|NODE_OPTIONS=\\S+|cross-env)\\s+)*' + anyOf('dev') + '(?:\\s+(?:--?[\\w-]+(?:[ =][\\w.:-]+)?))*$')
const provenNames = new Intl.ListFormat('en-US', { type: 'disjunction' }).format(proven.map(kind => kinds[kind].called))
/** Why no part of this app can be checked, when it is a kind that isn't proven; undefined when it is, or when its script doesn't say.
 *  The script decides, not the packages: react-scripts with vite installed is still Create React App. Only a script that names no kind
 *  (node server.js) is told by the packages */
export function notProven(repo: Repo, root: string): string | undefined {
  const app: Repo = { ...repo, path: join(repo.path, root) }, line = devScript(app)?.line
  if (!line) return undefined
  const named = (Object.keys(kinds) as Kind[]).filter(kind => new RegExp('(?<![\\w-])' + kind + '(?![\\w:-])').test(line))
  let packages: object = {}
  try { const pkg = JSON.parse(readFileSync(join(app.path, 'package.json'), 'utf8')); packages = { ...pkg.dependencies, ...pkg.devDependencies } } catch { /* devScript read it a moment ago */ }
  const on = named.length ? named.every(kind => proven.includes(kind)) : proven.some(kind => kind in packages)
  return on ? undefined : 'I can only clean up components in apps made with ' + provenNames + ' for now'
}
const plainHook = (scripts: Record<string, string>, name: string) => !scripts['pre' + name] && !scripts['post' + name]
/** Type errors by file and message: the lines move, and an app may have some already */
const typeErrors = (output: string) => [...output.matchAll(/^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/gm)].map(m => m[1] + ' ' + m[2]).sort()

type Shot = { path: string; final: string; mode: string; width: number; dom: string; css: string[]; marks: number[]; /** The elements that could be seen (server/value-proof.ts) */ drawn: number[]; image: string; title: string; /** Nothing came on the page in 20 seconds */ blank?: true; /** It never stood still */ restless?: true; /** Each element as the browser made it (server/value-proof.ts) */ values?: Seen; /** The tag and classes of everything that shows */ dressed: string[] }
const widths = [{ width: 1440, height: 900 }, { width: 390, height: 844 }]
/** How many pages are compared when fewer would show it all, and how many at most: each one is looked at in both modes and sizes,
 *  three times */
const most = 6, reach = 24

/** Looks at each page; one looked at already, as the app still is, isn't looked at again */
async function looks(jobs: Job[], had: Shot[], see: (jobs: Job[]) => Promise<(Shot | undefined)[]>) {
  const held = jobs.map(job => had.find(s => s.path === job.path && s.mode === job.mode && s.width === job.size.width)), rest = await see(jobs.filter((_, i) => !held[i]))
  return held.map(shot => shot ?? rest.shift())
}
/** Each page twice, as the app was. Two looks that differ get a third: a page caught while it was still starting, or on a busy Mac,
 *  isn't one that changes by itself. Two that match are what the change is compared with */
export async function twice(jobs: Job[], had: Shot[], see: (jobs: Job[]) => Promise<(Shot | undefined)[]>, same: (a: Shot, b: Shot) => boolean) {
  const one = await looks(jobs, had, see), two = await see(jobs), odd = jobs.flatMap((_, i) => one[i] && two[i] && same(one[i], two[i]) ? [] : [i])
  const third = odd.length ? await see(odd.map(i => jobs[i])) : []
  for (const [n, i] of odd.entries()) { const c = third[n]; if (!c) continue; if (two[i] && same(two[i], c)) one[i] = c; else if (one[i] && same(one[i], c)) two[i] = c }
  return [one, two] as const
}

/** Whether a page changes without the change: the app as it was is looked at up to four times, until one look differs from the first.
 *  Four that match mean the change is the reason, however much the page moves after it */
export async function movesAlone<T>(look: () => Promise<T | undefined>, differs: (seen: T) => boolean) {
  for (let i = 0; i < 4; i++) { const seen = await look(); if (seen && differs(seen)) return seen }
}

/** The copy gets another port each time it starts, and some dev servers write their full address into rules and markup. Only that
 *  address, up to its port, reads the same; what comes after it and every other address still count */
export const withoutPort = (text: string, base: string) => text.replace(new RegExp('https?://(?:localhost|127\\.0\\.0\\.1|\\[::1\\]):' + new URL(base).port + '(?!\\d)', 'g'), 'http://app')

/** Ids that only count up, so which one a page got says nothing about how it looks: Recharts's, ApexCharts's
 *  (animationClipPath-recharts-area-6 too, and SvgjsSvg1674, from SVG.js), and the ones React's useId writes, as its versions do: :r1: and :R1H2: up to 19.0, «r1» and «R1H2» in 19.1, _r_1_ and _R_1H2_ from 19.2. The number is base 32 */
export const countedIds = /(?<![\da-zA-Z])(?::(?:r[\da-v]+|R[\da-v]+(?:H[\da-v]+)?):|«(?:r[\da-v]+|R[\da-v]+(?:H[\da-v]+)?)»|_(?:r_[\da-v]+|R_[\da-v]+(?:H[\da-v]+)?)_)(?![\da-zA-Z])|\brecharts\d+-|\brecharts-(?:[a-z]+-)+\d+\b|\bSvgjs[A-Z][A-Za-z]*\d+\b/g
/** Each of them as its place in the order they come in: the same page reads the same, and one that points to another id still shows */
export function idsInOrder() {
  const order = new Map<string, number>()
  return (text: string) => text.replace(countedIds, id => { if (!order.has(id)) order.set(id, order.size + 1); return 'ID' + order.get(id) })
}

/** One page as it is: its markup in a form that two runs share, its rules, its picture */
/** What Lovable's plugin (lovable-tagger) writes into the page while an app is developed: each element's own file and line. One added
 *  import moves them all, and nobody sees them. These names exactly, never a pattern: any other data- attribute may be the app's */
const lovable = ['data-lov-id', 'data-lov-name', 'data-component-path', 'data-component-line', 'data-component-file', 'data-component-name', 'data-component-content']
/** Where an SVG's lines and points are. A chart works them out as it draws, so the same point is 127.11 once and 127.11000000000001
 *  the next time. Never a size, a stroke or a color */
const drawn = ['d', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'dx', 'dy', 'transform'], longNumber = /\d*\.?\d+e-\d+|\d*\.\d{7,}/g
const paints = ['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color']
const shortNumber = (text: string) => text.replace(longNumber, n => String(Number(Number(n).toFixed(6))))
/** Puts a page in Light or Dark, in the page itself, with nothing fading on the way */
const setMode = (dark: boolean) => { const root = document.documentElement, still = new CSSStyleSheet(), own = [...document.adoptedStyleSheets]; still.replaceSync('*, ::before, ::after { transition: none !important }'); document.adoptedStyleSheets = [...own, still]; if (dark) { root.classList.add('dark'); root.dataset.theme = 'dark' } else { root.classList.remove('dark'); if (root.dataset.theme === 'dark') root.dataset.theme = 'light' }; void root.offsetWidth; for (const el of document.querySelectorAll('*')) void getComputedStyle(el).color; document.adoptedStyleSheets = own; void root.offsetWidth }
/** The tallest window a page is pictured in: Chromium draws no more than 16384 in one piece */
const tallest = 16000
export async function look(context: any, base: string, path: string, mode: string, size: { width: number; height: number }, file: string, attr: string, /** Read for what each value became: then no class is in the markup, since values are what they hold */ values = false): Promise<Shot | undefined> {
  const page = await context.newPage()
  try {
    await page.setViewportSize(size)
    await page.emulateMedia({ colorScheme: mode === 'Dark' ? 'dark' : 'light', reducedMotion: 'reduce' })
    const answer = await page.goto(new URL(path, base).href, { waitUntil: 'load', timeout: 60000 })
    if (!answer || answer.status() >= 400) return undefined
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
    // On a busy Mac an app can still be starting: its root was there and empty (bolt-practices, 23 Dec). One that stays empty is looked at as it is
    const drew = await page.waitForFunction(() => [...document.body?.querySelectorAll('*:not(script, style, link, noscript, template)') ?? []].some(el => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && (!!el.textContent?.trim() || /^(img|svg|canvas|video|input|button|iframe)$/i.test(el.tagName)) }), undefined, { timeout: 20000 }).then(() => true, () => false)
    // Without transitions while the theme is switched: a sidebar that fades from one to the other was pictured on its way (bolt-practices)
    await page.evaluate(setMode, mode === 'Dark')
    // Next.js's own badge isn't the app's; its error dialog means the page didn't open
    const broken = await page.evaluate(() => {
      let error = !!document.querySelector('vite-error-overlay')
      for (const portal of document.querySelectorAll('nextjs-portal')) { if (portal.shadowRoot?.querySelector('[data-nextjs-dialog], [role="dialog"]')) error = true; (portal as HTMLElement).style.display = 'none' }
      return error || !document.body?.children.length
    })
    if (broken) return undefined
    await page.waitForTimeout(300)
    // The window is made as tall as the page, and pictured as it is. A picture of more than the window makes Chromium resize the page
    // while it is taken, and a chart draws itself in again at each one, so it never stood still (Recharts in a public app, 23 Dec)
    const tall = () => page.evaluate(() => document.documentElement.scrollHeight) as Promise<number>
    let high = await tall()
    for (let i = 0; i < 8; i++) { await page.waitForTimeout(250); const now = await tall(); if (now === high) break; high = now }
    let whole = high > size.height
    if (whole && high <= tallest) {
      await page.setViewportSize({ width: size.width, height: high }); await page.waitForTimeout(100)
      // One that grows with its window (a 100vh cover on a longer page) has no height that fits: it is pictured from its own size
      if (await tall() === high) whole = false; else await page.setViewportSize(size)
    }
    const shot = () => page.screenshot({ type: 'png', fullPage: whole, animations: 'disabled', caret: 'hide' }) as Promise<Buffer>
    // Read only once it stands still: the same picture and the same markup twice in a row. One that never does is read as it is
    const markup = () => page.evaluate(() => document.documentElement.outerHTML) as Promise<string>
    let last = await shot(), text = await markup(), still = false
    for (let i = 0; i < 8 && !still; i++) {
      await page.waitForTimeout(500)
      // More came on it since: all of it is pictured
      if (!whole && await tall() > Math.max(high, size.height)) whole = true
      const next = await shot(), now = await markup(); still = next.equals(last) && now === text; last = next; text = now
    }
    writeFileSync(file, last)
    const read = await page.evaluate(({ attr, counted, values, lovable, drawn, paints, longNumber }: { attr: string; counted: string; values: boolean; lovable: string[]; drawn: string[]; paints: string[]; longNumber: string }) => {
      const skip = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'NEXTJS-PORTAL', 'NEXT-ROUTE-ANNOUNCER']), dressed: string[] = [], order = new Map<string, number>()
      // As idsInOrder, in the page
      const id = (value: string) => value.replace(new RegExp(counted, 'g'), one => { if (!order.has(one)) order.set(one, order.size + 1); return 'ID' + order.get(one) })
      const form = (el: Element): string => {
        if (skip.has(el.tagName.toUpperCase())) return ''
        const box = el.getBoundingClientRect()
        if (box.width && box.height) dressed.push(el.tagName.toLowerCase() + ' ' + (el.getAttribute('class') ?? ''))
        const attrs = [...el.attributes].sort((a, b) => a.name < b.name ? -1 : 1).flatMap(a => {
          if (a.name === 'nonce' || lovable.includes(a.name) || values && a.name === 'class') return []
          if (el.namespaceURI === 'http://www.w3.org/2000/svg' && drawn.includes(a.name)) return [a.name + '=' + a.value.replace(new RegExp(longNumber, 'g'), n => String(Number(Number(n).toFixed(6))))]
          if (a.name === attr) return ['place=' + a.value]
          // One style is spelled two ways: as the server wrote it, and as the browser does once React sets it. The browser's own
          // spelling of what it took keeps every value, custom property and order
          const style = a.name === 'style' && (el as Partial<HTMLElement>).style
          if (style) return ['style=' + id(style.cssText)]
          // A drawing's typed color and the name that replaces it: the color it shows is what has to be the same
          if (values && el.namespaceURI === 'http://www.w3.org/2000/svg' && paints.includes(a.name) && /^(?:#[\da-f]{3,8}|var\(--[\w-]+\))$/i.test(a.value)) return [a.name + '=' + getComputedStyle(el).getPropertyValue(a.name)]
          return [a.name + '=' + (a.name === 'class' ? [...new Set(a.value.split(/\s+/).filter(Boolean))].sort().join(' ') : id(a.value))]
        }).sort()
        const kids = [...(el.shadowRoot?.childNodes ?? []), ...el.childNodes].map(n => n.nodeType === 1 ? form(n as Element) : n.nodeType === 3 ? n.textContent : '').join('')
        return '<' + el.tagName.toLowerCase() + ' ' + attrs.join(' ') + '>' + kids + '</>'
      }
      const css: string[] = []
      for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) { const from = css.length; try { for (const rule of sheet.cssRules) { const inner = (rule as CSSGroupingRule).cssRules; if (inner && !(rule as CSSStyleRule).selectorText) { const at = rule.cssText.slice(0, rule.cssText.indexOf('{')); for (const r of inner) css.push(at + r.cssText) } else css.push(rule.cssText) } } catch { /* another site's sheet */ }
        // goober (TanStack's developer panel, toasts) adds a rule as each piece first draws, in no set order; one class each, so only which ones there are counts
        if ((sheet.ownerNode as Element | null)?.id === '_goober') css.push(...css.splice(from).sort()) }
      return { dom: form(document.documentElement), css, title: document.title, dressed: [...new Set(dressed)] }
    }, { attr, counted: countedIds.source, values, lovable, drawn, paints, longNumber: longNumber.source })
    const seen = values ? await page.evaluate(readValues) as Seen : undefined, plain = (text: string) => withoutPort(text, base), ids = idsInOrder()
    const at = new URL(page.url()), visible = await page.evaluate(drawnOn, attr) as { drawn: number[]; marks: number[] }
    return { ...(seen ? { values: { classes: seen.classes, rules: seen.rules.map(r => ({ at: r.at, text: plain(r.text) })), styles: seen.styles.map(style => ids(plain(style)).replace(/^(?:d|x|y|cx|cy): .*$/gm, shortNumber)) } } : {}), path, final: at.pathname + at.hash, mode, width: size.width, image: file, ...(drew ? {} : { blank: true as const }), ...(still ? {} : { restless: true as const }), ...read, ...visible, dom: withoutPort(read.dom, base), css: read.css.map((rule: string) => withoutPort(rule, base)) }
  } catch { return undefined } finally { await page.close().catch(() => undefined) }
}
/** Every rule that was there still is, in the same order. More may have come: Tailwind reads the new file's words too */
function holds(before: string[], after: string[]) { let i = 0; for (const rule of after) if (i < before.length && rule === before[i]) i++; return i === before.length }
/** What two looks at one page differ in, for the log: the first bit of markup or the first rule that isn't the same */
function differs(a: Shot, c?: Shot) {
  if (!c) return 'did not open'
  if (a.final !== c.final) return 'address: ' + a.final + ' | ' + c.final
  if (a.dom !== c.dom) { let i = 0; while (a.dom[i] === c.dom[i]) i++; const from = Math.max(0, i - 80); return 'markup: ' + a.dom.slice(from, i + 160) + ' | ' + c.dom.slice(from, i + 160) }
  if (!holds(a.css, c.css)) { let i = 0; for (const rule of c.css) if (i < a.css.length && rule === a.css[i]) i++; return 'rules: ' + a.css[i].slice(0, 300) + ' | ' + a.css.length + ', ' + c.css.length }
  const x = readPng(a.image), y = readPng(c.image)
  return 'picture: ' + (x && y ? x.width + 'x' + x.height + ', ' + y.width + 'x' + y.height + ' ' + (x.width === y.width && x.height === y.height ? JSON.stringify(diffBox(x, y)) : '') : 'not read')
}
const sameImage = (a: string, b: string) => { const x = readPng(a), y = readPng(b); return !!x && !!y && x.width === y.width && x.height === y.height && !diffBox(x, y) }

/** How the app is built and opened, from its own scripts; undefined when Declar can't run it: no packages, or a script that does more */
function howItRuns(repo: Repo, root: string) {
  const app: Repo = { ...repo, path: join(repo.path, root) }
  if (!existsSync(join(app.path, 'node_modules')) && !existsSync(join(repo.path, 'node_modules'))) return undefined
  let scripts: Record<string, string> = {}
  try { scripts = (JSON.parse(readFileSync(join(app.path, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {} } catch { /* no package.json: no scripts */ }
  const found = devScript(app), npm = which('npm') ? 'npm' : undefined
  if (!found || found.storybook || !plainDev.test(found.line.trim()) || !plainHook(scripts, found.script)) return undefined
  return { dev: npm ? { ...found, manager: npm } : found, npm, builds: !!npm && !!scripts.build && plainBuild.test(scripts.build.trim()) && plainHook(scripts, 'build') }
}
export const macOnly = 'I can only run a copy of your app safely on a Mac for now'
/** Why no copy of this app can be run here, as the end of "because …"; undefined when one can */
export function whyNoCopy(repo: Repo, root: string): { why: string; install?: true } | undefined {
  if (!canBox()) return { why: macOnly }
  if (howItRuns(repo, root) && !notProven(repo, root)) return undefined
  if (notProven(repo, root)) return { why: 'I can only check apps made with ' + provenNames + ' for now' }
  const app: Repo = { ...repo, path: join(repo.path, root) }
  if (!existsSync(join(app.path, 'node_modules')) && !existsSync(join(repo.path, 'node_modules'))) return { why: 'your app’s packages aren’t installed yet', install: true }
  const found = devScript(app)
  return { why: !found || found.storybook ? 'I couldn’t find the command that starts your app' : 'I can’t safely run the command that starts your app' }
}
/** What Declar will run, as the person reads it before the first time (D031): "npm run build and npm run dev" */
export const commandsFor = (repo: Repo, ask: PartAsk) => commandsAt(repo, makePart(repo, ask).root)
/** The same for the app in a folder of the repo; none where no copy of it can be run */
export function commandsAt(repo: Repo, root: string) {
  const how = canBox() ? howItRuns(repo, root) : undefined
  return how && (how.builds ? how.npm + ' run build and ' : '') + how.dev.manager + ' run ' + how.dev.script
}

type Swap = { path: string; before?: string; after: string }
type Job = { path: string; mode: string; size: typeof widths[number] }
/** A copy of the app, shut in, for as long as `work` runs: built with the change in, opened with it and without it. Then it is gone */
async function inCopy<T>(repo: Repo, root: string, signal: AbortSignal, step: Step, work: (copy: { id: string; shots: string; modes: string[]; put: (files: Swap[], side: 'before' | 'after') => void
  /** Its build and its types, with the change in. Throws when the change breaks either */ builds: (files: Swap[]) => Promise<{ built?: true; typed?: true }>
  /** Opens the app as the copy is now; one opened before is closed */ start: () => Promise<Running>; open: (base: string, sharp?: number) => Promise<any>; all: (jobs: Job[], attr: string, /** Read for what each value became */ values?: boolean) => Promise<(Shot | undefined)[]>; stopped: () => void }) => Promise<T>): Promise<T> {
  const id = process.pid + '-' + randomUUID(), dir = join(dataPath, 'runtime', 'parts-' + id), home = join(dir + '-home'), walls = dir + '-box'
  if (!canBox()) throw new Unproven(macOnly)
  const off = notProven(repo, root)
  if (off) throw new Unproven(off)
  let door: Awaited<ReturnType<typeof fontDoor>> | undefined
  let app: Running | undefined, instance: Awaited<ReturnType<typeof browser>> | undefined
  const stopped = () => { if (signal.aborted) throw new Error('Stopped') }
  try {
    clearLeft(join(dataPath, 'runtime'))
    for (const at of [dataPath, join(dataPath, 'runtime'), dir, home]) ownFolder(at)
    const how = howItRuns(repo, root)
    if (!how) throw new Unproven('I couldn’t run your app')
    step('Building a copy of your app')
    await copyApp(repo, dir)
    stopped()
    const copy: Repo = { ...repo, path: join(dir, root) }, tmp = join(home, 'tmp')
    ownFolder(tmp)
    door = await fontDoor()
    const env = { ...bareEnv(home), ...door.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp }
    // Next's helpers call each other over ports of their own; nothing else needs one
    const next = existsSync(join(copy.path, 'node_modules/next')) || existsSync(join(dir, 'node_modules/next'))
    let boxes = 0
    mkdirSync(walls, { recursive: true, mode: 0o700 })
    const shut = (port?: number) => box(join(walls, boxes++ + '.sb'), [realpathSync(dir), realpathSync(home)], [realpathSync(repo.path)], [door!.port, ...(port ? [port] : [])], next)
    const building = await shut()
    // Closed first: a dev server that sees its files change would go on writing its own
    const put = (files: Swap[], side: 'before' | 'after') => { app?.stop(); app = undefined; for (const f of files) placeIn(dir, f.path, side === 'before' && !f.before ? undefined : f[side]) }

    const builds = async (files: Swap[]) => {
      const out: { built?: true; typed?: true } = {}
      put(files, 'after')
      const tsc = [join(copy.path, 'node_modules/typescript/bin/tsc'), join(dir, 'node_modules/typescript/bin/tsc')].find(existsSync), config = ['tsconfig.app.json', 'tsconfig.json'].find(f => existsSync(join(copy.path, f)))
      const types = () => run(process.execPath, [tsc!, '--noEmit', '-p', config!], copy.path, env, building, signal, 240000)
      const build = (more: Record<string, string> = {}) => run(how.npm!, ['run', 'build'], copy.path, { ...env, NODE_ENV: 'production', ...more }, building, signal, 600000)
      // The build first: it writes files the types need (next-env.d.ts), so both type checks see the same ones
      let built = how.builds ? await build() : undefined
      stopped()
      if (built?.code) {
        put(files, 'before')
        const alone = await build()
        stopped()
        // Create React App takes any warning as an error where CI is set, as it is here. An app that has some builds for the person, so it is
        // built as they do. One that has none was built the strict way above, so the change never adds the first
        const warned = !!alone.code && /Treating warnings as errors because process\.env\.CI/.test(alone.output)
        if (warned) { put(files, 'after'); built = await build({ CI: 'false' }); stopped() }
        if (built.code) throw Object.assign(new Unproven(alone.code && !warned ? 'a copy of your app doesn’t build, with or without this change' : 'your app didn’t build'), { detail: built.output.slice(-3000) })
      }
      const now0 = tsc && config ? await types() : undefined
      stopped()
      if (built) out.built = true
      if (now0?.code) {
        put(files, 'before')
        const was = typeErrors((await types()).output)
        for (const error of typeErrors(now0.output)) { const at = was.indexOf(error); if (at < 0) throw Object.assign(new Unproven('your app didn’t build'), { detail: error }); was.splice(at, 1) }
      } else if (now0) out.typed = true
      return out
    }
    const shots = captureDir(dataPath, repo), temp = join(walls, 'shots')
    mkdirSync(shots, { recursive: true }); mkdirSync(temp, { recursive: true })
    const modes = repoFiles(repo, ['*.css', '*.scss', '*.tsx', '*.jsx', '*.js']).some(f => (f.endsWith('.js') ? /prefers-color-scheme:\s*dark|\bdark:[a-z[]/ : /\.dark\b|prefers-color-scheme:\s*dark|\bdark:/).test(readFileSync(join(repo.path, f), 'utf8'))) ? ['Light', 'Dark'] : ['Light']
    // Next keeps what its dev server made on disk. Where the stylesheet and many files change together it goes on with the old stylesheet
    // (an app we tested on, Next 16.2.4, 23 Dec: 5 new text sizes missing each time, none with this gone), so each start makes the pages anew
    // Shut in as the app is: a link the app left there can't lead the removal out of the copy
    const forget = () => run(process.execPath, ['-e', "for (const kept of ['.next/dev/cache', '.next/cache']) require('fs').rmSync(kept, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })"], copy.path, env, building, signal, 30000)
    // On a busy Mac an app can say its address and not answer in time: it is started once more
    const start = async (again = true): Promise<Running> => { app?.stop(); app = undefined; if (next) await forget(); try { const port = await freePort(); return app = await startApp(copy, how.dev, signal, 90000, { ...env, PORT: String(port) }, await shut(port)) } catch (error) { stopped(); if (again && / didn’t answer$/.test((error as Error).message)) return start(false); throw Object.assign(new Unproven('I couldn’t run your app'), { detail: (error as Error).message + '\n' + ((error as Error & { output?: string }).output ?? '') }) } }
    // Two loads of an unchanged page have to give the same picture. The graphics card draws a photo's round edge a few pixels differently
    // each time (TailAdmin's avatars, 23 Dec: 22 of 60 looks, 0 without it). Painting a photo in after the page did it once in 160 (horizon)
    instance = await browser(repo, ['--disable-gpu', '--disable-partial-raster', '--disable-checker-imaging'])
    const open = async (base: string, sharp = 1) => {
      const context = await instance!.newContext({ deviceScaleFactor: sharp, serviceWorkers: 'block' })
      // Nothing outside this computer is asked for: no real data, and two runs that see the same
      const local = new URL(base).port
      await context.route('**/*', (route: any) => { const url = new URL(route.request().url()); return /^(data|blob):$/.test(url.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) && url.port === local ? route.continue() : route.abort() })
      await context.routeWebSocket?.((url: URL) => url.port !== local || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname), (socket: any) => socket.close())
      await context.addInitScript(() => { let seed = 7; Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647 })
      await context.clock?.setFixedTime(new Date('2026-01-15T10:00:00Z')).catch(() => undefined)
      return context
    }
    let n = 0
    const all = async (jobs: Job[], attr: string, values = false) => {
      const base = app!.url, context = await open(base), out: (Shot | undefined)[] = []
      const work = async () => { while (true) { const i = next++; if (i >= jobs.length || signal.aborted) return; const j = jobs[i]; out[i] = await look(context, base, j.path, j.mode, j.size, join(temp, n++ + '.png'), attr, values) } }
      let next = 0
      await Promise.all([work(), work(), work()])
      await context.close()
      stopped()
      return jobs.map((_, i) => out[i])
    }
    return await work({ id, shots, modes, put, builds, start, open, all, stopped })
  } finally {
    app?.stop(); door?.close()
    await instance?.close().catch(() => undefined)
    for (const at of [dir, home, walls]) try { rmSync(at, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* Windows still holds it; it is in Declar's own folder */ }
  }
}

export async function proveInApp(repo: Repo, ask: PartAsk, signal: AbortSignal, step: Step = () => undefined): Promise<{ made: MadePart; proof: PartProof }> {
  const made = makePart(repo, ask)
  return inCopy(repo, made.root, signal, step, async ({ id, shots, modes, put, builds, start, open, all }) => {
    const proof: PartProof = { places: made.places.length, pages: [], modes: [], seen: [], pictures: [], ...await builds(made.files) }
    step('Built a copy of your app', true)
    // ---------- Its pages, before and after
    step('Opening its pages')
    const was = 'data-declar-was', now = 'data-declar-now'
    put(makePart(repo, ask, was).files.map(f => ({ ...f })), 'before')
    let app = await start()
    // The pages they are on first, then the ones the first page links to
    const first = await (async () => { const context = await open(app.url), page = await context.newPage(); try { await page.goto(app.url, { waitUntil: 'load', timeout: 60000 }); return (await routes(page, app.url, most)).map(r => r.path) } catch { return ['/'] } finally { await context.close() } })()
    const paths = [...new Set([...made.pages.slice(0, reach), ...first])]
    const pass = await all(paths.map(path => ({ path, mode: 'Light', size: widths[0] })), was)
    // One page can stand behind many addresses (a sign-in page): each is looked at once; those that show a place come first
    const pages: Shot[] = []
    for (const s of pass) if (s && !pages.some(p => p.final === s.final)) pages.push(s)
    if (!pages.length) throw new Unproven('I couldn’t run your app')
    // What no one could see on a screen isn't proven, whatever the code says: each look has to show somewhere, before and after
    const showed = (marks: Set<number>) => { for (const v of made.plan.variants) if (!made.places.some((p, i) => p.look === (v.name ?? '') && marks.has(i + 1))) throw new Unproven(made.plan.variants.length > 1 ? 'the ' + v.name + ' ones didn’t show on a page I could compare' : 'none of them showed on a page I could compare') }
    // The same pages tell which other groups can be seen at all, so the next one isn't built in vain
    const dressed = [...new Set(pages.flatMap(p => p.dressed))].map(d => { const [tag, ...cls] = d.split(/\s+/); return { tag, cls: new Set(cls) } })
    const shown = (g: { className: string; tag: string }) => { const cls = g.className.split(' ').filter(Boolean), host = /^[a-z][^.]*$/.test(g.tag); return !cls.length || dressed.some(d => (!host || d.tag === g.tag) && cls.every(c => d.cls.has(c))) }
    // Only when every page it is on was opened: one that wasn't may still show it
    const groups = readParts(repo, true).groups, hidden = groups.filter(g => !shown(g) && g.pages.every(p => paths.includes(p))).map(g => g.id), showing = new Set(groups.filter(shown).map(g => g.id))
    keepParts(repo, kept => ({ ...kept, unseen: [...new Set([...(kept.unseen ?? []).filter(id => !showing.has(id)), ...hidden])] }))
    showed(new Set(pages.flatMap(p => p.marks)))
    pages.sort((a, b) => Number(b.marks.length > 0) - Number(a.marks.length > 0))
    // Every place is compared on at least one page. One that only showed on a page that changes by itself is looked for on another
    const same = (a: Shot, b: Shot) => a.final === b.final && a.dom === b.dom && holds(a.css, b.css) && sameImage(a.image, b.image)
    const jobs: Job[] = [], one: (Shot | undefined)[] = [], two: (Shot | undefined)[] = [], chosen: Shot[] = []
    while (chosen.length < reach) {
      const still = chosen.filter(p => jobs.every((job, i) => job.path !== p.path || one[i] && two[i] && same(one[i], two[i]))), rest = pages.filter(p => !chosen.includes(p))
      const shown = still.flatMap(p => p.marks), room = reach - chosen.length, calm = rest.filter(p => !p.restless)
      // One that never stood still can hardly be compared, so it is only for a place that shows nowhere else
      const more = covering(calm, p => p.marks, shown, room)
      if (!chosen.length) more.push(...calm.filter(p => !more.includes(p)).slice(0, Math.max(0, most - more.length)))
      if (!more.length) more.push(...covering(rest, p => p.marks, shown, room))
      if (!more.length) break
      const fresh = more.flatMap(p => modes.flatMap(mode => widths.map(size => ({ path: p.path, mode, size }))))
      const [a, b] = await twice(fresh, more, job => all(job, was), same)
      chosen.push(...more); jobs.push(...fresh); one.push(...a); two.push(...b)
    }
    // Each look's picture, from a page that shows it
    const pictures = async (attr: string, side: 'before' | 'after') => {
      const context = await open(app.url, 2)
      try {
        for (const [i, variant] of made.plan.variants.entries()) {
          const look = variant.name ?? '', numbers = made.places.flatMap((p, at) => p.look === look ? [at + 1] : []), page = pages.find(p => p.marks.some(m => numbers.includes(m)))
          if (!page) continue
          // The component's own card is seen in Light and in Dark, so what comes after is taken in both. An app with one mode is taken as it opens
          for (const mode of modes.length < 2 ? [undefined] : side === 'after' ? modes : modes.slice(0, 1)) {
            const dark = mode === 'Dark', tab = await context.newPage(), file = 'part-' + id + '-' + i + '-' + side + (dark ? '-dark' : '') + '.png'
            try {
              await tab.setViewportSize(widths[0]); if (mode) await tab.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
              // A part the app doesn't draw in Dark isn't waited for long: the card has its other picture
              if (dark) tab.setDefaultTimeout(10000)
              await tab.goto(new URL(page.path, app.url).href, { waitUntil: 'load' }); await tab.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
              if (mode) { await tab.evaluate(setMode, dark); await tab.waitForTimeout(300) }
              const at = '[' + attr + '="' + page.marks.find(m => numbers.includes(m)) + '"]'
              // A part as wide as the page is taken at a phone's width, where its words can still be read
              if (((await tab.locator(at).first().boundingBox())?.width ?? 0) > 480) { await tab.setViewportSize(widths[1]); await tab.waitForTimeout(300) }
              await tab.locator(at).first().screenshot({ path: join(shots, file), animations: 'disabled', style: 'nextjs-portal { display: none !important }' })
              const held = proof.pictures.find(p => p.look === look)
              if (dark) { if (held) held.dark = file } else if (held) held[side] = file; else proof.pictures.push({ look, before: '', after: '', [side]: file })
            } catch { /* it has no size of its own there: no picture of it */ } finally { await tab.close() }
          }
        }
      } finally { await context.close() }
    }
    await pictures(was, 'before')
    put(makePart(repo, ask, was).files, 'before')
    const after = makePart(repo, ask, now)
    put(after.files, 'after')
    step('Opened ' + (n1 => n1 + (n1 === 1 ? ' page' : ' pages'))(chosen.length), true)
    step('Comparing them')
    app = await start()
    let three = await all(jobs, now)
    const seen = new Set<number>(), differ: { i: number; why: Error }[] = [], good = new Set<string>(), skipped = new Map<string, string>()
    for (const [i, job] of jobs.entries()) {
      const a = one[i], b = two[i]
      // A page that changes by itself can't show whether this changed it
      if (!a || !b || !same(a, b)) { skipped.set(job.path, a && b ? 'before twice, ' + job.mode + ' ' + job.size.width + ' ' + differs(a, b) : 'before, did not open'); continue }
      // One that didn't open is tried once more; one that opened and differs never is: only the app without the change can excuse it
      const c = three[i] ?? (await all([job], now))[0]
      if (!c || !same(a, c)) { differ.push({ i, why: Object.assign(new Unproven('the pages didn’t look the same after'), { detail: job.path + ' ' + job.mode + ' ' + job.size.width + ' ' + differs(a, c) }) }); continue }
      good.add(job.path)
    }
    // No page opened at all with the change. Pages that opened and differ are told apart below
    if (!good.size && !skipped.size && three.every(s => !s)) throw new Unproven('I couldn’t run your app')
    // Before it says no: the app as it was, started once more. A page that differs from itself then can't blame the change
    if (differ.length) {
        put(makePart(repo, ask, was).files, 'before')
      app = await start()
      for (const d of differ) {
        const job = jobs[d.i], first = one[d.i]!
        if (skipped.has(job.path)) continue
        const other = await movesAlone(async () => (await all([job], was))[0], look => !same(first, look))
        if (!other) throw d.why
        skipped.set(job.path, 'before, started again, ' + differs(first, other))
      }
        put(after.files, 'after')
      app = await start()
    }
    // A page that changes by itself, at any size or mode, says nothing about the places on it
    for (const [i, job] of jobs.entries()) if (!skipped.has(job.path)) for (const m of one[i]!.marks) seen.add(m)
    if (made.plan.variants.some(v => !made.places.some((p, i) => p.look === (v.name ?? '') && seen.has(i + 1)))) throw Object.assign(new Unproven('the page they’re on changes by itself, so I couldn’t compare it'), { detail: [...skipped].map(s => s.join(': ')).join('\n') })
    step('Compared them', true)
    await pictures(now, 'after')
    proof.pages = [...good].filter(p => !skipped.has(p)); proof.modes = modes; proof.seen = [...seen].sort((a, b) => a - b)
    if (!proof.pages.length) throw new Unproven('I couldn’t run your app')
    // The person may have gone on working: what was proven is what is there now
    const current = makePart(repo, ask)
    if (JSON.stringify(current.changes) !== JSON.stringify(made.changes)) throw new Error('The files changed while Declar checked them. Try again.')
    return { made, proof }
  })
}

export type ValueProof = { built?: true; typed?: true; /** The pages that look the same */ opened: number; pages: string[]; modes: string[]; /** New names that could be seen on those pages */ shown: string[]; /** and those that couldn't, so nothing on a screen says they are right */ unseen: string[] }
/** The same for a change that gives typed values names: the pages that draw what it changes, and the ones the app links to, have to hold the same markup, the same
 *  rules and the same computed styles once each name is read back as its value, and give the same picture. `make` drafts the change
 *  from the app's files, and is asked again at the end, since the person may have gone on working. colored: the files with the
 *  change's colors alone, when it has some. A class that reads a color by name compiles to another rule, so the colors are compared
 *  as the page shows them, against the app as it is, and the rest rule by rule against the colors */
export async function proveValues(repo: Repo, root: string, make: () => { files: Swap[]; colored?: Swap[]; named: Named[]; /** The names its colors get */ colors?: string[] }, signal: AbortSignal, step: Step = () => undefined): Promise<ValueProof> {
  const { files, colored, named, colors } = make()
  return inCopy(repo, root, signal, step, async ({ modes, put, builds, start, open, all }) => {
    const proof: ValueProof = { opened: 0, pages: [], modes, shown: [], unseen: [], ...await builds(files) }
    step('Built a copy of your app', true)
    step('Opening its pages')
    put(files, 'before')
    const app = await start(), context = await open(app.url), page = await context.newPage()
    let paths = ['/']
    try { await page.goto(app.url, { waitUntil: 'load', timeout: 60000 }); paths = (await routes(page, app.url, most)).map(r => r.path) } catch { /* its first page alone */ } finally { await context.close() }
    paths = [...new Set([...paths, ...pagesDrawing(repo, root, files.map(f => f.path)).slice(0, reach)])]
    const pages: Shot[] = []
    for (const s of await all(paths.map(path => ({ path, mode: 'Light', size: widths[0] })), '', true)) if (s && !pages.some(p => p.final === s.final)) pages.push(s)
    if (!pages.length) throw new Unproven('I couldn’t run your app')
    // A page that draws nothing can't show a name: left out here, or each look at it would wait 20 seconds more
    const lit = pages.filter(p => !p.blank).sort((a, b) => Number(!!a.restless) - Number(!!b.restless))
    if (!lit.length) throw Object.assign(new Unproven('none of them showed on a page I could compare'), { detail: 'Opened, and nothing came on: ' + pages.map(p => p.path).join(', ') })
    // The pages that show each name at least once, and up to six in all
    const becomes = namesOf(files, named, colors), on = new Map(lit.map(p => [p, namesOn({ path: p.path, mode: p.mode, width: p.width, before: p.values!.classes, after: [], drawn: p.drawn }, becomes)]))
    const drew = covering(lit, p => on.get(p)!, [], reach)
    // The rest first from pages that show one too: one that shows none proves nothing (3 of 6 on TailAdmin, 23 Dec)
    drew.push(...lit.filter(p => !drew.includes(p)).sort((a, b) => Number(!on.get(a)!.length) - Number(!on.get(b)!.length)).slice(0, Math.max(0, most - drew.length)))
    const jobs = drew.flatMap(p => modes.flatMap(mode => widths.map(size => ({ path: p.path, mode, size }))))
    proof.opened = Math.min(drew.length + pages.length - lit.length, Math.max(most, drew.length))
    const shows = (a: Shot, b: Shot | undefined) => !b ? 'did not open' : a.final !== b.final || a.dom !== b.dom ? differs(a, { ...b, css: a.css }) : sameImage(a.image, b.image) ? undefined : differs({ ...a, css: [] }, { ...b, css: [] })
    const differ = (a: Shot, b: Shot | undefined, names: Named[]) => !b || a.final !== b.final || a.dom !== b.dom ? shows(a, b) : valuesDiffer(a.values!, b.values!, names) ?? shows(a, b)
    const read = (some: Job[]) => all(some, '', true), was = colored ? await looks(jobs, pages, read) : undefined
    if (colored) { put(files, 'before'); put(colored, 'after'); await start() }
    const [one, two] = await twice(jobs, colored ? [] : pages, read, (a, b) => !differ(a, b, []))
    step('Opened ' + proof.opened + (proof.opened === 1 ? ' page' : ' pages'), true)
    step('Comparing them')
    put(files, 'after')
    await start()
    const three = await all(jobs, '', true), moves = new Map<string, string>(), good = new Set<string>(), bad: { job: Job; first: Shot; why: string; plain?: true }[] = []
    for (const [i, job] of jobs.entries()) {
      const a = one[i], self = a ? differ(a, two[i], []) : 'did not open'
      // A page that changes by itself can't show whether this changed it
      if (!a || self) { moves.set(job.path, self!); continue }
      const after = three[i] ??= (await all([job], '', true))[0], why = differ(a, after, named), first = was?.[i], color = was && !why ? first ? shows(first, after) : 'did not open' : undefined
      if (why) bad.push({ job, first: a, why }); else if (color && !first) moves.set(job.path, color); else if (color) bad.push({ job, first: first!, why: color, plain: true }); else good.add(job.path)
    }
    // Before it says no: the app as it was, started once more. A page that then differs from itself can't blame the change
    for (const plain of [undefined, true] as const) {
      const wrong = bad.filter(b => b.plain === plain)
      if (!wrong.length) continue
      put(files, 'before')
      if (!plain && colored) put(colored, 'after')
      await start()
      const unlike = plain ? shows : (a: Shot, b: Shot | undefined) => differ(a, b, [])
      for (const { job, first, why } of wrong) {
        if (moves.has(job.path)) continue
        const other = await movesAlone(async () => (await all([job], '', true))[0], seen => !!unlike(first, seen))
        if (!other) throw Object.assign(new Unproven('the pages didn’t look the same after'), { detail: job.path + ' ' + job.mode + ' ' + job.size.width + ' ' + why })
        moves.set(job.path, 'started again, ' + unlike(first, other))
      }
    }
    proof.pages = [...good].filter(path => !moves.has(path))
    if (!proof.pages.length) throw Object.assign(new Unproven('the pages change by themselves, so I couldn’t compare them'), { detail: [...moves].map(m => m.join(': ')).join('\n') })
    // A page where none of the new names shows was opened, not compared: empty before and after is not the same as unchanged
    const where = whereShown(jobs.flatMap((job, i) => { const a = one[i], b = three[i]; return a && b && proof.pages.includes(job.path) ? [{ path: job.path, mode: job.mode, width: job.size.width, before: a.values!.classes, after: b.values!.classes, drawn: b.drawn, ...(was?.[i] ? { original: was[i]!.values!.classes } : {}) }] : [] }), named, colors)
    if (!where.pages.length) throw Object.assign(new Unproven('none of them showed on a page I could compare'), { detail: 'Opened, with no new name in sight: ' + proof.pages.join(', ') })
    proof.pages = where.pages; proof.shown = [...where.shown, ...where.painted]; proof.unseen = where.unseen
    step('Compared them', true)
    if (JSON.stringify(make().files) !== JSON.stringify(files)) throw new Error('The files changed while Declar checked them. Try again.')
    return proof
  })
}
