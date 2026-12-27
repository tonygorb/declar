// D118: an app read into the standard's parts (shared/standard.ts), from its own files: its markup and stylesheets, its own
// installed Tailwind's theme.css, next/font, and its components where components.json puts them (shadcn's ui alias).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Repo } from '../shared/workspace.ts'
import { declaredOf, fontsOf, readStandard, themeOf, type CodeValue, type Standard } from '../shared/standard.ts'
import { sources, styles } from './adopt.ts'
import { readOnce, repoFiles, resolveIn } from './loaded.ts'
import { installedTheme, lockedTailwind, tailwind3, tailwindConfigs } from './tailwind.ts'
import { tailwind4Theme } from '../shared/tailwind4-palette.ts'
import { notInstalled } from './capture.ts'
import { choicesOf } from './props.ts'
import { heldFor, nothingSaid, valuesFor } from './value-turn.ts'
import { colorsWithStays, placesTyped } from './coverage.ts'
import type { HeldValues, TypedColor } from '../shared/color-roles.ts'
import { revertedBy } from '../shared/changes.ts'
import { configBlocked, configColors, configHome, configTheme, usedNames, withEdits } from './tailwind-colors.ts'
import { resolver, draftProposal, proposalsOf, readData, readSystem, reviseProposal, writeData } from './store.ts'
import { colorRolesDraft, colorsWhy, notColor, valuesWhy, type ColorQuestion, type ColorRoles, type CleanupInput, type Read, jobOf, jobsLine, leftFor, leftWhy, looksFor, manyJobs, markup, utility } from '../shared/color-roles.ts'
import { leftLine, placesLeft, type LeftBy } from '../shared/left-colors.ts'
import { colorLike, syncAddedLines } from '../shared/css-writeback.ts'
import { distance, hexOf, toOklch, toRgb, type DtcgColor } from '../shared/color.ts'
import { readValue } from '../shared/css-tokens.ts'
import { cssName, resolveToken, type Change, type Draft, type Token } from '../shared/system.ts'
import { shadowNameWrong, shadowReader, shadowText } from './class-steps.ts'
import { typedColors, type Place } from '../shared/mess.ts'
import { appOf, classSwapper, groupsOf, order, order3 } from './class-colors.ts'

export type FoundComponent = { name: string; file: string; parts: number; variants?: number; sizes?: number; importedIn: number
  /** sc-std-component: every <Name> the app writes outside the ui folder, and the files they're in */ uses?: number; usedIn?: number
  /** Each cva variant with the places that pick it; a variant only an expression picks says so */ variantList?: { name: string; places: number; byCondition?: boolean; isDefault?: boolean }[]
  /** Each cva size, its height class and the places that pick it */ sizeList?: { name: string; cls: string; places: number; isDefault?: boolean }[]
  /** The tokens its classes read, and the values its classes write that no token holds */ tokens?: string[]; codeOnly?: string[] }
export type StandardRead = Standard & { components: FoundComponent[]; componentsFrom?: string
  /** Component files in a language Declar can't read yet: how many, in which, and every component file there is */ unread?: { files: number; kinds: string[]; all: number } }

/** The installed Tailwind's own theme. An app that was only cloned has none: then the colors Declar carries, for the releases they were
 *  checked in, by the versions the app's lockfiles name (shared/tailwind4-palette.ts); nothing for any other, or on Tailwind 3 */
export function themeCssOf(repo: Repo) { return installedTheme(repo) || (tailwind3(repo, styles(repo)) ? '' : tailwind4Theme(...lockedTailwind(repo))) }
/** The app's classes use Tailwind 4's own colors, and nothing here says what they are: its packages aren't installed, and its version is
 *  one Declar hasn't checked, or isn't written down */
export function colorsUnread(repo: Repo) {
  if (tailwind3(repo, styles(repo)) || themeCssOf(repo) || !notInstalled(repo)) return false
  const known = themeOf(tailwind4Theme('4.3.5'))
  return [...usedNames(sources(repo))].some(name => known.has('--color-' + name) && !/^(white|black)$/.test(name))
}

/** components.json's ui alias ("@/components/ui") as a folder in the repo, when the folder is there */
export function uiFolderOf(repo: Repo) {
  try {
    const config = JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { aliases?: { ui?: string; components?: string } }
    const alias = config.aliases?.ui ?? (config.aliases?.components ? config.aliases.components + '/ui' : undefined)
    if (!alias) return undefined
    // "@/" is the repo's root, or its src folder as Next.js and Vite set it up (22 Dec: every src app's components were missed)
    const folder = alias.replace(/^[@~]\//, '')
    return ['', 'src/', 'app/', 'resources/js/'].map(root => root + folder).find(path => existsSync(join(repo.path, path)))
  } catch { return undefined }
}

const pascal = (file: string) => file.replace(/\.[jt]sx?$/, '').split(/[-_]/).map(w => w[0]?.toUpperCase() + w.slice(1)).join('')

/** Every component the app's other files draw, by the file that defines it: "src/ui/dialog.tsx" → Dialog → the files with <Dialog>.
 *  Re-exports (an index.ts) are followed to the definition */
function drawnIn(files: { path: string; text: string }[], exported = exportsOf) {
  const code = files.filter(f => /\.[jt]sx?$/.test(f.path)), names = code.map(f => f.path), text = new Map(code.map(f => [f.path, f.text]))
  const endings = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js']
  const origin = (file: string, name: string, depth = 0): string | undefined => {
    const body = text.get(file) ?? ''
    if (exported(body).includes(name)) return file
    if (depth < 4) for (const m of body.matchAll(/export\s*(?:\*|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]/g)) {
      if (m[1] && !new RegExp('\\b' + name + '\\b').test(m[1])) continue
      for (const next of resolveIn(file, m[2], names, endings)) { const found = origin(next, name, depth + 1); if (found) return found }
    }
    return undefined
  }
  const out = new Map<string, Map<string, Set<string>>>()
  for (const f of code) for (const m of f.text.matchAll(/import\s+(\w+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*['"]([^'"]+)['"]/g)) {
    const wanted = [...(m[1] && m[1] !== 'type' ? [[m[1], m[1]]] : []), ...(m[2] ?? '').split(',').map(part => { const [name, as] = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/); return [name, as ?? name] })]
    for (const [name, as] of wanted) {
      if (!/^[A-Z]\w*$/.test(name) || !/^[A-Z]\w*$/.test(as) || !new RegExp('<' + as + '[\\s/>]').test(f.text)) continue
      const file = resolveIn(f.path, m[3], names, endings).map(at => origin(at, name)).find(Boolean)
      if (!file || file === f.path || !/\.[jt]sx$/.test(file)) continue
      const own = out.get(file) ?? new Map<string, Set<string>>()
      out.set(file, own.set(name, (own.get(name) ?? new Set<string>()).add(f.path)))
    }
  }
  return out
}
/** The component names a file defines and exports: Dialog, not TOAST_MS */
const exportsOf = (text: string) => [...new Set([...[...text.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)].flatMap(m => m[1].split(',').map(part => part.trim().split(/\s+as\s+/).pop()!)),
  ...[...text.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+(\w+)/g)].map(m => m[1])].filter(name => /^[A-Z]\w*[a-z]|^[A-Z]$/.test(name)))]
/** Names that start with another one in their file are its parts: CardHeader and CardTitle beside Card */
const wholes = (names: string[]) => names.filter(name => !names.some(other => other !== name && name.startsWith(other) && /^[A-Z]/.test(name.slice(other.length))))

