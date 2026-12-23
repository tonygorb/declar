// Tailwind 3 keeps its names in tailwind.config: `primary: 'hsl(var(--primary))'` is what makes bg-primary a color. Tailwind 4 keeps
// them in the stylesheet (@theme). Declar reads a config as text and never runs it.
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Change } from '../shared/system.ts'
import type { Repo } from '../shared/workspace.ts'
import { gitSync } from './store.ts'
import { configColors } from './tailwind-colors.ts'

const list = (repo: Repo, ...patterns: string[]) => { try { return gitSync(repo.path, 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...patterns).split('\n').filter(path => path && !/(^|\/)(node_modules|dist|build|out|vendor|\.next|\.declar)\//.test(path)) } catch { return [] } }
const text = (repo: Repo, path: string) => { try { return readFileSync(join(repo.path, path), 'utf8') } catch { return '' } }
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** The app's tailwind.config files, as text: what a variable's readers and a rename need, and not code Declar measures */
export const tailwindConfigs = (repo: Repo) => list(repo, 'tailwind.config.*', '**/tailwind.config.*')
  .filter(path => /\.[cm]?[jt]s$/.test(path)).map(path => ({ path, text: text(repo, path) }))

/** The app builds with Tailwind 3, which doesn't know @theme: a class named there paints nothing. Its stylesheet says which one it
 *  is; where it doesn't, the installed version or the one package.json asks for. `sheets`: the stylesheets it loads */
export function tailwind3(repo: Repo, sheets: string[]) {
  const css = sheets.map(path => bare(text(repo, path))).join('\n')
  if (/@import\s+["']tailwindcss["']|@import\s+["']tailwindcss\/(theme|utilities\.css|preflight)|@theme\b/.test(css)) return false
  if (/@tailwind\s+(base|components)\b|@import\s+["']tailwindcss\/(base|components)\b/.test(css)) return true
  for (const path of list(repo, 'package.json', '**/package.json')) {
    const dir = posix.dirname(path)
    try {
      const { dependencies, devDependencies } = JSON.parse(text(repo, path)) as Record<string, Record<string, string> | undefined>
      const asked = dependencies?.tailwindcss ?? devDependencies?.tailwindcss
      if (!asked) continue
      const installed = [dir, '.'].map(at => text(repo, posix.join(at, 'node_modules/tailwindcss/package.json'))).find(Boolean)
      if (/^\D*3(\.|$)/.test(installed ? (JSON.parse(installed) as { version: string }).version : asked)) return true
    } catch { /* not a package.json Declar can read */ }
  }
  return false
}

/** The folders whose package.json asks for Tailwind, the repo's own first */
const tailwindFolders = (repo: Repo) => [...new Set(['.', ...list(repo, 'package.json', '**/package.json').filter(path => {
  try { const pkg = JSON.parse(text(repo, path)) as Record<string, Record<string, string> | undefined>; return !!(pkg.dependencies?.tailwindcss ?? pkg.devDependencies?.tailwindcss) } catch { return false }
}).map(path => posix.dirname(path))])]
/** The Tailwind releases the app's lockfiles name (Lovable leaves an old package-lock.json beside bun.lock), or what its package.json
 *  asks for. A copy another package brings for itself doesn't count: lovable-tagger has Tailwind 3 of its own */
export function lockedTailwind(repo: Repo) {
  const found = new Set<string>(), folders = tailwindFolders(repo), all = (body: string, ...patterns: RegExp[]) => { for (const pattern of patterns) for (const m of body.matchAll(pattern)) found.add(m[1]) }
  for (const at of folders) {
    const read = (file: string) => text(repo, posix.join(at, file))
    all(read('package-lock.json'), /"(?:(?!node_modules\/)[\w@.-]+\/)*node_modules\/tailwindcss":\s*\{\s*"version":\s*"([^"]+)"/g)
    all(read('bun.lock'), /"tailwindcss":\s*\["tailwindcss@([^"]+)"/g)
    all(read('pnpm-lock.yaml'), /\n\s+tailwindcss:\n\s+specifier: [^\n]+\n\s+version: ([^\s(]+)/g)
    all(read('yarn.lock'), /\n"?tailwindcss@[^\n]*:\n\s+version:? "?([^"\s]+)/g)
  }
  if (!found.size) for (const at of folders) try { const pkg = JSON.parse(text(repo, posix.join(at, 'package.json'))) as Record<string, Record<string, string> | undefined>, asked = pkg.dependencies?.tailwindcss ?? pkg.devDependencies?.tailwindcss; if (asked) found.add(asked) } catch { /* not a package.json Declar can read */ }
  return [...found]
}
/** Tailwind 4's installed theme.css, in the repo's folder or the app's own */
export const installedTheme = (repo: Repo) => tailwindFolders(repo).map(at => text(repo, posix.join(at, 'node_modules/tailwindcss/theme.css'))).find(Boolean) ?? ''

/** The first variable a change would write as a bare color with its own transparency ("0 0% 9% / 0.5") where what reads it adds
 *  one too: hsl(0 0% 9% / 0.5 / 0.8) is no color, so it paints nothing. Tailwind 3 does that for bg-primary/50 (22 Dec) */
export function fadedTwice(repo: Repo, changes: Change[]) {
  const faded = (line: string) => [...line.matchAll(/(--[\w-]+)\s*:\s*-?[\d.]+(?:deg)?[\s,]+[\d.]+%?[\s,]+[\d.]+%?\s*\/\s*[\d.]+/g)].map(m => m[1])
  const found = changes.flatMap(change => change.kind === 'code' && change.value && /\.css$/.test(change.id) ? change.value.edits.flatMap(edit => {
    const had = faded(edit.before), names = [...edit.before.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1])
    // A renamed line is read by its old name until the change is applied
    return faded(edit.after).filter(name => !had.length || !had.includes(name) && names.includes(name)).map(name => ({ name, read: [name, ...names] }))
  }) : [])
  if (!found.length) return undefined
  const sheets = list(repo, '*.css'), configs = tailwindConfigs(repo).map(file => file.text).join('\n'), css = sheets.map(path => bare(text(repo, path))).join('\n'), three = tailwind3(repo, sheets)
  const reads = (where: string, name: string, end: string) => new RegExp('\\b(?:hsl|rgb)a?\\(\\s*var\\(\\s*' + name + '\\s*\\)\\s*' + end).test(where)
  return found.find(({ read }) => read.some(name => reads(configs + '\n' + css, name, '[/,]') || three && reads(configs, name, '\\)')))?.name.slice(2)
}

/** The app builds with Tailwind 3, by every stylesheet it has */
export const usesTailwind3 = (repo: Repo) => tailwind3(repo, list(repo, '*.css'))
/** The colors an app on Tailwind 3 has in its config and in Tailwind itself, with the config they are written in. Only for an app
 *  with one tailwind.config: with several, which one a page uses isn't written down, so none is read */
export function tailwind3Colors(repo: Repo) {
  const configs = tailwindConfigs(repo)
  if (configs.length !== 1) return undefined
  if (!usesTailwind3(repo)) return undefined
  const files = list(repo, '*.css', '*.scss', '*.tsx', '*.jsx', '*.ts', '*.js', '*.mdx', '*.vue', '*.svelte', '*.html', '*.astro').filter(path => !/\.(test|spec|d)\.[jt]sx?$|\.config\.[cm]?[jt]s$/.test(path)).map(path => ({ path, text: text(repo, path) }))
  return { ...configs[0], files, colors: configColors(configs[0].text, files) }
}
