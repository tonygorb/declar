// Which stylesheets an app loads (22 Dec: Declar read its own unused src/styles.css and drafted 14 wrong tokens from it). A
// stylesheet counts when code imports it, a page links it, a config names it, or a stylesheet that counts @imports it. When the
// repo shows no load Declar can follow, or loads one that isn't here (a built file), every stylesheet counts: nothing real is
// left out on a guess.
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { repoFiles } from './adopt.ts'
import { gitSync } from './store.ts'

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
  if (beside.length || /^\.\.?\//.test(clean)) return beside
  // @/styles/app.css, ~/app.css, @acme/ui/globals.css, /src/app.css: the longest ending the repo has
  const parts = clean.replace(/^[/~]+/, '').split('/')
  for (let i = 0; i < parts.length; i++) {
    const tail = parts.slice(i).join('/')
    const found = [...new Set(endings.flatMap(ending => { const path = tail + ending; return (byName.get(path.slice(path.lastIndexOf('/') + 1)) ?? []).filter(file => file === path || file.endsWith('/' + path)) }))]
    if (found.length) return found
  }
  return []
}

/** The stylesheets the app loads, or undefined when the repo doesn't show it */
export function loadedSheets(repo: Repo): Set<string> | undefined {
  const files = repoFiles(repo, patterns, 1_000_000).filter(file => !/\.(test|spec|d)\.[jt]sx?$/.test(file))
  const sheets = files.filter(file => sheet.test(file))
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
  const built = (from: string, name: string) => {
    const clean = name.replace(/^[@~]\//, '/')
    const paths = clean.startsWith('/') ? ['', 'public/', 'static/', 'src/'].map(dir => dir + clean.slice(1)) : [posix.normalize(posix.join(posix.dirname(from), clean))]
    return paths.some(path => { if (path.startsWith('..')) return false; try { return existsSync(join(repo.path, path)) || !!gitSync(repo.path, 'check-ignore', '--', path) } catch { return false } })
  }
  let shown = false
  for (const file of files) if (!sheet.test(file)) for (const name of named(file, read(file))) {
    const found = follow(file, name)
    if (!found && !config.test(file) && !/^(\w+:|\/\/)/.test(name) && built(file, name)) return undefined
    // A CSS module styles its component; it doesn't show how the app loads its own stylesheet
    if (found && !config.test(file) && !/\.module\.\w+$/.test(name)) shown = true
  }
  return shown ? loaded : undefined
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