/** Tests and stories: what they draw is no use in the app */
const aside = /\.(test|spec|stories|story|cy)\.\w+$|(^|\/)(__mocks__|e2e|cypress|stories|\.storybook)\//
/** What a file gives out as its one default thing, by name: function Card, memo(Card), or the file's own name when it has none */
const defaultOf = (text: string, file: string) => /export\s+default\s+(?:async\s+)?(?:function\*?\s+|class\s+)([A-Z]\w*)/.exec(text)?.[1] ?? /export\s+default\s+(?:[\w.]+\(\s*)*([A-Z]\w*)\s*[;,)\n]/.exec(text + '\n')?.[1]
  ?? (/export\s+default\b/.test(text) ? pascal(file.replace(/\/index\.\w+$/, '').replace(/^.*\//, '')) : undefined)
/** Every component the app draws from another file: where it is written, under its own name, and the files that draw it. Read through index
 *  files, through a name given on the way (Button as Btn), and through a default import, which can be called anything */
function usedIn(repo: Repo, files: { path: string; text: string }[]) {
  const code = files.filter(f => /\.[jt]sx?$/.test(f.path) && !aside.test(f.path)), names = code.map(f => f.path), text = new Map(code.map(f => [f.path, f.text]))
  const endings = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js'], given = new Map(code.map(f => [f.path, exportsOf(f.text)]))
  type At = { file: string; name: string }
  const apps = repoFiles(repo, ['package.json', '**/package.json']).map(at => { const root = at.replace(/package\.json$/, ''); try { const { name, dependencies, devDependencies } = JSON.parse(readFileSync(join(repo.path, at), 'utf8')); return { root, name, needs: { ...dependencies, ...devDependencies } } } catch { return { root, name: undefined, needs: {} } } }).sort((a, b) => b.root.length - a.root.length)
  const appOf = (file: string) => apps.find(a => file.startsWith(a.root))?.root ?? ''
  /** The file an import leads to, or none when that isn't certain: beside the file that writes it; else in the same app, where the usual
   *  short names point (as for components.json above), or the only file there that ends so. An installed package is never a file here */
  const leadsTo = (from: string, spec: string) => {
    if (/^\.\.?(\/|$)/.test(spec)) return resolveIn(from, spec, names, endings)
    const pkg = /^(@[\w.-]+\/)?[\w.-]+/.exec(spec)?.[0], shared = pkg ? apps.find(a => a.name === pkg) : undefined
    if (pkg && !shared && apps.some(a => from.startsWith(a.root) && pkg in a.needs)) return []
    const root = shared ? shared.root : appOf(from), rest = shared ? spec.slice(pkg!.length + 1) || 'index' : spec.replace(/^[@~#]?\/?/, '')
    for (const top of ['', 'src/', 'app/', 'resources/js/']) for (const ending of endings) if (text.has(root + top + rest + ending)) return [root + top + rest + ending]
    // "@parts/card" can stand for any folder: then what follows it is looked for
    for (const tail of [rest, ...(/^[@~#]\w/.test(spec) && !shared && rest.split('/').length > 2 ? [rest.replace(/^[^/]+\//, '')] : [])]) {
      const found = resolveIn('', tail, names, endings).filter(file => appOf(file) === root && endings.some(ending => ('/' + file).endsWith('/' + tail + ending)))
      if (found.length) return found.length === 1 ? found : []
    }
    return []
  }
  const parts = (list: string) => list.split(',').map(p => p.trim().replace(/^type\s+/, '').split(/\s+as\s+/)).filter(([name]) => name).map(([name, as]) => [name, as ?? name])
  const origin = (file: string, name: string, depth = 0): At | undefined => {
    const body = text.get(file) ?? ''
    if (depth > 5) return undefined
    // What an index file passes on: export { default as Card } from './Card', export * from './Card', or an import given out again
    for (const m of body.matchAll(/export\s*(?:\*|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]/g)) {
      const inner = m[1] === undefined ? name : parts(m[1]).find(([, as]) => as === name)?.[0]
      if (!inner || m[1] === undefined && name === 'default') continue
      for (const next of leadsTo(file, m[2])) { const found = origin(next, inner, depth + 1); if (found) return found }
    }
    const its = name === 'default' ? defaultOf(body, file) : parts([...body.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)].map(m => m[1]).join(',')).find(([, as]) => as === name)?.[0] ?? (given.get(file)?.includes(name) ? name : undefined)
    if (!its || its === 'default') return undefined
    for (const [spec, inner] of importsOf(body).filter(([, , as]) => as === its)) for (const next of leadsTo(file, spec)) { const found = origin(next, inner, depth + 1); if (found) return found }
    return { file, name: its }
  }
  const importsOf = (body: string) => [...body.matchAll(/import\s+(?!type\b)(\w+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*['"]([^'"]+)['"]/g)].flatMap(m => [...(m[1] ? [[m[3], 'default', m[1]]] : []), ...parts(m[2] ?? '').map(([name, as]) => [m[3], name, as])])
  const out = new Map<string, Map<string, Set<string>>>()
  for (const f of code) for (const [spec, name, as] of importsOf(f.text)) {
    if (!/^[A-Z]\w*$/.test(as) || !new RegExp('<' + as + '[\\s/>]').test(f.text)) continue
    const at = leadsTo(f.path, spec).map(next => origin(next, name)).find(Boolean)
    if (!at || at.file === f.path || !/\.[jt]sx?$/.test(at.file)) continue
    const own = out.get(at.file) ?? new Map<string, Set<string>>()
    out.set(at.file, own.set(at.name, (own.get(at.name) ?? new Set<string>()).add(f.path)))
  }
  return out
}

/** Where the app keeps its components (D118's order): the folder components.json names; else its folders named ui, one component
 *  per file; else the ones its code reuses, each drawn in 3 files or more (D124's count for what is a pattern and not a one-off) */
const reused = 3
type Listed = { file: string; name: string; inFiles?: number }
/** Every component found the ways above, as before, and beside them any other of the app's own that 3 files or more use (24 Dec).
 *  What that many files draw is no page; icons stay out */
function placesOfComponents(repo: Repo, files: { path: string; text: string }[]): Listed[] {
  const used = usedIn(repo, files)
  // The same list, with the uses that lead to each one: several apps in one repo each have a Button of their own
  const kept = keptPlaces(repo, files).map(c => c.inFiles === undefined ? c : { ...c, inFiles: used.get(c.file)?.get(c.name)?.size ?? 0 }), have = new Set(kept.map(c => c.file)), folder = uiFolderOf(repo)
  const more = [...used].filter(([file]) => !have.has(file) && !(folder && file.startsWith(folder + '/')) && !/(^|\/)icons(\/|\.[jt]sx?$)/.test(file))
    .flatMap(([file, names]) => wholes([...names].filter(([, at]) => at.size >= reused).map(([name]) => name)).map(name => ({ file, name, inFiles: names.get(name)!.size })))
  return [...kept, ...more.sort((a, b) => b.inFiles - a.inFiles || a.name.localeCompare(b.name))]
}
function keptPlaces(repo: Repo, files: { path: string; text: string }[]): Listed[] {
  const named = uiFolderOf(repo)
  if (named) return readdirSync(join(repo.path, named)).filter(f => /\.[jt]sx$/.test(f)).sort().map(f => ({ file: named + '/' + f, name: pascal(f) }))
  const drawn = drawnIn(files)
  const inFiles = (file: string, name: string) => drawn.get(file)?.get(name)?.size ?? 0
  const page = /(^|\/)(pages|routes|icons)\/|(^|\/)ui\/(.*\/)?(hooks|utils|lib)\/|(^|\/)(page|layout|index|main|App)\.[jt]sx$/
  const ui = files.filter(f => /(^|\/)ui\/([\w-]+\/)*[\w.-]+\.[jt]sx$|(^|\/)ui\.[jt]sx$/.test(f.path) && !page.test(f.path) && !/\.stories\./.test(f.path) && exportsOf(f.text).length)
  if (ui.length) return ui.flatMap(f => {
    const names = wholes(exportsOf(f.text)), own = names.find(name => name === pascal(f.path.replace(/^.*\//, '')))
    return (own ? [own] : names).map(name => ({ file: f.path, name, inFiles: inFiles(f.path, name) }))
  }).sort((a, b) => a.file.localeCompare(b.file))
  const drawnAtLeast = (times: number, files = [...drawn]) => files.filter(([file]) => !page.test(file)).flatMap(([file, names]) => wholes([...names].filter(([, at]) => at.size >= times).map(([name]) => name)).map(name => ({ file, name, inFiles: names.get(name)!.size })))
  let found = drawnAtLeast(reused)
  // Decided overnight (24 Dec): none drawn that often, but the app keeps a components folder. What it draws from
  // there is listed, in place of "No components yet" beside 12 of them. A provider shows nothing of its own
  if (!found.length) found = drawnAtLeast(1, [...drawnIn(files, text => [...exportsOf(text), ...[...text.matchAll(/export\s+default\s+([A-Z]\w*)/g)].map(m => m[1])])].filter(([file]) => /(^|\/)components\//.test(file))).filter(c => !/Provider$/.test(c.name))
  return found.sort((a, b) => b.inFiles - a.inFiles || a.name.localeCompare(b.name))
}

/** The app's components: each with its file, exported parts, cva variants and sizes, and how many files import it */
export function componentsOf(repo: Repo, files: { path: string; text: string }[]): FoundComponent[] {
  const folder = uiFolderOf(repo), seen = new Set<string>()
  const out: FoundComponent[] = []
  for (const { file, name, inFiles } of placesOfComponents(repo, files)) {
    // One entry per name: the first is the one more of the app draws
    if (seen.has(name)) continue
    seen.add(name)
    const text = readFileSync(join(repo.path, file), 'utf8')
    const exported = inFiles === undefined ? exportsOf(text) : exportsOf(text).filter(other => other.startsWith(name))
    const looks = choicesOf(text, name), keysOf = (group: string) => looks.find(c => c.prop === group)?.words.length ?? 0
    const variants = keysOf('variant'), sizes = keysOf('size')
    // A file name is the repo's text, not a pattern: escaped before it joins one
    const base = file.replace(/^.*\//, '').replace(/\.[jt]sx$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const importedIn = inFiles ?? files.filter(f => f.path !== file && new RegExp(`from\\s+["'][^"']*(?:ui|components)/${base}["']`).test(f.text)).length
    out.push({ name, file, parts: Math.max(1, exported.length), ...(variants ? { variants } : {}), ...(sizes ? { sizes } : {}), importedIn,
      ...detailOf(text, name, files.filter(f => (folder ? !f.path.startsWith(folder + '/') : f.path !== file) && /\.[jt]sx$/.test(f.path))) })
  }
  return out
}

/** A cva group's keys with their classes: variant: { default: "bg-primary ...", ... } */
function groupOf(text: string, group: string) {
  const m = new RegExp(group + ':\\s*\\{([\\s\\S]*?)\\n\\s{6}\\}').exec(text)
  return m ? [...m[1].matchAll(/^\s{8}["']?([\w-]+)["']?\s*:\s*(?:\n\s*)?["'`]([^"'`]*)["'`]/gm)].map(k => ({ key: k[1], classes: k[2] })) : []
}
/** sc-std-component: how the app uses a component (its tags outside the ui folder), its variants' and sizes' places */
function detailOf(text: string, name: string, files: { path: string; text: string }[]) {
  // Only a JSX identifier can be a tag; a file named otherwise has no tags to count (and never becomes a pattern)
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return {}
  const tags: { attrs: string; file: string }[] = []
  const tag = new RegExp('<' + name + '\\b((?:[^>"{]|"[^"]*"|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*)>', 'g')
  for (const f of files) for (const m of f.text.matchAll(tag)) tags.push({ attrs: m[1], file: f.path })
  if (!tags.length) return {}
  const defaults = /defaultVariants:\s*\{([^}]*)\}/.exec(text)?.[1] ?? ''
  const fallback = (group: string) => new RegExp(group + ':\\s*["\']([\\w-]+)["\']').exec(defaults)?.[1]
  const looks = choicesOf(text, name)
  const pick = (group: string) => {
    // Of a file with several parts, only the looks this one reads
    const own = looks.find(c => c.prop === group)?.words, keys = own ? groupOf(text, group).filter(k => own.includes(k.key)) : []
    if (!keys.length) return undefined
    const literal = new Map<string, number>(), cond = new Map<string, number>()
    let unset = 0
    for (const t of tags) {
      // variant="ghost", variant='ghost' and variant={'ghost'} are the same choice
      const m = new RegExp('(?:^|\\s)' + group + '=(?:"([^"]*)"|\'([^\']*)\'|\\{\\s*(["\'`])([\\w-]*)\\3\\s*\\}|\\{([^}]*)\\})').exec(t.attrs)
      const a = m && [m[0], m[1] ?? m[2] ?? m[4], m[5]]
      if (!a) { unset++; continue }
      if (a[1] !== undefined) literal.set(a[1], (literal.get(a[1]) ?? 0) + 1)
      else for (const k of keys) if (new RegExp('["\']' + k.key + '["\']').test(a[2])) cond.set(k.key, (cond.get(k.key) ?? 0) + 1)
    }
    const fb = fallback(group)
    return keys.map(k => ({ key: k.key, classes: k.classes, places: (literal.get(k.key) ?? 0) + (cond.get(k.key) ?? 0) + (k.key === fb ? unset : 0), byCondition: !literal.get(k.key) && !!cond.get(k.key) && k.key !== fb, isDefault: k.key === fb }))
  }
  const variants = pick('variant'), sizes = pick('size')
  return { uses: tags.length, usedIn: new Set(tags.map(t => t.file)).size,
    ...(variants ? { variantList: variants.map(v => ({ name: v.key, places: v.places, ...(v.byCondition ? { byCondition: true } : {}), ...(v.isDefault ? { isDefault: true } : {}) })) } : {}),
    ...(sizes ? { sizeList: sizes.map(v => ({ name: v.key, cls: v.classes.split(/\s+/).find(c => /^(h|size)-/.test(c)) ?? v.classes.split(/\s+/)[0], places: v.places, ...(v.isDefault ? { isDefault: true } : {}) })) } : {}) }
}

/** The tokens a component's classes read (a class naming a variable the app's @theme declares) and the values they write
 *  that no token holds (a class the standard reads as code only), in the order its file writes them */
function tokensOf(text: string, declared: Set<string>, codeOnly: Set<string>) {
  const tokens: string[] = [], loose: string[] = []
  const color = /^(bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|divide|placeholder|decoration|accent|caret)-(.+)$/
  for (const word of text.split(/[\s"'`{}$(),;=<>]+/)) {
    const cls = word.split(/:(?![^[]*\])/).pop()!.replace(/^!/, '').replace(/\/[\d.]+$/, '')
    const c = color.exec(cls)
    const token = c && declared.has('--color-' + c[2]) ? c[2] : /^rounded-/.test(cls) && declared.has('--radius-' + cls.slice(8)) ? 'radius-' + cls.slice(8)
      : /^shadow-/.test(cls) && declared.has('--shadow-' + cls.slice(7)) ? cls : undefined
    if (token) { if (!tokens.includes(token)) tokens.push(token); continue }
    const value = c ? c[2] : cls
    if (codeOnly.has(cls) || (c && codeOnly.has(value))) { const key = codeOnly.has(cls) ? cls : value; if (!loose.includes(key)) loose.push(key) }
  }
  return { tokens, codeOnly: loose }
}

/** Astro, Vue and Svelte components: counted, so an app full of them isn't said to have none. Pages and layouts are screens */
export function unreadOf(files: { path: string }[]): Pick<StandardRead, 'unread'> {
  const kinds = { astro: 'Astro', vue: 'Vue', svelte: 'Svelte' } as Record<string, string>
  const other = files.filter(f => /\.(astro|vue|svelte)$/.test(f.path) && !/(^|\/)(pages|routes|layouts?|views)\//.test(f.path) && !/(^|\/)(App|app|error)\.vue$/.test(f.path))
  if (!other.length) return {}
  const react = files.filter(f => /(^|\/)components\/.*\.[jt]sx$/.test(f.path) && !/\.stories\./.test(f.path))
  return { unread: { files: other.length, kinds: [...new Set(other.map(f => kinds[f.path.split('.').pop()!]))], all: other.length + react.length } }
}

export function standardOf(repo: Repo): StandardRead {
  const files = sources(repo)
  const css = files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n')
  const folder = uiFolderOf(repo)
  const read = readStandard(files, themeCssOf(repo), css, fontsOf(files))
  const declared = declaredOf(css)
  const loose = new Set(read.parts.flatMap(p => p.groups.flatMap(g => g.values.map(v => v.key))))
  const components = componentsOf(repo, files).map(c => ({ ...c, ...tokensOf(readFileSync(join(repo.path, c.file), 'utf8'), declared, loose) }))
  return { ...read, components, ...unreadOf(files), ...(folder ? { componentsFrom: folder } : {}) }
}

/** How the classes read that each color could be named in */
function classReads(files: { path: string; text: string }[], values: string[]) {
  const reads = new Map<string, Read>(), swap = classSwapper(files), names = new Map(values.map(value => [value, value]))
  if (names.size) for (const file of files) for (const [value, n] of swap(file, names).swapped) {
    const was = reads.get(value) ?? { classes: 0, kinds: {} }
    for (const [kind, k] of Object.entries(n.kinds)) was.kinds[kind] = (was.kinds[kind] ?? 0) + k
    reads.set(value, { classes: was.classes + n.classes, kinds: was.kinds, light: (was.light ?? 0) + (n.light ?? 0), dark: (was.dark ?? 0) + (n.dark ?? 0) })
  }
  return reads
}
const tagAt = (text: string, at: number) => [...text.slice(Math.max(0, at - 900), at).matchAll(/(?<!\w)<([A-Za-z][\w.]*)(?=[\s>])/g)].at(-1)?.[1]
const buttonFile = /(?:^|\/)button\.\w+$/i
const clicked = (tag = '') => /(^|\.)(button|a)$|(Button|Link)$/.test(tag)
const removes = /delete|remove|danger|destructive|discard|log ?out|sign ?out|reject|error|trash/i
/** Names that say a quiet surface or a status, never an app's main color */
const quiet = /^(?:white|black|transparent|current|inherit|opacity-.*|gradient-.*|(?:slate|gray|zinc|neutral|stone)-\d+|(?:background|foreground|card|popover|secondary|muted|accent|border|input|ring|destructive|danger|error|success|warning|info|sidebar|surface)(?:-.*)?)$/
/** The app's main color: the one of Tailwind's own that its buttons and links are filled with (23 Dec: it gets one name, for
 *  buttons, links and borders, while charts and status colors stay separate). One per app, or none when it isn't clear, because a
 *  wrong one is worse than none: 3 filled buttons or more, and twice as many as any other color, the app's own primary included.
 *  A gradient counts by the color it starts from. A hover's fill is another color, a button that deletes doesn't count, and a tint is never it. What a Button component is filled
 *  with counts once for each place that uses the component */
export function mainColor(files: { path: string; text: string }[], colors: CodeValue[]): string | undefined {
  const pages = files.filter(f => /\.(tsx|jsx|vue|svelte|astro|html)$/.test(f.path)), fills = new Map<string, number>()
  const add = (name: string, n: number) => fills.set(name, (fills.get(name) ?? 0) + n)
  const buttons = pages.reduce((n, f) => n + [...f.text.matchAll(/<Button(?=[\s>])(?:(?!variant=|>)[\s\S]){0,300}/g)].filter(m => f.text[m.index + m[0].length] === '>').length, 0)
  for (const { path, text } of pages) for (const m of text.matchAll(/(?<![\w:/.-])(?:bg|from)-([a-z][\w-]*|\[#[\da-fA-F]{3,8}\])(?![\w/-])/g)) {
    if (quiet.test(m[1]) || notColor(m[1])) continue
    const before = text.slice(Math.max(0, m.index - 300), m.index)
    if (buttonFile.test(path) && /\b(?:primary|default)['"]?\s*:\s*[^,:]{0,120}$/i.test(before)) add(m[1], buttons)
    else if (clicked(tagAt(text, m.index)) && !removes.test(text.slice(Math.max(0, m.index - 120), m.index + 320))) add(m[1], 1)
  }
  const [[key, n] = ['', 0], [, next] = ['', 0]] = [...fills].sort((a, b) => b[1] - a[1])
  return n >= 3 && n >= 2 * next && /-(?:[4-9]00|950)$/.test(key) && colors.some(c => c.key === key && c.uses >= 3) ? key : undefined
}
/** Where the main color sits on something that isn't clicked: the agent looks at these for a chart, a status or a drawing. Only
 *  these can keep their color: a button or a link in the main color always gets its name */
function elsewhere(files: { path: string; text: string }[], key: string) {
  const buttons = new Set<string>()
  const all = files.flatMap(({ path, text }) => [...text.matchAll(new RegExp('[^\\s"\'`]*-' + key + '(?![\\w-])', 'g'))].flatMap(m => {
    const tag = tagAt(text, m.index)
    if (!/\.(tsx?|jsx?|vue|svelte|astro|html)$/.test(path)) return []
    const place = path + ':' + text.slice(0, m.index).split('\n').length
    if (clicked(tag) || buttonFile.test(path)) { buttons.add(place); return [] }
    if (/focus/.test(m[0])) return []
    const line = text.slice(text.lastIndexOf('\n', m.index) + 1).split('\n')[0].trim()
    return [place + ' ' + (tag ? '<' + tag + '> ' : '') + line.slice(0, 140)]
  }))
  // What is inside a button on its own line goes with the button
  return [...new Set(all)].filter(place => !buttons.has(place.split(' ')[0]))
}
/** What the agent needs beside each of Tailwind's own colors used 3 times or more: why a cleanup leaves it, when it does, and where
 *  it sits (Validate, 23 Dec: two of three runs named nothing, one for a reason that wasn't true) */
export function colorFacts(repo: Repo, colors: CodeValue[]) {
  const files = sources(repo), often = colors.filter(c => c.uses >= 3), reads = classReads(files, often.map(c => c.key)), main = mainColor(files, colors)
  return new Map(often.map(c => {
    const read = reads.get(c.key) ?? { classes: 0, kinds: {} }
    const left = manyJobs(c) && c.key !== main ? 'It does different jobs: Declar leaves it and counts it.' : leftWhy(c.key, c.uses, read)
    const cls = new RegExp('-' + c.key + '(?![\\w-])'), seen = new Map<string, string>()
    for (const f of files.filter(f => c.files.includes(f.path))) {
      const at = cls.exec(f.text)
      if (!at) continue
      const tag = tagAt(f.text, at.index)
      const line = f.text.slice(f.text.lastIndexOf('\n', at.index) + 1).split('\n')[0].trim(), from = Math.max(0, line.search(cls) - 90)
      if (!seen.has(tag ?? '')) seen.set(tag ?? '', f.path + ':' + f.text.slice(0, at.index).split('\n').length + (tag ? ' <' + tag + '>' : '') + ' ' + line.slice(from, from + 160))
      if (seen.size === 3) break
    }
    return [c.key, { ...(left ? { left } : {}), ...(c.key === main && !left ? { main: true as const, ...(places => ({ elsewhere: places.slice(0, 60), ...(places.length > 60 ? { elsewhereMore: places.length - 60 } : {}) }))(elsewhere(files, c.key)) } : {}), examples: [...seen.values()] }] as const
  }))
}
/** D124 (sc-clean-report): the colors the app types out, for the person's agent to sort: which literal is content is the agent's
 *  call (D119). `classes` is how many are color classes in a page file, the only ones a cleanup can name. Places are capped per row. */
export function handWrittenOf(repo: Repo) {
  const files = sources(repo), sheet = stylesheetOf(repo, files)
  const literals = new Map<string, Place[]>()
  for (const l of typedColors(files, path => path === sheet?.path)) { const key = l.value.toLowerCase(); literals.set(key, [...(literals.get(key) ?? []), l]) }
  const classes = classReads(files, [...literals.keys()].filter(value => value[0] === '#').map(value => '[' + value + ']'))
  const shadows = shadowsOf(repo, files)
  return {
    ...(shadows.length ? { shadows } : {}),
    literals: [...literals].sort((a, b) => b[1].length - a[1].length).map(([value, places]) => ({ value, uses: places.length, classes: classes.get('[' + value + ']')?.classes ?? 0, files: new Set(places.map(p => p.file)).size, places: places.slice(0, 20).map(p => p.file + ':' + p.line) }))
  }
}

/** Shadows typed in classes in 3 places or more, for the agent to name by what they are for */
function shadowsOf(repo: Repo, files: { path: string; text: string }[]) {
  if (namesBlocked(repo) || !valuesSheet(repo, files)) return []
  const app = appOf(files), out = new Map<string, Set<string>>()
  for (const file of files) if (file.text.includes(shadowReader.quick)) for (const group of groupsOf(file, app)) for (const span of group.spans) for (const m of file.text.slice(span.start, span.end).matchAll(/\S+/g)) {
    const value = shadowReader.read(m[0], new Set())?.value
    if (value) (out.get(value) ?? out.set(value, new Set()).get(value)!).add(file.path + ':' + file.text.slice(0, span.start + m.index).split('\n').length + ':' + (span.start + m.index))
  }
  return [...out].filter(([, at]) => at.size >= 3).sort((a, b) => b[1].size - a[1].size).slice(0, 20).map(([value, at]) => ({ value: shadowText(value), classes: at.size, places: [...at].slice(0, 20).map(place => place.replace(/:\d+$/, '')) }))
}

/** D124: worth a cleanup when a color is typed out in classes 3 times or more (one used once or twice stays as written), or when one
 *  of Tailwind's own is used 10 times or more (23 Dec) and a name could be given to it. Never where the new names couldn't be
 *  read (namesBlocked) */
export function writesByHand(repo: Repo) {
  if (namesBlocked(repo)) return false
  if (handWrittenOf(repo).literals.some(l => l.classes >= 3)) return true
  // White and black do many jobs in any app, so they never start it
  const colors = paletteOf(repo), main = mainColor(sources(repo), colors)
  const often = colors.filter(color => color.uses >= 10 && (color.key === main || !manyJobs(color)) && !/^(white|black)$/.test(color.key)), reads = classReads(sources(repo), often.map(color => color.key))
  return often.some(({ key, uses }) => { const read = reads.get(key); return !!read && read.classes >= 3 && !leftWhy(key, uses, read) })
}
/** What an import from code says when there is nothing to clean up: true only when nothing repeats. A color that repeats and can't be
 *  named, white and black included, isn't nothing, so then this says nothing at all */
export function nothingRepeats(repo: Repo) {
  // Colors it can't read, or couldn't name, might repeat too
  if (namesBlocked(repo) || (!tailwind3(repo, styles(repo)) && !themeCssOf(repo))) return ''
  const names = ownNames(repo).names.length
  if (!names || handWrittenOf(repo).literals.some(l => l.uses >= 3) || paletteOf(repo).some(c => c.uses >= 10)) return ''
  return 'Read ' + repo.name + '. It has names for ' + names.toLocaleString('en-US') + (names === 1 ? ' color' : ' colors') + ', and nothing else repeats often enough to need a name.'
}
/** Tailwind's own colors the classes use and the system doesn't hold, by name or by value: how many, and the most used one, which
 *  is white or black only when nothing else is left: most systems have a white of their own, for one of the modes */
export function paletteLeft(repo: Repo) {
  const { system } = readSystem(repo), own = ownNames(repo)
  const left = paletteOf(repo).filter(c => c.uses && !system.tokens[c.key] && !system.tokens['color.' + c.key] && !own.match(c.value).sameAs).sort((a, b) => b.uses - a.uses)
  return left.length ? { count: left.length, top: (left.find(c => !/^(white|black)$/.test(c.key)) ?? left[0]).key } : undefined
}
/** Tailwind's own colors in the app's classes, on either version */
export const paletteOf = (repo: Repo) => tailwind3(repo, styles(repo)) ? tailwindColors(repo) : standardOf(repo).parts.find(p => p.part === 'Color')?.groups.flatMap(g => g.values) ?? []

/** The stylesheet a new token's lines go in: components.json's tailwind.css, or the one with @theme inline, or the one with :root */
export function stylesheetOf(repo: Repo, files: { path: string; text: string }[]) {
  let named: string | undefined
  try { named = (JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { tailwind?: { css?: string } }).tailwind?.css } catch { /* no components.json */ }
  // Only one the app loads: a line written to an unused stylesheet reaches no page
  const loaded = new Set(styles(repo))
  const css = files.filter(f => f.path.endsWith('.css') && (f.path === named || loaded.has(f.path)))
  return css.find(f => f.path === named) ?? css.find(f => /@theme\s+inline/.test(f.text)) ?? css.find(f => /:root\s*\{/.test(f.text))
}

/** The stylesheet the other kinds of values get their names in: the one above, or the one Tailwind starts in where nothing has a
 *  :root yet (most Bolt apps). None where two start it: a page that loads the other one wouldn't have the names */
export function valuesSheet(repo: Repo, files: { path: string; text: string }[]) {
  const loaded = new Set(styles(repo)), starts = files.filter(f => loaded.has(f.path) && startsTailwind(f))
  return starts.length > 1 ? undefined : stylesheetOf(repo, files) ?? starts[0]
}
const startsTailwind = (f: { path: string; text: string }) => /\.css$/.test(f.path) && /@import\s+(?:url\()?["']tailwindcss(?:\/utilities(?:\.css)?)?["']|@tailwind\s+utilities/.test(f.text.replace(/\/\*[\s\S]*?\*\//g, ''))
export const noStart = 'No stylesheet here starts Tailwind 4, so its classes couldn’t read the new names. Nothing was changed.'
export const twoStarts = 'This app starts Tailwind in more than one stylesheet, and a page that loads another one couldn’t read the new names. Nothing was changed.'
/** Why a class in this app couldn't read a name Declar adds, or undefined. A class can only read a name Tailwind knows: Tailwind 4
 *  reads them in the stylesheet, and Tailwind 3 in its config, never in @theme (22 Dec, built with 3.4.19: ten classes, no rule for
 *  any of them). With two stylesheets that start Tailwind 4, a page may load the one without the names */
export function namesBlocked(repo: Repo) { return namesStuck(repo)?.why }
/** The same, with the request the person's own agent can take to fix it (sc-clean-fix), where there is one */
export function namesStuck(repo: Repo): { why: string; request?: string; three?: true } | undefined {
  const three = tailwind3(repo, styles(repo))
  // Only stylesheets the app loads: a template kept in the repo starts nothing
  const loaded = new Set(styles(repo)), starts = sources(repo).filter(f => loaded.has(f.path) && startsTailwind(f)).length
  if (three) { const stuck = starts ? configBlocked(tailwindConfigs(repo)) : undefined; return stuck ? { ...stuck, three: true } : starts ? undefined : { why: noStart.replace('Tailwind 4', 'Tailwind 3') } }
  return starts > 1 ? { why: twoStarts } : starts ? undefined : { why: noStart }
}
/** Tailwind 3's own colors in the app's classes (blue-600, white), with their uses. An import brings each in as a token under that same
 *  name (server/tailwind-colors.ts), which says nothing about its role, so a cleanup can still name it */
export function tailwindColors(repo: Repo): CodeValue[] {
  const configs = tailwindConfigs(repo), files = sources(repo)
  if (configs.length !== 1 || !tailwind3(repo, styles(repo))) return []
  return readStandard(files, configTheme(configColors(configs[0].text, files).filter(color => !color.at)), '').parts.find(p => p.part === 'Color')?.groups.flatMap(g => g.values) ?? []
}
/** Tailwind's own color leaves the system once its last class reads the new name; otherwise the system would hold one color twice */
function unusedAfter(repo: Repo, tokens: Record<string, Token>, draft: Draft, origin: ColorRoles, files: { path: string; text: string }[]): Change[] {
  const edits = new Map(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))
  const used = usedNames(files.map(f => { const lines = f.text.split(/\r?\n/); for (const e of edits.get(f.path) ?? []) lines[e.line - 1] = e.after; return { path: f.path, text: lines.join('\n') } }))
  const config = tailwindConfigs(repo)[0].text
  return origin.roles.flatMap((role): Change[] => {
    const id = 'color.' + role.value, group = role.value.split('-')[0]
    if (role.typed || !tokens[id] || used.has(role.value) || new RegExp('\\b' + group + '\\b').test(config)) return []
    if (Object.entries(tokens).some(([other, token]) => other !== id && JSON.stringify(token).includes('{' + id + '}'))) return []
    return [{ kind: 'token', id, value: null }]
  })
}
/** "Make tokens from them" (sc-std-change): the agent's role names as one change, or that change revised (same id) */
/** The app's own color names, and which of them already hold a color its classes write: `sameAs` exactly, `looksLike` closer than a
 *  person can tell apart (nearColors), in every mode. Without it an agent made ink-muted beside a muted-foreground (Validate, 23 Dec) */
export function ownNames(repo: Repo) {
  const { system } = readSystem(repo), modes = [undefined, ...(system.modes ?? []).slice(1)]
  const names = Object.keys(system.tokens).filter(name => system.tokens[name].type === 'color' && !tailwindShade.test(name))
  const at = (name: string, mode?: string) => { try { return resolveToken(system.tokens, name, mode).value as DtcgColor } catch { return undefined } }
  const near = (css: string, limit: number) => {
    const read = readValue(css), value = read && !('issue' in read) && read.type === 'color' ? read.value as DtcgColor : undefined, rgb = value && toRgb(value)
    // A color past sRGB is cut to fit it here, so only the same numbers count as the same
    const cut = !!value && value.colorSpace === 'oklch' && !!rgb && Math.abs(toOklch(rgb).c - Number(value.components[1])) > 0.004
    const far = (name: string) => Math.max(...modes.map(mode => {
      const own = at(name, mode), other = own && toRgb(own)
      if (!own || !other || !rgb) return 1
      if (isDeepStrictEqual([own.colorSpace, own.components.map(Number), own.alpha ?? 1], [value.colorSpace, value.components.map(Number), value.alpha ?? 1])) return 0
      return hexOf(rgb) === hexOf(other) && rgb.a === other.a && !cut ? 0 : Math.max(distance(rgb, other), 1e-6)
    }))
    return names.map(name => ({ name, d: far(name) })).filter(({ d }) => d <= limit).sort((a, b) => a.d - b.d)
  }
  // As a class writes it: muted.foreground is text-muted-foreground
  const word = (name: string) => cssName(name.replace(/^color\./, '')).slice(2)
  return { names: names.map(word), holds: (name: string, css: string) => near(css, 0).some(n => n.name === name),
    /** The token a name stands for, when it holds this color */ idOf: (name: string, css: string) => near(css, 0).find(n => n.name === name || word(n.name) === name)?.name ?? name,
    match: (css: string) => { const found = near(css, 0.012), same = found.filter(n => !n.d).map(n => word(n.name)); return same.length ? { sameAs: same.slice(0, 3) } : found.length ? { looksLike: found.slice(0, 3).map(n => word(n.name)) } : {} } }
}
const hexIn = (css: string) => { const read = readValue(css), rgb = read && !('issue' in read) && read.type === 'color' ? toRgb(read.value as DtcgColor) : undefined; return rgb && hexOf(rgb) + '/' + rgb.a }
const tailwindShade = /^(?:color[.-])?(?:[a-z]+-(?:50|[1-9]00|950)|white|black)$/
const nearName = (own: ReturnType<typeof ownNames>, color: string, kinds?: Record<string, number>) => own.match(color).looksLike?.find(name => { const job = jobOf(name); return !job || !kinds || Object.keys(kinds).some(kind => kind.endsWith(job)) })
/** The colors a cleanup leaves, counted by reason, as the code stands now: also when nothing could be drafted. named: the ones that
 *  got a name. risky: the ones a name could make look different. A color typed as hex counts by the rules a cleanup names it by: 3
 *  classes or more, and never for its jobs, because a brand color is a fill and text and still the brand */
export function leftBy(repo: Repo, named: string[] = [], risky: string[] = []): LeftBy {
  const files = sources(repo), all = paletteOf(repo), main = mainColor(files, all), colors: { key: string; value: string; uses: number; kinds?: Record<string, number>; typed?: true }[] = [...all, ...typedInClasses(repo, files)].filter(c => c.uses >= 3 && !named.includes(c.key))
  const reads = classReads(files, colors.map(c => c.key)), own = ownNames(repo), by: LeftBy = {}, modes = new Set<'Light' | 'Dark'>()
  for (const c of colors) {
    const why = leftFor(c.typed ? writtenIn(repo, files, c.value) : c.uses, reads.get(c.key) ?? { classes: 0, kinds: {} })
    const reason = !c.typed && manyJobs(c) && c.key !== main ? 'jobs' : why && why !== 'half' ? 'mode' : nearName(own, c.value, c.kinds) ? 'same' : why ? 'half' : risky.includes(c.key) || lookedFor(files, c.key) ? 'risky' : 'unnamed'
    if (reason === 'mode') modes.add(why as 'Light' | 'Dark')
    by[reason] = (by[reason] ?? 0) + 1
  }
  return { ...by, ...(modes.size === 1 ? { all: [...modes][0] } : {}) }
}
/** The reply when Declar's agent tried a cleanup since then and no color could get a name (sc-clean-colors-nothing) */
export function nothingNamed(repo: Repo, since: number, /** What the person wrote: a kind they asked for is what the reply is about */ asked = ''): { text: string; next?: { icon: string; label: string; action: string }[] } | undefined {
  const { at, risky, held } = readData<{ at: number; risky?: string[]; held?: HeldValues }>(repo, 'cleanup-none.json', { at: 0 })
  if (at < since) return undefined
  const said = nothingSaid(repo, asked, held), found = 'I looked for colors in your code that need a name, but none can get a clear one.', colors = [found + ' Nothing was changed.', leftLine(leftBy(repo, [], risky))]
  if (said) return /\bcolou?rs?\b/i.test(asked) ? { ...said, text: [found, colors[1], said.text].filter(Boolean).join('\n\n') } : said
  return { text: [...colors, 'There’s nothing you need to do.'].filter(Boolean).join('\n\n'), next: [{ icon: 'palette', label: 'Open Color', action: 'open:color' }] }
}
/** The colors typed as hex in the classes of a page file, as a class writes them: [#9bdf26] */
function typedInClasses(repo: Repo, files: { path: string; text: string }[]) {
  const uses = new Map<string, number>()
  for (const f of files) if (markup.test(f.path)) for (const m of f.text.matchAll(new RegExp('(?<![\\w-])' + utility + '-\\[(#(?:[\\da-f]{8}|[\\da-f]{6}|[\\da-f]{3,4}))\\]', 'gi'))) uses.set(m[1].toLowerCase(), (uses.get(m[1].toLowerCase()) ?? 0) + 1)
  return [...uses].map(([value, n]) => ({ key: '[' + value + ']', value, uses: n, typed: true as const }))
}
/** The colors typed in classes 3 times or more that no token holds, the most typed first: the ones a cleanup looks at */
export function colorsUnnamed(repo: Repo): TypedColor[] {
  const files = sources(repo), often = typedInClasses(repo, files).filter(c => c.uses >= 3)
  if (!often.length) return []
  const own = ownNames(repo), places = placesTyped(files)
  return often.filter(c => !own.match(c.value).sameAs).map(c => ({ value: c.value, places: places.get(c.value) ?? c.uses })).sort((a, b) => b.places - a.places)
}
const leftFile = 'cleanup-left.json'
/** A cleanup that could name nothing has no change to keep its list of colors, so the list is kept with its reply */
export const keepLeftColors = (repo: Repo) => writeData(repo, leftFile, colorsUnnamed(repo))
/** What Check says about them: how many, and the most typed one. One a cleanup left doesn't count while that cleanup is applied, until
 *  it is typed in more places than it was then */
export function colorsNoName(repo: Repo) {
  const proposals = proposalsOf(repo), left = new Map<string, number>()
  const lists = [readData<TypedColor[]>(repo, leftFile, []), ...proposals.map(p => p.origin?.kind === 'color-roles' && p.status === 'applied' && !revertedBy(proposals, p) ? p.origin.leftColors ?? [] : [])]
  for (const c of lists.flat()) left.set(c.value, Math.max(c.places, left.get(c.value) ?? 0))
  const colors = colorsUnnamed(repo).filter(c => c.places > (left.get(c.value) ?? 0))
  return colors.length ? { count: colors.length, top: colors[0].value, places: colors[0].places } : undefined
}
/** Every place that writes a hex, outside the stylesheet: what a cleanup measures its reach against (leftWhy) */
function writtenIn(repo: Repo, files: { path: string; text: string }[], hex: string) {
  const sheet = (stylesheetOf(repo, files) ?? valuesSheet(repo, files))?.path
  return files.reduce((n, f) => n + (f.path === sheet ? 0 : f.text.match(new RegExp(hex + '(?![\\w-])', 'gi'))?.length ?? 0), 0)
}
/** The code finds one of the color's classes by its name, so a new name would break it */
const lookedFor = (files: { path: string; text: string }[], key: string) => [...new Set(files.flatMap(f => f.text.match(new RegExp(utility + '-' + key.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'gi')) ?? []))].some(cls => files.some(f => looksFor(f.text, cls)))
/** Where the code still types a color this change names or merges: a drawing, a value in code, a hover that would stop showing */
export function stillInCode(repo: Repo, changes: Change[], values: string[]) {
  const edits = new Map(changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : [])), home = new Set(tailwindConfigs(repo).map(c => c.path))
  const now = sources(repo).filter(f => !home.has(f.path)).map(f => ({ path: f.path, lines: (withEdits(f.text, edits.get(f.path) ?? []) ?? f.text).split(/\r?\n/) }))
  return [...new Set(values.filter(v => /^#/.test(v)).map(v => v.toUpperCase()))].flatMap(value => {
    // The line that gives the name its value is where the color belongs
    const is = new RegExp(value + '(?![0-9a-f])', 'gi'), at = now.flatMap(f => f.lines.flatMap((line, i) => /^\s*--[\w-]+\s*:/.test(line) && /\.(css|scss|pcss)$/.test(f.path) ? [] : Array(line.match(is)?.length ?? 0).fill(f.path + ':' + (i + 1)) as string[]))
    return at.length ? [{ value, places: at.length, first: [...new Set(at)].slice(0, 3) }] : []
  })
}
export const makeColorTokens = (...args: Parameters<typeof draftColorTokens>) => readOnce(() => draftColorTokens(...args))
function draftColorTokens(repo: Repo, input: { names: { value: string; name: string; keep?: string[] }[]; merge?: { value: string; into: string }[]; questions: ColorQuestion[]; id?: string; keep?: string[]; title?: string; why?: string } & CleanupInput, author: string, calls?: string[]) {
  const blocked = namesBlocked(repo)
  if (blocked) throw new Error(blocked)
  const files = sources(repo)
  const three = tailwind3(repo, styles(repo))
  const colors = paletteOf(repo)
  // Tailwind 4's own way: the names stand in a plain @theme, with no :root. A class can point at one of them there
  const stylesheet = stylesheetOf(repo, files) ?? (three ? undefined : valuesSheet(repo, files))
  if (!stylesheet && !three) throw new Error('The app loads no stylesheet with :root to add tokens to.')
  const { system, revision } = readSystem(repo)
  const tokenAt = (name: string, mode?: string) => { try { const token = resolveToken(system.tokens, name, mode); return token.type === 'color' ? token : undefined } catch { return undefined } }
  // A page that loads another stylesheet wouldn't have the variable: with two, the color itself goes in the config
  const home = three ? configHome(tailwindConfigs(repo)[0], files.filter(f => styles(repo).includes(f.path) && startsTailwind(f)).length > 1 ? undefined : stylesheet?.text, files, id => { const token = tokenAt(id); return token && { token: system.tokens[id], value: token.value } }) : undefined
  const names = ownNames(repo), css = new Map(colors.map(c => [c.key, c.value]))
  // An agent sends the hex it read beside the name (Validate, 23 Dec): the same color, so the same request
  const known = (value: string) => {
    if (css.has(value)) return { key: value }
    const hex = hexIn(value), same = hex ? colors.filter(c => hexIn(c.value) === hex).map(c => c.key) : []
    if (same.length === 1) return { key: same[0] }
    const list = same.length ? same : colors.filter(c => c.uses >= 3).map(c => c.key).slice(0, 40)
    return { why: value + (same.length ? ' is more than one of Tailwind’s own colors here. Say which: ' : ' isn’t one of Tailwind’s own colors in this app’s classes. ' + (list.length ? 'The ones that can get a name: ' : 'None there can get a name.')) + (list.length ? list.join(', ') + '.' : '') }
  }
  // Two names for one color to the eye, for the same job, is the mess a cleanup is for: the color stays a class, and the reply says so
  const double = (value: string, color: string, kinds?: Record<string, number>) => {
    const near = nearName(names, color, kinds)
    return near && value + ' looks the same as ' + near + ', which this app already has. A second name would only add to the mess, so leave it out and say so.'
  }
  // A hex to merge is every class that types it, and the class of Tailwind's own color that is the same one, when the app has both
  const merge = input.merge?.flatMap(m => {
    const hex = /^#/.test(m.value) ? m.value.toLowerCase() : undefined, own = known(m.value).key, inClass = hex && files.some(f => new RegExp('-\\[' + hex + '\\]', 'i').test(f.text))
    return [...(inClass || !own ? [m] : []), ...(own ? [{ ...m, value: own }] : [])]
  })
  const risky: string[] = [], out: { value: string; why: string }[] = [], ready: CleanupInput & { names: typeof input.names; typed: NonNullable<CleanupInput['typed']> } = { names: [], typed: [] }
  const typed = [...(input.typed ?? [])]
  for (const n of input.names) {
    const found = known(n.value), key = found.key, color = key && css.get(key)
    const why = !key || !color ? found.why! : double(key, color, colors.find(c => c.key === key)?.kinds)
    // A color typed out as hex can come among the names: it is named the same way. Only in Declar's own conversation, as typed ones are
    if (!key && !input.clean && !calls && /^#/.test(n.value) && files.some(f => markup.test(f.path) && f.text.toLowerCase().includes('-[' + n.value.toLowerCase() + ']'))) typed.push({ ...n, uses: '' })
    else if (why) out.push({ value: key ?? n.value, why }); else ready.names.push({ ...n, value: key!, name: names.idOf(n.name, color!) })
  }
  for (const t of typed) { const why = double(t.value, t.value); if (why) out.push({ value: t.value, why }); else ready.typed.push({ ...t, name: names.idOf(t.name, t.value) }) }
  // 23 Dec: in a cleanup a color that does different jobs is left as it is and counted, never asked about. Counted from the
  // classes: the agent's own list had 6 where the code had 1, and 10 where it had 8 (Validate, 23 Dec)
  const main = input.clean ? mainColor(files, colors) : undefined
  const jobs = input.clean ? colors.filter(c => manyJobs(c) && c.key !== main).length : 0
  // Its buttons and links always get the name, whatever the agent kept (Validate, 23 Dec: two filled buttons stayed blue "for status")
  for (const n of ready.names) if (main && n.value === main && n.keep) { const places = elsewhere(files, main).map(place => place.split(' ')[0]); n.keep = places.filter(place => n.keep!.some(kept => place === kept || place.slice(0, place.lastIndexOf(':')) === kept)) }
  const reasons = () => [...new Set([...out.map(o => o.why), ...(jobs ? [jobsLine(jobs)] : [])])].join(' ')
  if (out.length && !input.clean) throw new Error(reasons())
  const draftOf = (part: Pick<typeof ready, 'names' | 'typed'>) => colorRolesDraft(classSwapper(files, three ? order3 : order), { ...input, ...(main ? { main } : {}), ...(merge ? { merge } : {}), names: part.names, ...(typed.length ? { typed: part.typed } : {}) }, colors, files, stylesheet, system.modes ?? [], name => !!system.tokens[name] || !!three && !!system.tokens['color.' + name], (name, mode) => { const token = tokenAt(name, mode); return token && colorLike('#ffffff', token.value as never) }, home, names.holds)
  // A shadow's name is read before the work, and said with the colors' names: every name to change, at once
  const shadowNames = (input.shadows ?? []).flatMap(({ name }) => {
    const wrong = shadowNameWrong(name, files, three ? tailwindConfigs(repo)[0] : undefined, word => !!system.tokens['color.' + word] || !!system.tokens[word])
    return wrong ? ['The shadow name ' + name + ' can’t be used: ' + wrong + '.'] : []
  })
  const drafted = () => {
    try { return draftOf(ready) } catch (error) {
      // One color that can't have a name never costs the others theirs. A name that doesn't fit is the agent's to change
      if (!input.clean || !ready.names.length && !ready.typed.length) throw error
      const works = (part: Pick<typeof ready, 'names' | 'typed'>, value: string) => {
        // Only what could look different is a risk. A place the agent kept is its own choice, so that is read as if it kept none
        const couldChange = () => { try { draftOf({ names: part.names.map(n => ({ ...n, keep: undefined })), typed: part.typed.map(t => ({ ...t, keep: undefined })) }) } catch (e) { return /could change what shows|looks for the class/.test((e as Error).message) } return false }
        try { draftOf(part); return true } catch (e) { const why = (e as Error).message; if (/Pick another name|a name of its own|isn’t a name a class/.test(why)) { renames.push(why); return false } if (couldChange()) risky.push(part.typed.length ? '[' + value.toLowerCase() + ']' : value); out.push({ value, why }); return false }
      }
      const renames: string[] = []
      ready.names = ready.names.filter(n => works({ names: [n], typed: [] }, n.value)); ready.typed = ready.typed.filter(t => works({ names: [], typed: [t] }, t.value))
      if (renames.length) throw new Error([...new Set([...renames, ...shadowNames])].join(' '))
      return draftOf(ready)
    }
  }
  const { draft, origin, unmerged } = drafted()
  if (out.length || unmerged.length) origin.out = [...out, ...unmerged]
  if (jobs) origin.jobs = jobs
  if (input.clean) origin.leftBy = leftBy(repo, [...ready.names.map(n => n.value), ...ready.typed.map(t => '[' + t.value.toLowerCase() + ']'), ...(input.merge ?? []).map(m => known(m.value).key ?? m.value)], risky)
  if (input.clean) { const named = new Set(ready.typed.map(t => t.value.toLowerCase())), leftColors = colorsUnnamed(repo).filter(c => !named.has(c.value)); if (leftColors.length) origin.leftColors = leftColors }
  if (input.clean) { const after = new Map(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : [])), now = files.map(f => ({ path: f.path, text: withEdits(f.text, after.get(f.path) ?? []) ?? f.text })), rest = placesLeft(now, origin.roles.map(r => r.value)); if (rest.length) origin.rest = rest; origin.roles = colorsWithStays(origin.roles, now) }
  if (three) draft.changes.push(...unusedAfter(repo, system.tokens, draft, origin, files))
  const kept = [...new Set(input.keep ?? [])]
  // Its text sizes too, listed until the app itself was checked with them. A cleanup with a merge moves colors on purpose
  // Another agent's draft has no conversation in Declar to ask in, so it names the colors alone
  const earlier = input.id ? proposalsOf(repo).find(p => p.id === input.id)?.origin : undefined
  const shadows = input.shadows ?? (earlier?.kind === 'color-roles' ? (earlier as ColorRoles).values?.shadows : undefined)
  if (shadowNames.length) throw new Error(shadowNames.join(' '))
  const values = input.clean && !calls && !origin.merged ? valuesFor(repo, draft.changes, shadows) : undefined
  const held = input.clean && !calls && !origin.merged && !values ? heldFor(repo, draft.changes, shadows) : undefined
  // With no color to name, a cleanup goes on when it has other values to name, and keeps why each color was left
  if (!values && !draft.changes.length) {
    if (input.clean && !calls) writeData(repo, 'cleanup-none.json', { at: Date.now(), risky, ...(held ? { held } : {}) })
    throw new Error(reasons() || 'Name at least one color.')
  }
  if (values) { draft.rationale = draft.rationale === colorsWhy ? valuesWhy : draft.rationale }
  // An outside agent's draft keeps the calls it made, as every agent draft does (sc-agent-draft)
  const full = { ...origin, ...(values ? { values } : {}), ...(held ? { held } : {}), ...(kept.length ? { kept } : {}), ...(calls ? { agent: author, calls } : {}) }
  if (input.id) {
    const was = proposalsOf(repo).find(p => p.id === input.id)
    if (!was || was.origin?.kind !== 'color-roles') throw new Error('That isn’t a colors change waiting for review.')
    // Only the agent that drafted it revises it, as revise_change (security review of c944c4a)
    if (was.status !== 'pending' || was.author !== author) throw new Error('Only the agent that drafted this change can revise it, while it waits for review.')
    // Test round 8 (Priya, Elif): a colors change that joined another draft (D131) keeps what that draft held when it is revised:
    // every change that isn't one of the colors change's own roles or class edits, and the draft's title
    const roles = new Set((was.origin.roles as { name: string; id?: string }[]).map(role => role.id ?? role.name))
    const fresh = new Set(draft.changes.map(change => change.kind + ':' + (change as { id?: string }).id))
    // Sizes, corners and borders it had after a check are drafted again, and wait for the next one
    const sized = new Set((was.origin.values?.names ?? []).flatMap(v => v.id ? [v.id] : []))
    const left = new Set((was.origin.roles as { value: string }[]).map(role => 'color.' + role.value))
    const held = was.changes.filter(change => change.kind !== 'code' && !(change.kind === 'token' && !change.value && left.has(change.id)) && !(change.kind === 'token' && sized.has(change.id)) && !(change.kind === 'token' && roles.has(change.id)) && !fresh.has(change.kind + ':' + (change as { id?: string }).id))
    // A role that names the same color keeps the value a follow-up gave it: answering a question put the teal back to orange (review, 22 Dec)
    const said = new Map(was.origin.roles.map(role => [role.id ?? role.name, role.value])), given = new Map<string, unknown>()
    for (const change of was.changes) if (change.kind === 'token' && change.value && said.has(change.id) && said.get(change.id) === origin.roles.find(role => (role.id ?? role.name) === change.id)?.value) given.set(change.id, change.value)
    const changes = syncAddedLines(files, draft.changes.map(change => change.kind === 'token' && given.has(change.id) ? { ...change, value: given.get(change.id) } as typeof change : change), system.modes ?? [], new Set(given.keys()), resolver(system, [...draft.changes.filter(change => !given.has(change.id)), ...was.changes.filter(change => change.kind === 'token')]))
    return reviseProposal(repo, input.id, { ...draft, ...(held.length ? { title: was.title } : {}), changes: [...changes, ...held] }, full)
  }
  return draftProposal(repo, draft, author, revision, full)
}
