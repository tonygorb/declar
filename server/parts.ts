// The component cleanup (23 Dec): parts of the app written out again and again become one component. The person's agent says what
// a part is for and which places are the same thing; Declar finds the places, writes the code, and proves it (shared/part-proof.ts,
// then the app itself in a temporary copy, server/screen-proof.ts). No code an agent wrote is ever used here.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import type { PartAsk } from '../shared/part-change.ts'
import type { Change } from '../shared/system.ts'
import { holdsMarkup, parseCode, repeatedLooks, walk, type Copy, type Look, type Node, type Source } from '../shared/parts.ts'
import { importsOf, provesSame, readPart, swapsWith, whyNot, type Around, type Part } from '../shared/part-proof.ts'
import { applySpans, lineEditsOf, relative, writePart, type PartPlan, type Written } from '../shared/part-write.ts'
import { repoFiles } from './adopt.ts'
import { resolveIn } from './loaded.ts'
import { uiFolderOf } from './standard.ts'
import { readData, writeData } from './store.ts'

const endings = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js']
/** Fewer copies than this stay as they are, as D124 counts a pattern and not a one-off */
export const enough = 3

export type Place = Copy & { n: number }
export type Group = Look & { places: Place[]; files: number }
/** One package of the repo, read: its files, and where each name comes from */
type App = { root: string; files: Source[]; text: Map<string, string>; around: Around; imports: (s: Source, ast: Node) => Map<string, string>; uses: string; /** Files no one edits by hand, or whose text the app itself shows */ foreign: Set<string>; /** JSX becomes React.createElement */ classic: boolean; /** Where Vite serves the app, when not at / */ base: string }

