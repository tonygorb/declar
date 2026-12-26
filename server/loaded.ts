// Which stylesheets an app loads (22 Dec: Declar read its own unused src/styles.css and drafted 14 wrong tokens from it). A
// stylesheet counts when code imports it, a page links it, a config names it, or a stylesheet that counts @imports it. When the
// repo shows no load Declar can follow, or loads one that isn't here (a built file), every stylesheet counts: nothing real is
// left out on a guess.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { gitSync } from './store.ts'

// One draft asks what the app loads twenty times over, and each answer reads every file: on an app of 1,000 files a draft took 30 to
// 65 seconds, and an agent ran out of time (26 Dec). While `readOnce` runs, each question is asked of the disk once. Only for work
// that changes no file of the app and waits for nothing
let answers: Map<string, unknown> | undefined
export function readOnce<T>(work: () => T): T {
  if (answers) return work()
  answers = new Map()
  try { return work() } finally { answers = undefined }
}
export function onceFor<T>(key: string, read: () => T): T {
  if (!answers) return read()
  if (!answers.has(key)) answers.set(key, read())
  return answers.get(key) as T
}

// The repo's files, here so the store can read what the app loads too (server/adopt.ts gives it on)
const skip = /(^|\/)(node_modules|dist|dist-local|build|out|vendor|\.next|\.nuxt|\.svelte-kit|coverage|tests?|__tests__|fixtures|__fixtures__|\.declar)\//
export const repoFiles = (repo: Repo, patterns: string[], limit = 2_000_000) => [...onceFor(['files', repo.path, limit, ...patterns].join('\n'), () => listFiles(repo, patterns, limit))]
function listFiles(repo: Repo, patterns: string[], limit: number) {
  let files: string[]
  try { files = gitSync(repo.path, 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...patterns).split('\n').filter(Boolean) } catch { return [] }
  return files.filter(file => !skip.test(file)).filter(file => { try { return statSync(join(repo.path, file)).size < limit } catch { return false } })
}

const sheet = /\.(css|scss|sass|less|pcss|postcss|styl)$/
const script = /\.([cm]?[jt]sx?|vue|svelte|astro|mdx)$/
const config = /(^|\/)(package|angular|project|components|nx)\.json$|\.config\.[cm]?[jt]s$/
const patterns = ['*.css', '*.scss', '*.sass', '*.less', '*.pcss', '*.postcss', '*.styl', '*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs', '*.mts', '*.cts', '*.vue', '*.svelte', '*.astro', '*.mdx',
  '*.html', '*.htm', '*.ejs', '*.hbs', '*.njk', '*.liquid', '*.php', '*.erb', '*.twig', '*.pug', '*.jinja', '*.j2', 'package.json', 'angular.json', 'project.json', 'components.json', 'nx.json']
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[1])
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')

