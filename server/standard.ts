// D118: an app read into the standard's parts (shared/standard.ts), from its own files: its markup and stylesheets, its own
// installed Tailwind's theme.css, next/font, and its components where components.json puts them (shadcn's ui alias).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { declaredOf, fontsOf, readStandard, type Standard } from '../shared/standard.ts'
import { sources } from './adopt.ts'
import { resolver, draftProposal, proposalsOf, readSystem, reviseProposal } from './store.ts'
import { colorRolesDraft, type ColorQuestion, type CleanupInput } from '../shared/color-roles.ts'
import { colorLike, syncAddedLines } from '../shared/css-writeback.ts'
import { resolveToken } from '../shared/system.ts'
import { copiesOf, measureMess, placesOf, type Place } from '../shared/mess.ts'

export type FoundComponent = { name: string; file: string; parts: number; variants?: number; sizes?: number; importedIn: number
  /** sc-std-component: every <Name> the app writes outside the ui folder, and the files they're in */ uses?: number; usedIn?: number
  /** Each cva variant with the places that pick it; a variant only an expression picks says so */ variantList?: { name: string; places: number; byCondition?: boolean; isDefault?: boolean }[]
  /** Each cva size, its height class and the places that pick it */ sizeList?: { name: string; cls: string; places: number; isDefault?: boolean }[]
  /** The tokens its classes read, and the values its classes write that no token holds */ tokens?: string[]; codeOnly?: string[] }
export type StandardRead = Standard & { components: FoundComponent[]; componentsFrom?: string }

/** The installed Tailwind's own theme, or nothing when the app doesn't have Tailwind 4 installed */
export function themeCssOf(repo: Repo) {
  const file = join(repo.path, 'node_modules', 'tailwindcss', 'theme.css')
  try { return existsSync(file) ? readFileSync(file, 'utf8') : '' } catch { return '' }
}