/** A tsconfig: JSON that may hold comments and trailing commas */
function configOf(repo: Repo, file: string): { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]>; jsx?: string; jsxImportSource?: string } } | undefined {
  try { return JSON.parse(readFileSync(join(repo.path, file), 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? '').replace(/,(\s*[}\]])/g, '$1')) } catch { return undefined }
}
const under = (root: string, path: string) => !root || path.startsWith(root + '/')
/** It draws something: HTML in a string, or a file in another dialect that can't be read, isn't markup */
const drawsIn = (s: Source) => { if (!s.path.endsWith('.js')) return /\.[jt]sx$/.test(s.path); let found = false; const ast = holdsMarkup(s) && parseCode(s.path, s.text); if (ast) walk(ast, n => { if (n.type === 'JSXElement') found = true }); return found }
function apps(repo: Repo): App[] {
  const files = repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.mjs'], 1_000_000).filter(f => !/\.(test|spec|stories|d)\.\w+$|\.config\.\w+$|(^|\/)(__tests__|__mocks__|e2e|tests?|dist|build|out|vendor)\//.test(f))
  // A monorepo's packages are read one by one: a name one app gives its Button is another's
  const roots = repoFiles(repo, ['package.json', '**/package.json']).map(f => posix.dirname(f)).map(d => d === '.' ? '' : d).sort((a, b) => b.length - a.length)
  const mine = new Map<string, string[]>()
  for (const file of files) { const root = roots.find(r => under(r, file)) ?? ''; mine.set(root, [...(mine.get(root) ?? []), file]) }
  const read = new Map<string, string>(), textOf = (path: string) => read.get(path) ?? (read.set(path, readFileSync(join(repo.path, path), 'utf8')), read.get(path)!)
  return [...mine].filter(([, list]) => list.some(f => /\.[jt]sx$/.test(f)) || list.some(f => f.endsWith('.js') && drawsIn({ path: f, text: textOf(f) }))).map(([root, list]) => {
    const pkg = (at: string) => { try { return JSON.parse(readFileSync(join(repo.path, at, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string> } } catch { return {} } }
    const own = pkg(root), top = pkg('')
    const deps = { ...top.dependencies, ...own.peerDependencies, ...own.devDependencies, ...own.dependencies }
    // The oldest version any of its ranges allows: a library that also runs on React 18 is written for 18
    const major = (name: string) => { const all = [own.peerDependencies, own.dependencies, own.devDependencies, top.dependencies].map(d => d?.[name]).filter(Boolean).map(range => { const n = [...range!.matchAll(/(?:^|[\s|^~>=<v])(\d+)/g)].map(m => Number(m[1])); return n.length ? Math.min(...n) : 0 }); return all.length ? Math.min(...all) : 0 }
    const uses = (d: Record<string, string>) => d.preact ? 'preact' : d['solid-js'] ? 'solid' : d.react ? 'react' : ''
    // Another library reads the JSX: what a tag means there is its own
    const jsx = ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json'].map(f => configOf(repo, posix.join(root, f))?.compilerOptions).find(o => o?.jsx || o?.jsxImportSource)
    const other = jsx?.jsxImportSource && jsx.jsxImportSource !== 'react'
    const sources = list.map(path => ({ path, text: textOf(path) })), text = new Map(sources.map(s => [s.path, s.text]))
    const drawn = sources.filter(s => /\.jsx?$/.test(s.path) && drawsIn(s))
    const memo = new Map<string, string>()
    const resolve = (from: string, name: string) => {
      if (!/^[.@~#/]/.test(name)) return name
      const key = (name.startsWith('.') ? posix.dirname(from) : from) + '|' + name
      if (!memo.has(key)) { const found = resolveIn(from, name, list, endings); memo.set(key, found.length === 1 ? found[0] : found.length > 1 ? name + '#' + from : name.startsWith('.') ? posix.normalize(posix.join(posix.dirname(from), name)) : name) }
      return memo.get(key)!
    }
    const seen = new Map<string, Map<string, string>>()
    const vite = ['ts', 'mts', 'js', 'mjs'].map(end => { try { return readFileSync(join(repo.path, root, 'vite.config.' + end), 'utf8') } catch { return '' } }).find(Boolean) ?? ''
    return { root, base: (/(?:^|[{,])\s*base:\s*(['"])(\/[^'"]*)\1/m.exec(vite)?.[2] ?? '').replace(/\/+$/, ''), files: sources, text, foreign: foreignIn(sources, resolve), uses: other ? '' : uses({ ...own.peerDependencies, ...own.devDependencies, ...own.dependencies }) || uses(deps),
      classic: jsx?.jsx ? jsx.jsx === 'react' : drawn.length > 0 && drawn.every(s => /import\s+(\*\s+as\s+)?React\b/.test(s.text)),
      around: { resolve, source: (path: string) => text.get(path), react: major('react') || 18, next: major('next') || undefined },
      imports: (s: Source, ast: Node) => { let own = seen.get(s.path); if (!own) seen.set(s.path, own = importsOf(ast, s.path, resolve)); return own } }
  })
}

/** Files a tool writes, and code samples: a file the app reads as text shows on the page as it is written */
function foreignIn(sources: Source[], resolve: (from: string, name: string) => string): Set<string> {
  const out = new Set<string>(), names = new Set<string>(), folders = new Set<string>()
  for (const { path, text } of sources) {
    if (/(^|\/)(__generated__|\.?generated|gen)\//.test(path) || /\.(gen|generated)\.\w+$/.test(path) || /@generated|auto-?\s?generated|do not (edit|modify)/i.test(text.split('\n', 8).join('\n'))) out.add(path)
    for (const m of text.matchAll(/['"`](?:!*raw-loader!)?([^'"`\n]+?)\?(?:raw|source)['"`]|['"`]!*raw-loader!([^'"`\n]+)['"`]/g)) out.add(resolve(path, m[1] ?? m[2]))
    if (/(^|\/)(scripts|tools|bin)\//.test(path) || !/\breadFile(Sync)?\b|\breaddir(Sync)?\b|import\.meta\.glob/.test(text)) continue
    const said = [...text.matchAll(/['"`]([^'"`\n]+)['"`]/g)].map(m => m[1].replace(/^(\.{0,2}\/)+/, '').replace(/\/$/, ''))
    for (const word of said) if (/\.[jt]sx$/.test(word)) names.add(word.replace(/.*[*}]/, ''))
      // A folder it reads, when it reads code at all
      else if (/[jt]sx\b/.test(text) && /^[\w@.-]+(\/[\w@.-]+)*$/.test(word) && !/^(src|app|utf-?8|\w+\.\w+)$/i.test(word)) folders.add(word)
  }
  for (const { path } of sources) if ([...names].some(n => n.startsWith('.') ? false : path === n || path.endsWith('/' + n)) || [...folders].some(f => ('/' + path).includes('/' + f + '/'))) out.add(path)
  return out
}

// ---------- What is worth making a component
// A row or a stack is how one page is laid out, not a part of the system (D124): its classes only place things
const layout = /^(-?(flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|contents|relative|absolute|fixed|sticky|static|container|isolate|truncate|grow|shrink|visible|invisible|sr-only|not-sr-only|flow-root|table|antialiased)$|-?(flex|grid|col|row|gap|space|items|justify|content|self|place|order|basis|grow|shrink|m[trblxyse]?|p[trblxyse]?|w|h|size|min|max|inset|top|right|bottom|left|start|end|z|overflow|object|aspect|columns|break|float|clear|snap|scroll|origin|translate|whitespace|align|table|list|cursor|pointer-events|select|group|peer|divide-[xy])([-/].*)?$)/
/** Type sizes and weights, colors, borders, corners, shadows, and the app's own classes: what a part looks like */
export const paints = (look: Pick<Look, 'tag' | 'className' | 'style'>) => !!look.style && Object.keys(look.style).some(k => !/^(width|height|margin|padding|flex|grid|gap|position|top|left|right|bottom|display|align|justify|min|max|overflow|zIndex)/i.test(k))
  || look.className.split(' ').some(c => { const bare = c.replace(/^(?:[\w\-[\]=&>*:.@()/]+:)+/, '').replace(/^!/, ''); return !!bare && !layout.test(bare) })
/** Bare icons sized by their classes, and text that only has a color: one attribute is not worth a component of its own */
const slight = (look: Look) => !look.style && look.className.split(' ').length < 3
/** Words of an action that can't be taken back */
const destroys = /\b(delete|remove|destroy|discard|erase|revoke|disconnect|cancel (?:plan|subscription|order)|leave|reset|deactivate|terminate|unsubscribe|purge|wipe)/i
const plain = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
export const destructive = (place: Pick<Copy, 'says' | 'does'>) => destroys.test(plain(place.says + ' ' + place.does.replace(/\b(type|role)=\S+/g, '')))

const idOf = (root: string, look: Pick<Look, 'tag' | 'className' | 'style'>, from: string) => createHash('sha256').update(JSON.stringify([root, look.tag, from, look.className, look.style ?? null])).digest('hex').slice(0, 10)
type Kept = { /** Why the last checks said no, in full: which page, and what differed */ refused?: string[]; /** Groups the person said are not one thing */ separate: string[]; /** Groups that couldn't be proven, with the code they had */ left: string[]; /** Groups on no page Declar could open, so nothing about them can be shown to be right */ unseen?: string[]; /** The person knows Declar runs their app */ told?: boolean }
export const keptParts = (repo: Repo): Kept => readData<Kept>(repo, 'parts.json', { separate: [], left: [] })
export const keepParts = (repo: Repo, revise: (kept: Kept) => Kept) => writeData(repo, 'parts.json', revise(keptParts(repo)))

export type PartsRead = { groups: (Group & { root: string; alike: string[]; /** Pages with an address of their own that draw some of them: what the check can open */ pages: string[] })[]; /** Written out twice only, or held where they are */ few: number; held: number; /** On pages Declar couldn't open */ hidden: number; /** Of those, the ones a check looked for and saw on none of the pages it opened */ unseen: number; unread: string[]; /** Why nothing here can be read */ unsupported?: string; names: string[] }
export function readParts(repo: Repo, all = false): PartsRead {
  const out: PartsRead = { groups: [], few: 0, held: 0, hidden: 0, unseen: 0, unread: [], names: [] }
  const read = apps(repo).filter(app => app.uses === 'react')
  if (!read.length) return { ...out, unsupported: 'I can’t read this kind of code yet' }
  const kept = keptParts(repo), skip = new Set(all ? [] : [...kept.separate, ...kept.left]), unseen = new Set(all ? [] : kept.unseen)
  for (const app of read) {
    // An element another one may take the place of: both become the component, or neither
    const swaps = new Map<string, string[]>()
    const { looks, unread } = repeatedLooks(app.files, (el, above, s, ast) => {
      const others = swapsWith(el, above)
      if (others.length) swaps.set(s.path + ':' + el.start, others.map(o => s.path + ':' + o.start))
      return app.foreign.has(s.path) ? 'its file is made or read by a tool' : whyNot(el, above, s, app.imports(s, ast), app.around)
    }, (name, s, ast) => app.imports(s, ast).get(name) ?? s.path)
    out.unread.push(...unread)
    out.names.push(...app.files.flatMap(f => [...f.text.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Z]\w*)/g)].map(m => m[1])))
    const mine: PartsRead['groups'] = [], filed = app.files.some(f => /^(?:src\/)?(?:app\/(.*\/)?page|pages\/.+)\.[jt]sx?$/.test(app.root ? f.path.slice(app.root.length + 1) : f.path) && app.around.next !== undefined)
    for (const look of looks) {
      if (!paints(look) || slight(look)) continue
      let free = look.copies.filter(c => !c.blocked)
      for (let before = -1; before !== free.length;) {
        before = free.length
        const here = new Set(free.map(c => c.file + ':' + c.at))
        free = free.filter(c => (swaps.get(c.file + ':' + c.at) ?? []).every(o => here.has(o)))
      }
      if (free.length < enough) { if (look.copies.length >= enough) out.held++; else out.few++; continue }
      // Where the app's pages are files, a part on none that can be opened could never be seen, so never proven
      const on = pagesWith(app, new Set(free.map(c => c.file)))
      if (!on.length && filed) { out.hidden++; continue }
      const base = look.tag.split('.')[0], first = app.files.find(f => f.path === free[0].file)!
      const from = /^[a-z][^.]*$/.test(look.tag) ? '' : app.imports(first, parseCode(first.path, first.text)!).get(base) ?? ''
      const id = idOf(app.root, look, from)
      if (skip.has(id)) continue
      if (unseen.has(id)) { out.hidden++; out.unseen++; continue }
      mine.push({ ...look, id, root: app.root, alike: [], pages: on, files: new Set(free.map(c => c.file)).size, places: free.map((c, i) => ({ ...c, n: i + 1 })) })
    }
    // The same tag with most of the same classes: maybe one part in two looks. Only listed; the agent judges what they are for
    const set = new Map(mine.map(g => [g.id, new Set(g.className.split(' '))]))
    for (const a of mine) a.alike = mine.filter(b => { if (a === b || a.tag !== b.tag) return false; const x = set.get(a.id)!, y = set.get(b.id)!, both = [...x].filter(c => y.has(c)).length; return both / (x.size + y.size - both) >= 0.6 }).map(b => b.id).slice(0, 6)
    out.groups.push(...mine)
  }
  // An element inside another group's element comes after it: the outer one first, then the most copied
  out.groups.sort((a, b) => b.places.length - a.places.length)
  return out
}

// ---------- The code
export type MadePart = { file: string; changes: Change[]; /** Each changed file, before and after */ files: { path: string; before: string; after: string }[]; /** The app's pages that draw them, those with an address of their own */ pages: string[]; plan: PartPlan; places: { file: string; line: number; at: number; says: string; does: string; look: string }[]; title: string; root: string }

/** Where the app's components live, and how it names their files */
function homeFor(repo: Repo, app: App, places: Place[], name: string) {
  // A folder where every file is a page never takes one that isn't
  const own = app.root ? app.root.length + 1 : 0, code = app.files.filter(drawsIn).map(f => f.path).filter(f => !/^(src\/)?(pages|routes)\/|^(src\/)?app\/routes\//.test(f.slice(own)))
  const ui = uiFolderOf(app.root ? { ...repo, path: join(repo.path, app.root) } : repo)
  const counted = (pattern: RegExp) => { const n = new Map<string, number>(); for (const f of code) { const m = pattern.exec(f); if (m) n.set(m[1], (n.get(m[1]) ?? 0) + 1) } return [...n].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] }
  const folder = ui ? (app.root ? app.root + '/' : '') + ui : counted(/^((?:.*\/)?components\/ui)\/[^/]+$/) ?? counted(/^((?:.*\/)?ui)\/[^/]+$/) ?? counted(/^((?:.*\/)?components)\//) ?? (/(^|\/)(pages|app|routes)(\/|$)/.test(posix.dirname(places[0].file)) ? (app.root ? app.root + '/' : '') + (app.files.some(f => f.path.slice(own).startsWith('src/')) ? 'src/' : '') + 'components' : posix.dirname(places[0].file))
  const beside = code.filter(f => posix.dirname(f) === folder), names = (beside.length > 1 ? beside : code).map(f => posix.basename(f).replace(/\.\w+$/, ''))
  const kebab = names.filter(n => /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(n)).length >= names.filter(n => /^[A-Z]/.test(n)).length
  const file = kebab ? name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase() : name
  const typed = places.some(p => p.file.endsWith('.tsx')) || beside.some(f => f.endsWith('.tsx'))
  // An app that writes its markup in .js files may be set up to find only those
  const ending = typed ? '.tsx' : places.every(p => p.file.endsWith('.js')) && !beside.some(f => f.endsWith('.jsx')) ? '.js' : '.jsx'
  return (folder === '.' ? '' : folder + '/') + file + ending
}
/** How a file imports another of the app's: the alias it uses (when it points there), else the path between them */
function specifierFor(repo: Repo, app: App, file: string) {
  const aliases: { prefix: string; dir: string }[] = []
  for (const name of ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json']) {
    const options = configOf(repo, posix.join(app.root, name))?.compilerOptions
    for (const [from, to] of Object.entries(options?.paths ?? {})) if (/^[@~#][\w-]*\/\*$/.test(from) && Array.isArray(to) && to.length === 1 && /^[^*]*\*$/.test(to[0])) aliases.push({ prefix: from.slice(0, -1), dir: posix.normalize(posix.join(app.root || '.', options!.baseUrl ?? '.', to[0].slice(0, -1) || '.')).replace(/^\.\/?$/, '').replace(/\/$/, '') })
  }
  return (from: string) => {
    const text = app.text.get(from)!, own = [...text.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map(m => m[1])
    // Written with endings only where every import of the app's own files has one, and in the way they are: .js stands for .tsx in Node's rules
    const near = own.filter(n => /^\.\.?\//.test(n) && !/\.(css|scss|sass|less|svg|png|jpe?g|json|webp|gif|mdx?)$/.test(n)), ended = near.length > 0 && near.every(n => /\.[jt]sx?$/.test(n))
    const end = !ended ? file.replace(/\.[jt]sx?$/, '') : near.some(n => /\.tsx?$/.test(n)) ? file : file.endsWith('.jsx') && near.some(n => n.endsWith('.jsx')) ? file : file.replace(/\.[jt]sx$/, '.js')
    const by = aliases.filter(a => !a.dir || file.startsWith(a.dir + '/')).sort((a, b) => b.dir.length - a.dir.length)[0]
    if (by && own.filter(n => n.startsWith(by.prefix)).length >= own.filter(n => n.startsWith('.')).length && own.some(n => n.startsWith(by.prefix))) return by.prefix + (by.dir ? end.slice(by.dir.length + 1) : end)
    return relative(from, end)
  }
}

/** Writes a part and proves it in the code. Throws, with what to do instead, when it can't be done or isn't the same */
export function makePart(repo: Repo, ask: PartAsk, marked?: string): MadePart {
  const read = readParts(repo, true)
  if (read.unsupported) throw new Error(read.unsupported + '.')
  const picked = ask.looks.map(l => ({ ...l, group: read.groups.find(g => g.id === l.id) }))
  if (picked.some(l => !l.group)) throw new Error('A group is gone or changed. Call read_repeated_parts again.')
  const groups = picked.map(l => l.group!), root = groups[0].root
  if (new Set(groups.map(g => g.root + ' ' + g.tag)).size > 1) throw new Error('One component draws one tag. Make these separately.')
  if (picked.length > 1 && new Set(picked.map(l => l.variant)).size !== picked.length || picked.length > 1 && picked.some(l => !l.variant)) throw new Error('Give each look its own variant name.')
  const app = apps(repo).find(a => a.root === root)!
  if (!/^[A-Z][A-Za-z0-9]{1,40}$/.test(ask.name)) throw new Error('A component’s name is in PascalCase, like StatusBadge.')
  if (ask.name in globalThis || /^(React|Fragment|Page|Layout|Component|Suspense|StrictMode|Link|Image)$/.test(ask.name)) throw new Error(ask.name + ' already means something else in code. Name it for what it is for, like StatusBadge.')
  // Words that go into the code or beside it are words only: letters, numbers and plain punctuation
  // Only a comment above the component: what doesn't belong in one is left out, and never a reason to turn the part down
  const purpose = ask.purpose?.replace(/[^\p{L}\p{N} ,.;:'’"“”()&%+–—-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
  if (picked.some(l => l.variant !== undefined && !/^[a-z][A-Za-z0-9]{0,30}$/.test(l.variant))) throw new Error('A variant’s name is one word, like muted or strong.')
  const variants = picked.map(l => ({ name: l.variant, className: l.group!.className, style: l.group!.style, all: l.group!.places, places: l.places ? l.group!.places.filter(p => l.places!.includes(p.n)) : l.group!.places }))
  // Half of a pair that React swaps can't be left behind (readParts keeps only whole pairs, so a pick must too)
  for (const v of variants) if (v.places.length < v.all.length && v.places.length < enough) throw new Error('Fewer than ' + enough + ' places aren’t worth a component. Leave these as they are.')
  const places = variants.flatMap(v => v.places)
  const touched = new Set(places.map(p => p.file))
  // What they are for is the agent's to say, except where the code says they differ: what ends something is never one thing with
  // what doesn't, and neither are two roles
  const acts = places.filter(p => p.does || /^(button|a)$|Button|Link/.test(groups[0].tag)), gone = acts.filter(destructive)
  if (gone.length && gone.length < acts.length) throw new Error('Some of these delete, end or reset something and others don’t (' + gone.slice(0, 3).map(p => p.says || p.does).join(', ') + '). They stay separate: make them in two components, or leave them.')
  const roles = new Set(places.map(p => /\brole=\S+/.exec(p.does)?.[0] ?? ''))
  if (roles.size > 1) throw new Error('They don’t have the same role in the page (' + [...roles].map(r => r || 'none').join(', ') + '). Make them separately, or leave them.')
  if (variants.some(v => v.places.length < v.all.length)) {
    const here = new Set(places.map(p => p.file + ':' + p.at))
    for (const f of app.files) if (touched.has(f.path)) walk(parseCode(f.path, f.text)!, (n, above) => { if (n.type === 'JSXElement' && here.has(f.path + ':' + n.start) && swapsWith(n, above).some(o => !here.has(f.path + ':' + o.start))) throw new Error('Two of these take each other’s place on the screen, so both have to go or neither.') })
  }
  // A name the app has already: used as it is when it draws exactly this, else another name is needed
  const taken = app.files.filter(f => new RegExp('\\b(function|const|class|let|var|interface|type|enum)\\s+' + ask.name + '\\b').test(f.text))
  for (const f of app.files) if (touched.has(f.path) && !taken.includes(f) && new RegExp('\\b' + ask.name + '\\b').test(f.text)) throw new Error('The name ' + ask.name + ' is already used in ' + f.path + '. Pick another name.')
  if (taken.length) throw new Error('The app already has something named ' + ask.name + ' (' + taken[0].path + '). Pick another name.')
  const file = homeFor(repo, app, places, ask.name)
  if (/(^|\/)app\//.test(file) && /\/(page|layout|template|loading|error|global-error|not-found|default|route|icon|apple-icon|opengraph-image|twitter-image|sitemap|robots|manifest|forbidden|unauthorized)\.\w+$/.test(file)) throw new Error('Next.js gives a file named ' + posix.basename(file) + ' a meaning of its own. Pick another name.')
  if (existsSync(join(repo.path, file))) throw new Error(file + ' is there already. Pick another name.')
  // In the temporary copy each place carries its number, so the screens show which ones were really seen
  const files: Marked = marked ? mark(app.files, places, marked) : app.files
  const shift = (p: Place) => files.shifted ? files.shifted(p.file, p.at) : p.at
  const plan: PartPlan = { name: ask.name, tag: groups[0].tag, purpose, file, classic: app.classic, specifier: specifierFor(repo, app, file),
    variants: variants.map(({ name, className, style, places }) => ({ ...(variants.length > 1 ? { name } : {}), className, style, places: places.map(p => ({ file: p.file, line: p.line, at: shift(p) })) })) }
  const written = writePart(plan, files)
  return { file, plan, root, title: ask.title, pages: pagesWith(app, touched), places: variants.flatMap(v => v.places.map(p => ({ file: p.file, line: p.line, at: p.at, says: p.says, does: p.does, look: v.name ?? '' }))), ...proven(written, files, app, plan) }
}
type Marked = Source[] & { shifted?: (file: string, at: number) => number }
/** The files with each place's number on it: data-declar-now="3" */
function mark(files: Source[], places: Place[], attr: string): Marked {
  const by = new Map<string, { at: number; n: number }[]>()
  places.forEach((p, i) => by.set(p.file, [...(by.get(p.file) ?? []), { at: p.at, n: i + 1 }]))
  const word = (n: number) => ' ' + attr + '="' + n + '"'
  const out: Marked = files.map(f => {
    const list = by.get(f.path)
    if (!list) return f
    const ast = parseCode(f.path, f.text)!, spans: { start: number; end: number; text: string }[] = []
    walk(ast, n => { const p = n.type === 'JSXElement' && list.find(p => p.at === n.start); if (p) { const at = n.openingElement.name.end as number; spans.push({ start: at, end: at, text: word(p.n) }) } })
    return { path: f.path, text: applySpans(f.text, spans) }
  })
  out.shifted = (file, at) => at + (by.get(file) ?? []).filter(p => p.at < at).reduce((sum, p) => sum + word(p.n).length, 0)
  return out
}
function proven(written: Written, files: Source[], app: App, plan: PartPlan): Pick<MadePart, 'changes' | 'files'> {
  const text = new Map(files.map(f => [f.path, f.text]))
  // The new file is among the app's own when its imports are followed
  const list = [...files.map(f => f.path), plan.file]
  const resolve = (from: string, name: string) => { const found = /^[.@~#/]/.test(name) ? resolveIn(from, /\.js$/.test(name) && !resolveIn(from, name, list, endings).length ? name.slice(0, -3) : name, list, endings) : []; return found.length === 1 ? found[0] : found.includes(plan.file) ? plan.file : app.around.resolve(from, name) }
  const part: Part | undefined = written.file && readPart(written.file, plan.name, resolve)
  if (!part || !written.file) throw new Error('Declar couldn’t read the component back, so nothing was drafted.')
  // The file holds the component, what it imports and its table of looks, and nothing else
  const body = parseCode(plan.file, written.file.text)!.program.body as Node[]
  if (body.filter(n => n.type === 'ExportNamedDeclaration').length !== 1 || body.some(n => !/^(ImportDeclaration|ExportNamedDeclaration)$/.test(n.type) && !(n.type === 'VariableDeclaration' && n.declarations.length === 1 && n.declarations[0].id.name === 'looks'))) throw new Error('Declar couldn’t read the component back, so nothing was drafted.')
  const changes: Change[] = [{ kind: 'code', id: plan.file, value: { file: 'new', edits: [{ line: 1, before: '', after: written.file.text }] } }]
  const out: MadePart['files'] = [{ path: plan.file, before: '', after: written.file.text }]
  for (const [path, spans] of written.edits) {
    const before = text.get(path)!, after = applySpans(before, spans)
    const why = provesSame({ path, text: before }, { path, text: after }, part, plan.file + ' ' + plan.name, resolve)
    if (why) throw new Error('One of them would stop working the same way (' + path + ': ' + why.slice(0, 200) + '). Nothing was drafted.')
    const edits = lineEditsOf(before, spans)
    changes.push({ kind: 'code', id: path, value: { edits } })
    out.push({ path, before, after })
  }
  return { changes, files: out }
}

/** The app's pages that draw these files, those with an address of their own. None when its code can't be read */
export function pagesDrawing(repo: Repo, root: string, files: string[]) {
  const app = apps(repo).find(a => a.root === root)
  return app ? pagesWith(app, new Set(files.filter(f => app.text.has(f)))) : []
}
const usersOf = new WeakMap<App, Map<string, Set<string>>>()
/** The addresses of the pages that draw these files, read from the app's own routes: a Next.js page file, or a router's path. One
 *  with a value in its address (/orders/[id]) has no page of its own to open */
function pagesWith(app: App, files: Set<string>): string[] {
  let users = usersOf.get(app)
  if (!users) usersOf.set(app, users = new Map())
  if (!users.size) for (const f of app.files) for (const m of f.text.matchAll(/\b(?:from|import|import\()\s*['"]([^'"]+)['"]/g)) { const at = app.around.resolve(f.path, m[1]); if (app.text.has(at)) users.set(at, (users.get(at) ?? new Set()).add(f.path)) }
  const seen = new Set(files), queue = [...files]
  while (queue.length) for (const next of users.get(queue.shift()!) ?? []) if (!seen.has(next)) { seen.add(next); queue.push(next) }
  // The addresses its router names, each with the files it draws: <Route path="/about" element={<AboutPage />}>
  const routes = app.files.filter(f => /react-router|wouter|@tanstack\/react-router/.test(f.text)).flatMap(f => {
    const from = new Map<string, string>()
    for (const m of f.text.matchAll(/\bimport\s+([^'";]+?)\s+from\s*['"]([^'"]+)['"]|\b(?:const|let)\s+(\w+)\s*=\s*(?:React\.)?lazy\([^'"]*['"]([^'"]+)['"]/g)) for (const name of (m[1] ?? m[3]).match(/\w+/g) ?? []) from.set(name, app.around.resolve(f.path, m[2] ?? m[4]))
    const at = [...f.text.matchAll(/\bpath\s*[:=]\s*\{?\s*['"]([^'"]*)['"]/g)]
    return at.flatMap((m, i) => /^\/[^:*$]*$/.test(m[1]) ? [{ path: m[1], draws: [...f.text.slice(m.index, at[i + 1]?.index).matchAll(/<([A-Z]\w*)|\b(?:component|Component)\s*[=:]\s*\{?\s*(\w+)/g)].map(n => from.get(n[1] ?? n[2])) }] : [])
  }), routed = routes.map(r => r.path)
  const out = new Set<string>(), inApp = (path: string) => (app.root ? path.slice(app.root.length + 1) : path)
    // A translated app keeps its pages under the language: /signin sends on to /en/signin
    .replace(/^((?:src\/)?app\/(?:\([^)]*\)\/)*)\[(?:locale|lang|lng|language)\]\//, '$1')
  // Outside Next.js a page's address is the one its router gives it: pages/AboutPage at /about, pages/Home at /
  if (!app.around.next) for (const r of routes) if (r.draws.some(file => file && seen.has(file))) out.add(r.path)
  const byRouter = out.size > 0
  const bare = (path: string) => path.replace(/[^a-z0-9/]/gi, '').toLowerCase()
  const clean = (path: string) => '/' + path.split('/').filter(part => part && !/^\(.*\)$/.test(part) && part !== 'index').join('/')
  for (const path of seen) {
    const page = /^(?:src\/)?app\/(.*?)\/?(page|layout|template)\.[jt]sx?$/.exec(inApp(path)), old = /^(?:src\/)?pages\/(.+)\.[jt]sx?$/.exec(inApp(path))
    if (page && !/[[@]|(^|\/)_/.test(page[1])) {
      // A layout is seen on the pages under it
      if (page[2] === 'page') out.add(clean(page[1])); else for (const f of app.files) { const p = /^(?:src\/)?app\/(.*?)\/?page\.[jt]sx?$/.exec(inApp(f.path)); if (p && !/[[@]/.test(p[1]) && (!page[1] || (p[1] + '/').startsWith(page[1] + '/'))) out.add(clean(p[1])) }
    }
    // Outside Next.js the router has the last word on how a page is written: pages/ForgotPassword is /forgot-password
    if (old && !byRouter && !/^(_|api\/)|\[/.test(old[1])) { const at = clean(old[1]); out.add((!app.around.next && routed.find(path => bare(path) === bare(at))) || at) }
    // TanStack Router's page files say their own address; a part that starts with _ is a layout and isn't in it
    const route = /\bcreate(?:Lazy)?FileRoute\(\s*['"](\/[^'"$]*)['"]/.exec(app.text.get(path) ?? '')
    if (route) out.add(clean(route[1].split('/').filter(part => !part.startsWith('_')).map(part => part.replace(/_$/, '')).join('/')))
  }
  if (!out.size) for (const path of routed) out.add(path)
  // As the address bar has them: under Vite's base, and after a # for a router that keeps its addresses there
  const any = (names: RegExp) => app.files.some(f => names.test(f.text))
  const hash = any(/\b(HashRouter|createHashRouter|createHashHistory)\b/) && !any(/\b(BrowserRouter|createBrowserRouter|createBrowserHistory)\b/)
  return [...out].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).map(path => app.base + (hash && path !== '/' ? '/#' : '') + path)
}