/** The stylesheets one file loads, as it writes them */
function named(path: string, text: string) {
  const file = '([^"\'`\\s()<>]+?\\.(?:css|scss|sass|less|pcss|postcss|styl))(?:\\?[^"\'`]*)?'
  // A config names a file on its own or inside a command ("tailwindcss -i ./src/input.css -o dist/output.css")
  if (config.test(path)) return all(text, /([\w@~./-]+\.(?:css|scss|sass|less|pcss|postcss|styl))\b/g)
  if (sheet.test(path)) return all(bare(text), /@(?:import|use|forward|reference)\s+(?:\([^)]*\)\s*)?(?:url\(\s*)?["']?([^"'\s();]+)/g).filter(name => !/^(https?:|sass:|tailwindcss$)/.test(name))
  // A line comment's import isn't one; the // of a web address is no comment
  const code = bare(text).replace(/(^|\s)\/\/[^\n]*/g, '$1')
  return [...(script.test(path) ? [...all(code, new RegExp('(?:\\bimport|\\bfrom|\\brequire\\(|\\bimport\\(|\\bnew URL\\()\\s*["\'`]' + file + '["\'`]', 'g'))] : []),
    ...all(code, new RegExp('(?:\\b(?:href|src)\\s*[=:]\\s*\\{?|\\burl\\()\\s*["\'`]?' + file + '(?=["\'`\\s)>])', 'g')),
    // <style> blocks that @import
    ...all(code, new RegExp('@import\\s+(?:url\\(\\s*)?["\']' + file + '["\']', 'g'))]
}

// Every path by name, once per list: compared one by one, 2,000 files held the app up for five seconds (22 Dec)
const indexes = new WeakMap<string[], { paths: Set<string>; byName: Map<string, string[]> }>()
function indexOf(files: string[]) {
  const known = indexes.get(files)
  if (known) return known
  const byName = new Map<string, string[]>()
  for (const file of files) { const name = file.slice(file.lastIndexOf('/') + 1), list = byName.get(name); if (list) list.push(file); else byName.set(name, [file]) }
  const made = { paths: new Set(files), byName }
  indexes.set(files, made)
  return made
}
/** The repo's file a load names: beside the file that writes it, else (an alias, a package, a root address) every file ending so */
export function resolveIn(from: string, name: string, files: string[], endings = ['']) {
  const clean = name.replace(/[?#].*$/, '')
  const { paths, byName } = indexOf(files)
  const at = (path: string) => { for (const ending of endings) if (paths.has(path + ending)) return [path + ending]; return [] }
  const beside = at(posix.normalize(posix.join(posix.dirname(from), clean)))
  // './card.js' is card.tsx or card.ts where TypeScript is written for Node: it names the file a build makes (its own files only, never chart.js)
  const compiled = (): string[] => /^(\.\.?|[@~#])\//.test(clean) && /\.jsx?$/.test(clean) && endings.includes('.tsx') ? resolveIn(from, clean.replace(/\.jsx?$/, ''), files, endings) : []
  if (beside.length) return beside
  if (/^\.\.?\//.test(clean)) return compiled()
  // @/styles/app.css, ~/app.css, @acme/ui/globals.css, /src/app.css: the longest ending the repo has
  const parts = clean.replace(/^[/~]+/, '').split('/')
  for (let i = 0; i < parts.length; i++) {
    const tail = parts.slice(i).join('/')
    const found = [...new Set(endings.flatMap(ending => { const path = tail + ending; return (byName.get(path.slice(path.lastIndexOf('/') + 1)) ?? []).filter(file => file === path || file.endsWith('/' + path)) }))]
    if (found.length) return found
  }
  return compiled()
}

/** The color-scheme the app's page sets outside its stylesheets, as a stylesheet would say it: the page's meta tag, Next's viewport,
 *  Tailwind's scheme- classes on <html>, or code that sets it as it runs (next-themes does). '' when none does */
export function pageScheme(repo: Repo): string {
  let set = ''
  for (const file of repoFiles(repo, patterns, 1_000_000)) {
    if (sheet.test(file) || config.test(file) || /\.(test|spec|d)\.[jt]sx?$/.test(file)) continue
    let text: string
    try { text = bare(readFileSync(join(repo.path, file), 'utf8')) } catch { continue }
    if (!/color-?scheme|\bscheme-|next-themes/i.test(text)) continue
    if (/from\s+["']next-themes["']|documentElement\.style\.(colorScheme\s*=|setProperty\(\s*["']color-scheme)/.test(text)) return ':root { color-scheme: light dark }'
    const meta = /<meta\b[^>]*\bname=["']color-scheme["'][^>]*>/i.exec(text)?.[0]
    const said = (meta && /\bcontent=["']([^"']+)/i.exec(meta)?.[1]) ?? /\bviewport\b[^=]*=\s*\{[^}]*\bcolorScheme:\s*["']([^"']+)/.exec(text)?.[1]
      ?? /<html\b[^>]*\b(?:color-scheme|colorScheme):\s*["']?([a-z ]+)/.exec(text)?.[1] ?? /<html\b[^>]*["'\s]scheme-((?:only-)?(?:light-dark|light|dark))\b/.exec(text)?.[1].replace(/-/g, ' ')
    if (said) set = ':root { color-scheme: ' + said.replace(/[^a-z ]/gi, '') + ' }'
  }
  return set
}

/** The stylesheets the app loads, or undefined when the repo doesn't show it */
export const loadedSheets = (repo: Repo): Set<string> | undefined => { const loaded = onceFor('loaded\n' + repo.path, () => followLoads(repo)); return loaded && new Set(loaded) }
function followLoads(repo: Repo): Set<string> | undefined {
  const files = repoFiles(repo, patterns, 1_000_000).filter(file => !/\.(test|spec|d)\.[jt]sx?$/.test(file))
  const sheets = files.filter(file => sheet.test(file))
  if (!sheets.length) return undefined
  const read = (file: string) => { try { return readFileSync(join(repo.path, file), 'utf8') } catch { return '' } }
  const loaded = new Set<string>()
  const follow = (from: string, name: string) => {
    const found = resolveIn(from, name, sheets, sheet.test(name) ? [''] : ['.scss', '.sass', '.css', '.less', '.pcss'])
      // Sass writes _tokens.scss as "tokens"
      .concat(sheet.test(from) ? resolveIn(from, name.replace(/([^/]+)$/, '_$1'), sheets, ['', '.scss', '.sass']) : [])
    for (const file of found) if (!loaded.has(file)) { loaded.add(file); for (const next of named(file, read(file))) follow(file, next) }
    return found.length > 0
  }
  // A stylesheet the repo loads but doesn't keep: on disk or git-ignored, so it's built from one of these. A name that is neither
  // is text in code (a template that writes an app's files), not a load
  const maybe = new Set<string>()
  const builtAt = (from: string, name: string) => {
    const clean = name.replace(/^[@~]\//, '/')
    const paths = clean.startsWith('/') ? ['', 'public/', 'static/', 'src/'].map(dir => dir + clean.slice(1)) : [posix.normalize(posix.join(posix.dirname(from), clean))]
    for (const path of paths) if (!path.startsWith('..')) maybe.add(path)
  }
  // A name with no folder is a file beside the one that writes it, or at the root the app serves or builds from. In code that writes
  // other pages (<link href="kit.css"> in a script's text) it named every kit.css in the repo (23 Dec)
  const served = /^(.*\/)?(public|static|src)\/[^/]+$|^[^/]+$/
  const elsewhere = (file: string, name: string) => script.test(file) && !/[/\\]/.test(name) && !resolveIn(file, './' + name, sheets).length && !resolveIn(file, name, sheets).some(path => served.test(path))
  let shown = false, imported = false
  const apart: [string, string][] = []
  for (const file of files) if (!sheet.test(file)) for (const name of named(file, read(file))) {
    if (elsewhere(file, name)) continue
    // A page of its own, that starts none of the app's code and links the stylesheet beside it, waits for the rest
    if (/\.html?$/.test(file) && !/(^|\/)index\.html?$/.test(file) && !/^([/@~]|\w+:)/.test(name) && !/type=["']?module|\{[{%]/.test(read(file))) { apart.push([file, name]); continue }
    const found = follow(file, name)
    if (found && script.test(file) && !/\.module\.\w+$/.test(name)) imported = true
    if (!found && !config.test(file) && !/^(\w+:|\/\/)/.test(name)) builtAt(file, name)
    // A CSS module styles its component; it doesn't show how the app loads its own stylesheet
    if (found && !config.test(file) && !/\.module\.\w+$/.test(name)) shown = true
  }
  // Where code imports the app's own stylesheet, such a page is something else (a slide deck, an embed). Where none does, it's the app
  if (!imported) for (const [file, name] of apart) if (follow(file, name)) shown = true; else builtAt(file, name)
  if (!shown) return undefined
  // Git is asked once for all of them: once per name, a folder of web pages held the app up for 14 seconds (22 Dec)
  const paths = [...maybe]
  if (paths.some(path => existsSync(join(repo.path, path)))) return undefined
  // Exit 1: none is ignored. Any other is one path Git refuses (past a link, in a submodule): then that half is asked again
  const ignored = (list: string[]): boolean => {
    try { return !!gitSync(repo.path, 'check-ignore', '--', ...list) }
    catch (error) { if ((error as { status?: number }).status === 1 || list.length < 2) return false; const half = list.length >> 1; return ignored(list.slice(0, half)) || ignored(list.slice(half)) }
  }
  for (let i = 0; i < paths.length; i += 500) if (ignored(paths.slice(i, i + 500))) return undefined
  return loaded
}

/** The variables the app's styles read with no fallback and nothing in the repo sets: written at runtime, or in a file that isn't
 *  here (22 Dec: Declar's own look is written from its system file, so its import found 9 of 100 tokens and didn't say so) */
export function unsetVariables(repo: Repo): string[] {
  const loaded = loadedSheets(repo)
  const files = repoFiles(repo, patterns, 1_000_000).filter(file => !config.test(file) && !/\.(test|spec|d)\.[jt]sx?$/.test(file) && (!sheet.test(file) || !loaded || loaded.has(file)))
  const texts = files.map(file => { try { return { file, text: bare(readFileSync(join(repo.path, file), 'utf8')) } } catch { return { file, text: '' } } })
  const uses = new Map<string, number>(), set = new Set<string>()
  for (const { file, text } of texts) {
    if (sheet.test(file)) for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) uses.set(m[1], (uses.get(m[1]) ?? 0) + 1)
    for (const m of text.matchAll(/(--[\w-]+)["'`\]]*\s*:|["'`](--[\w-]+)["'`]|@property\s+(--[\w-]+)/g)) set.add(m[1] ?? m[2] ?? m[3])
  }
  const missing = [...uses].filter(([name]) => !set.has(name)).sort((a, b) => b[1] - a[1]).map(([name]) => name)
  if (!missing.length) return []
  // A package's stylesheet can set them (@radix-ui/themes/styles.css): read where it's installed, and nothing is said where it isn't
  for (const { file, text } of texts) for (const name of named(file, text)) {
    if (/^(\.|\/|[@~]\/|\w+:)/.test(name)) continue
    const path = join(repo.path, 'node_modules', name)
    if (existsSync(path) && /\.css$/.test(path)) for (const m of readFileSync(path, 'utf8').matchAll(/(--[\w-]+)\s*:/g)) set.add(m[1])
    else if (/\//.test(name) && !resolveIn(file, name, files).length) return []
  }
  return missing.filter(name => !set.has(name))
}