/** components.json's ui alias ("@/components/ui") as a folder in the repo, when the folder is there */
export function uiFolderOf(repo: Repo) {
  try {
    const config = JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { aliases?: { ui?: string; components?: string } }
    const alias = config.aliases?.ui ?? (config.aliases?.components ? config.aliases.components + '/ui' : undefined)
    if (!alias) return undefined
    const folder = alias.replace(/^[@~]\//, '')
    return existsSync(join(repo.path, folder)) ? folder : undefined
  } catch { return undefined }
}

const pascal = (file: string) => file.replace(/\.[jt]sx?$/, '').split(/[-_]/).map(w => w[0]?.toUpperCase() + w.slice(1)).join('')

/** The components in components.json's ui folder: one per file, its exported parts, its cva variants and sizes, and how many files import it */
export function componentsOf(repo: Repo, files: { path: string; text: string }[]): FoundComponent[] {
  const folder = uiFolderOf(repo)
  if (!folder) return []
  const out: FoundComponent[] = []
  for (const name of readdirSync(join(repo.path, folder)).filter(f => /\.[jt]sx$/.test(f)).sort()) {
    const file = folder + '/' + name
    const text = readFileSync(join(repo.path, file), 'utf8')
    const exported = text.match(/export\s*\{([^}]*)\}/)?.[1].split(',').map(s => s.trim()).filter(s => /^[A-Z]/.test(s)) ?? [...text.matchAll(/export\s+(?:function|const)\s+([A-Z]\w*)/g)].map(m => m[1])
    const keysOf = (group: string) => { const m = new RegExp(group + ':\\s*\\{([\\s\\S]*?)\\n\\s{6}\\}').exec(text); return m ? [...m[1].matchAll(/^\s{8}["']?([\w-]+)["']?\s*:/gm)].length : 0 }
    const variants = keysOf('variant'), sizes = keysOf('size')
    // A file name is the repo's text, not a pattern: escaped before it joins one
    const base = name.replace(/\.[jt]sx$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const importedIn = files.filter(f => f.path !== file && new RegExp(`from\\s+["'][^"']*(?:ui|components)/${base}["']`).test(f.text)).length
    out.push({ name: pascal(name), file, parts: Math.max(1, exported.length), ...(variants ? { variants } : {}), ...(sizes ? { sizes } : {}), importedIn,
      ...detailOf(text, pascal(name), files.filter(f => !f.path.startsWith(folder + '/') && /\.[jt]sx$/.test(f.path))) })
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
  const pick = (group: string) => {
    const keys = groupOf(text, group)
    if (!keys.length) return undefined
    const literal = new Map<string, number>(), cond = new Map<string, number>()
    let unset = 0
    for (const t of tags) {
      const a = new RegExp(group + '=(?:"([^"]*)"|\\{([^}]*)\\})').exec(t.attrs)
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

export function standardOf(repo: Repo): StandardRead {
  const files = sources(repo)
  const css = files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n')
  const folder = uiFolderOf(repo)
  const read = readStandard(files, themeCssOf(repo), css, fontsOf(files))
  const declared = declaredOf(css)
  const loose = new Set(read.parts.flatMap(p => p.groups.flatMap(g => g.values.map(v => v.key))))
  const components = componentsOf(repo, files).map(c => ({ ...c, ...tokensOf(readFileSync(join(repo.path, c.file), 'utf8'), declared, loose) }))
  return { ...read, components, ...(folder ? { componentsFrom: folder } : {}) }
}

/** D124 (sc-clean-report): what the app writes by hand, for the person's agent to sort and clean up. Declar lists, with file and
 *  line; which literal is content and which copies are one component is the agent's call (D119). Places are capped per row. */
export function handWrittenOf(repo: Repo) {
  const files = sources(repo), sheet = stylesheetOf(repo, files)
  const components = componentsOf(repo, files).map(c => c.name)
  const mess = measureMess(files, { skip: path => path === sheet?.path, components })
  const at = (places: Place[]) => places.slice(0, 20).map(p => p.file + ':' + p.line)
  const literals = new Map<string, Place[]>()
  for (const l of mess.literals) { const key = l.value.toLowerCase(); literals.set(key, [...(literals.get(key) ?? []), l]) }
  const looks = (kind: string) => {
    const all = mess.looks.get(kind) ?? []
    return { handBuilt: placesOf(all), looks: all.length, copies: copiesOf(all).map(look => ({ tag: look.tag, className: look.className, count: look.places.length, places: at(look.places) })) }
  }
  return {
    literals: [...literals].sort((a, b) => b[1].length - a[1].length).map(([value, places]) => ({ value, uses: places.length, files: new Set(places.map(p => p.file)).size, places: at(places) })),
    textSizes: [...mess.textSizes].map(([size, places]) => ({ cls: 'text-[' + size + ']', uses: places.length, places: at(places) })),
    components: Object.fromEntries(mess.uses),
    buttons: looks('button'), inputs: looks('input')
  }
}

/** D124: the code writes its styles by hand when a color is typed out, a pixel text size is used, or a button look is copied,
 *  3 times or more (the rule a color or size used once or twice stays as written) */
export function writesByHand(repo: Repo) {
  const read = handWrittenOf(repo)
  return read.literals.some(l => l.uses >= 3) || read.textSizes.some(z => z.uses >= 3) || read.buttons.copies.length > 0
}

/** The stylesheet a new token's lines go in: components.json's tailwind.css, or the one with @theme inline, or the one with :root */
export function stylesheetOf(repo: Repo, files: { path: string; text: string }[]) {
  let named: string | undefined
  try { named = (JSON.parse(readFileSync(join(repo.path, 'components.json'), 'utf8')) as { tailwind?: { css?: string } }).tailwind?.css } catch { /* no components.json */ }
  const css = files.filter(f => f.path.endsWith('.css'))
  return css.find(f => f.path === named) ?? css.find(f => /@theme\s+inline/.test(f.text)) ?? css.find(f => /:root\s*\{/.test(f.text))
}

/** "Make tokens from them" (sc-std-change): the agent's role names as one change, or that change revised (same id) */
export function makeColorTokens(repo: Repo, input: { names: { value: string; name: string }[]; merge?: { value: string; into: string }[]; questions: ColorQuestion[]; id?: string; keep?: string[]; title?: string; why?: string } & CleanupInput, author: string, calls?: string[]) {
  const files = sources(repo)
  const read = standardOf(repo)
  const colors = read.parts.find(p => p.part === 'Color')!.groups.flatMap(g => g.values)
  const stylesheet = stylesheetOf(repo, files)
  if (!stylesheet) throw new Error('The app has no stylesheet with :root to add tokens to.')
  const { system, revision } = readSystem(repo)
  const { draft, origin } = colorRolesDraft(input, colors, files, stylesheet, system.modes ?? [], name => !!system.tokens[name], (name, mode) => { try { const token = resolveToken(system.tokens, name, mode); return token.type === 'color' ? colorLike('#ffffff', token.value as never) : undefined } catch { return undefined } })
  const kept = [...new Set(input.keep ?? [])]
  // An outside agent's draft keeps the calls it made, as every agent draft does (sc-agent-draft)
  const full = { ...origin, ...(kept.length ? { kept } : {}), ...(calls ? { agent: author, calls } : {}) }
  if (input.id) {
    const was = proposalsOf(repo).find(p => p.id === input.id)
    if (!was || was.origin?.kind !== 'color-roles') throw new Error('That isn’t a colors change waiting for review.')
    // Only the agent that drafted it revises it, as revise_change (security review of c944c4a)
    if (was.status !== 'pending' || was.author !== author) throw new Error('Only the agent that drafted this change can revise it, while it waits for review.')
    // Test round 8 (Priya, Elif): a colors change that joined another draft (D131) keeps what that draft held when it is revised:
    // every change that isn't one of the colors change's own roles or class edits, and the draft's title
    const roles = new Set((was.origin.roles as { name: string }[]).map(role => role.name))
    const fresh = new Set(draft.changes.map(change => change.kind + ':' + (change as { id?: string }).id))
    const held = was.changes.filter(change => change.kind !== 'code' && !(change.kind === 'token' && roles.has(change.id)) && !fresh.has(change.kind + ':' + (change as { id?: string }).id))
    // A role that names the same color keeps the value a follow-up gave it: answering a question put the teal back to orange (review, 22 Dec)
    const said = new Map(was.origin.roles.map(role => [role.name, role.value])), given = new Map<string, unknown>()
    for (const change of was.changes) if (change.kind === 'token' && change.value && said.has(change.id) && said.get(change.id) === origin.roles.find(role => role.name === change.id)?.value) given.set(change.id, change.value)
    const changes = syncAddedLines(files, draft.changes.map(change => change.kind === 'token' && given.has(change.id) ? { ...change, value: given.get(change.id) } as typeof change : change), system.modes ?? [], new Set(given.keys()), resolver(system, [...draft.changes.filter(change => !given.has(change.id)), ...was.changes.filter(change => change.kind === 'token')]))
    return reviseProposal(repo, input.id, { ...draft, ...(held.length ? { title: was.title } : {}), changes: [...changes, ...held] }, full)
  }
  return draftProposal(repo, draft, author, revision, full)
}
