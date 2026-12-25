import { z } from 'zod'
import { hasRef, mergeDocuments, resolvePointers } from './pointers.ts'
import { howChanged, keepDescription, mergeToken } from './reimport.ts'
import { alias, color, isAlias, referencesIn, tokenTypes, typographyParts, valueSchemas, valueText, type TokenType } from './tokens.ts'

const id = z.string().min(1).max(160).regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/)
const title = z.string().trim().min(1).max(120)
// A file inside the repo: relative, no .. segments, not the system file
// Next.js route folders are written in parentheses and brackets (app/(dashboard)/page.tsx, app/[id]/page.tsx): plain characters in a
// path, which the no-leading-slash and no-.. rules still guard
const codePath = z.string().min(1).max(500).regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!\.declar\/)[\w@.\/ +()[\]-]+$/)
/** A file marked new holds one edit from nothing, and one marked gone holds one edit to nothing: what the page shows is what happens */
/** How many lines edits touch: one that puts a block of new lines in at one place counts each of them (23 Dec: "3 lines" for 214) */
export const linesTouched = (edits: { before: string; after: string }[]) => edits.reduce((sum, edit) => sum + Math.max(1, edit.after.split('\n').length - edit.before.split('\n').length), 0)
export const wholeFile = (value: { edits: { line: number; before: string; after: string }[]; file?: 'new' | 'gone' }) => !value.file
  || value.edits.length === 1 && value.edits[0].line === 1 && (value.file === 'new' ? value.edits[0].before : value.edits[0].after) === ''
// A whole system's new lines go in at one line of the stylesheet, and undoing them reads them back (a starter system: 5,000 characters)
const codeEdit = z.object({ line: z.number().int().min(1), before: z.string().max(200000), after: z.string().max(200000) })
const text = z.string().max(30000)
export const modeName = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9 _-]*$/)

// D072: what a source says beside a value is kept as it says it. `deprecated` is DTCG's $deprecated (true, or why: 5.2.4);
// `extensions` is $extensions, kept verbatim because tools "MUST preserve any extension data they do not themselves understand" (5.2.3).
const extensions = z.record(z.string().max(200), z.unknown())
// D072: the source's own name for a token as written (Primer `bgColor-success-emphasis`, Tailwind `color-red-500`), what the UI
// shows where set; the id stays the token's identity, its source path
const kept = { deprecated: z.union([z.boolean(), z.string().max(4000)]).optional(), extensions: extensions.optional() }
const sourceName = { name: z.string().min(1).max(400).optional() }
// A group's own $description, $deprecated and $extensions, by its dot path
export const groupSchema = z.object({ description: text.optional(), ...kept })
// Why a value is kept as written: one plain sentence each, as the design words them (build questions, D072 part 1)
export const keptReasons = { unread: 'Declar can’t show this type yet', value: 'Declar can’t read this value yet', kept: 'It points to a value kept as written', missing: 'The value it points to isn’t in the file', loop: 'These aliases point at each other' } as const
// A value Declar can't read yet (an unsupported type or value, or an alias to one): kept exactly as written, with every mode's
// value, so it exports back unchanged, and listed with why
export const unreadSchema = z.object({ type: z.unknown().optional(), value: z.unknown().optional(), modes: z.record(modeName, z.unknown()).optional(), description: z.unknown().optional(), ...kept, ...sourceName, reason: z.string().max(400) })

// A Resolver modifier beyond the modes (D075: Primer's pointer, a Brand): its default context and what each context gives,
// as the source wrote it (each token's DTCG node), plus where the source applies it (Primer's `@media (pointer: coarse)`).
// The default context's values are the tokens' own. Until a frame draws a second setting, only the default context shows.
const settingName = z.string().min(1).max(80).regex(/^[A-Za-z0-9][\w -]*$/)
export const settingSchema = z.object({
  default: settingName,
  // A media condition only (`(pointer: coarse)`): nothing that could close the block or start another rule
  contexts: z.record(settingName, z.object({ values: z.record(id, z.record(z.string(), z.unknown())), media: z.string().max(400).regex(/^[\w\s():,.<>=-]+$/).refine(text => !/url\(/i.test(text)).optional() })),
  description: text.optional(), ...kept
}).refine(setting => Object.hasOwn(setting.contexts, setting.default), 'A setting’s default must be one of its contexts.')

// One variant per DTCG 2025.10 type. `value` is the first mode's value; `modes` holds the other modes' values.
const variant = <T extends TokenType>(type: T) => {
  const value = z.union([alias, valueSchemas[type] as (typeof valueSchemas)[T]])
  return z.object({ type: z.literal(type), value, modes: z.record(modeName, value).optional(), description: text.default(''), ...kept, ...sourceName })
}
export const tokenSchema = z.discriminatedUnion('type', [
  variant('color'), variant('dimension'), variant('fontFamily'), variant('fontWeight'), variant('duration'), variant('cubicBezier'), variant('number'),
  variant('strokeStyle'), variant('border'), variant('transition'), variant('shadow'), variant('gradient'), variant('typography')
])
export const componentSchema = z.object({ name: title, description: text, source: z.string().max(500).default(''), example: text.default(''), story: z.url({ protocol: /^https?$/ }).or(z.literal('')).default(''), specimen: z.enum(['button', 'input', 'badge', 'card', 'select', 'toggle']).optional() })
export const guidelineSchema = z.object({ name: title, body: text })
// Version 2 adds modes and every DTCG 2025.10 type. A system without modes keeps the version its file has,
// so reading and writing a version 1 file changes nothing.
// A system's own contrast pairs, from its source (Primer's colorContrast config): when present, these are the pairs Check
// reports, and every other pair goes on the quiet line (build questions, 14 Dec 01:10). Token ids, as this system names them;
// modes, when given, are the themes the source checks the pair in: kept as written, but a confirmed pair is measured in
// every mode (01:35).
export const contrastPairsSchema = z.object({ source: text, /** Whose pairs, for Check’s reply: "Primer" */ owner: title.optional(), pairs: z.array(z.object({ fg: id, bg: id, kind: z.enum(['text', 'border']), modes: z.array(modeName).max(20).optional() })).max(5000) })
const librarySource = z.object({ id: z.string().regex(/^[a-z0-9-]+$/).max(80), version: z.string().min(1).max(40) })
export const systemSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]), name: title, description: text.default(''),
  modes: z.array(modeName).max(20).optional(),
  // The contrast level Check measures against (Project settings). Absent means AA.
  contrast: z.enum(['AA', 'AAA']).optional(),
  tokens: z.record(id, tokenSchema),
  groups: z.record(id, groupSchema).optional(),
  unread: z.record(id, unreadSchema).optional(),
  // D072: the source's own order of its tokens (kept values included), for the Overview and the round trip. Tokens added
  // later follow it, in name order.
  order: z.array(id).max(50000).optional(),
  settings: z.record(settingName, settingSchema).optional(),
  // The Library system and release this system came from (PRD D072 section 4, "When Duplicate opens Replaces"): written when a
  // Library change is applied, so a later Duplicate of a different release of the same system opens Replaces
  library: librarySource.optional(),
  contrastPairs: contrastPairsSchema.optional(),
  components: z.record(id, componentSchema),
  guidelines: z.record(id, guidelineSchema)
})
export const changeSchema = z.discriminatedUnion('kind', [
  // The Library release the system comes from (D072 section 4)
  z.object({ kind: z.literal('library'), id: z.literal('library'), value: librarySource.nullable() }),
  // The system's own contrast pairs (build questions, 14 Dec 01:10)
  z.object({ kind: z.literal('contrast-pairs'), id: z.literal('contrast-pairs'), value: contrastPairsSchema.nullable() }),
  z.object({ kind: z.literal('token'), id, value: tokenSchema.nullable() }),
  z.object({ kind: z.literal('component'), id, value: componentSchema.nullable() }),
  z.object({ kind: z.literal('guideline'), id, value: guidelineSchema.nullable() }),
  // The system's whole list of modes. Values of a mode that leaves the list are dropped with it.
  z.object({ kind: z.literal('modes'), id: z.literal('modes'), value: z.array(modeName).max(20).nullable() }),
  // D072: a group's own description and flags, and a value kept as written
  z.object({ kind: z.literal('group'), id, value: groupSchema.nullable() }),
  z.object({ kind: z.literal('unread'), id, value: unreadSchema.nullable() }),
  z.object({ kind: z.literal('order'), id: z.literal('order'), value: z.array(id).max(50000).nullable() }),
  z.object({ kind: z.literal('setting'), id: settingName, value: settingSchema.nullable() }),
  // Edits to one file of the app's code (Check's fixes, Import from code): each line as it reads now and after. Applying
  // checks every line still reads as it did, so nothing is overwritten. The system file itself doesn't change.
  z.object({ kind: z.literal('code'), id: codePath, value: z.object({ edits: z.array(codeEdit).min(1).max(2000),
    /** A component file a cleanup adds (one edit, from nothing), and the same file when that is undone */ file: z.enum(['new', 'gone']).optional() }).refine(wholeFile, 'A file added or taken away is one edit holding all of it').nullable() })
])
export const proposalInput = z.object({ title, rationale: z.string().trim().min(1).max(4000), changes: z.array(changeSchema).min(1).max(3000) })
export const section = { token: 'tokens', component: 'components', guideline: 'guidelines' } as const

export type System = z.infer<typeof systemSchema>
export type Token = z.infer<typeof tokenSchema>
export type Change = z.infer<typeof changeSchema>
export type EntryKind = keyof typeof section
export type Draft = z.infer<typeof proposalInput>
/** A Library release onto a repo that already has the system: what it replaces (the rows), which of them the person kept, and
 *  the counts of what it adds, leaves unchanged and keeps (sc-library-replaces) */
export type LibraryUpdate = { from: string; to: string; replaces: { id: string; type: string; modes: string[]; before: string; after: string }[]; skip: string[]; added: number; unchanged: number; kept: number
  /** Which tokens those kept are (the repo's own, and ones the release retired), for "Show your N" (sc-library-replaces) */ yours?: string[] }
export type Proposal = Draft & {
  id: string; author: string; base: string; created: string
  status: 'pending' | 'applied' | 'rejected'
  before: (Change['value'])[]
  appliedRevision?: string
  /** The stylesheet to add an empty line to if the app starts with its old styles (sc-clean-change-applied, -undone) */
  stylesKept?: string
  /** An edit to the system file Declar didn't make (agentic validation 17 Dec, fix 2, option A): the file as it was
   *  edited. Declar keeps serving the approved file; Apply makes this the approved file, Reject writes the approved one back. */
  outside?: { raw: string }
  // Where a change came from, when it is not a plain edit: a Library system duplicated into this repo (themes is unset until the question is answered),
  // or a system Declar drafted from the person's references. `thread` is the conversation it was made in.
  origin?: { kind: 'library'; id: string; thread: string; themes?: 'all' | 'default'; /** Onto a repo that has an older release (sc-library-replaces) */ update?: LibraryUpdate } | { kind: 'references'; thread: string; /** D126 K2: drafted on a project that has a system: what it's from ("primer.style ·
    2 screenshots"), and the person's pick; Apply waits for one */ second?: { from: string; lead: string; pick?: import('./second.ts').SecondPick } } | { /** A first run's typed brief (sc-first-run-typed-draft) */ kind: 'described'; thread: string }
    | ({ kind: 'check'; thread: string } & import('./check.ts').FixOrigin)
    // Import from Figma or a tokens file: the questions it asks (all modes or the first two; hidden variables or not) and their answers
    | { kind: 'figma'; thread: string; asks: ('modes' | 'hidden')[]; answers: { modes?: 'all' | 'default'; hidden?: 'keep' | 'leave' }
      // The same Figma file again (D089): each name it spells another way, on Keep the system's (the default) or Use the file's
      names?: import('./figma-names.ts').NameRow[] }
    // A change an outside agent (Cursor, Claude Code, Codex) drafted through Declar's MCP server; `calls` is what it did first, in words.
    | { kind: 'agent'; agent: string; calls: string[] }
    // A system moved into an app that has tokens, or a Library system duplicated onto one (D077): its pairs with the choice for
    // each, the tokens added under their own names, the app's tokens left as they are, and for each pair the files that name the
    // token in a way only the agent can edit. `imported`: the app had tokens only in its CSS, read by Import from code first.
    // D118 Make tokens from them: the colors in the code only, named by role, with the questions the person answers first
    | import('./color-roles.ts').ColorRoles
    // Repeated markup made one component (D146)
    | import('./part-change.ts').PartOrigin
    | { kind: 'move-in'; from: string; source: { path: string } | { library: string }; thread?: string; pairs: (import('./merge.ts').PickedPair & { elsewhere: string[]; look: { app: { text: string; swatch?: string }; incoming: { text: string; swatch?: string } }
          // The agent's edits for the uses only it can rename (verified complete when it drafted them)
          agentEdits?: { path: string; edits: { line: number; before: string; after: string }[] }[]
          // Declar's agent at work on those uses, or why it stopped short (then the pair keeps the app's name)
          renaming?: 'running' | { failed: string } })[]
        added: string[]; left: string[]; imported?: string; roles: 'done' | 'skipped' | 'running' }
  // When it was applied or rejected; the pull request it went out in (Publish); the applied change it reverts (Revert)
  decided?: string
  /** D132 (ah-reject-reason): what was wrong, the person's one line after Reject; the Changes row and the change page show it */
  reason?: string
  /** D117: the app's stylesheet lines this change edits so the app shows its tokens (sc-reach-apply-css), one entry per file */
  writeBack?: import('./css-writeback.ts').WriteBack[]
  /** Applied, and the app's stylesheet still has the old value on these lines: Declar couldn't write them. Read again each time */
  missed?: import('./css-writeback.ts').Missed[]
  /** A person's own edits saved from the token panel, applied at once; saves in a row join this one version (sc-entry-saved) */
  own?: true
  published?: { number: number; url: string; state: 'open' | 'merged' | 'closed'; branch?: string; /** D129: still a draft on GitHub; Ready for review on the change page clears it */ draft?: boolean; /** D134: the branch whose own commits Publish left out, and how many */ left?: { from: string; commits: number }; /** How many of the branch's own commits went along */ took?: number }
  revertOf?: string
  /** Lines for the pull request's description, not the code (sc-publish-update): "Font sizes: left for later, no tokens yet".
   *  The person asks Declar to say something in the pull request; Publish adds the lines its body doesn't have yet. */
  prNotes?: string[]
  /** D114: drafted on main's version of the files main changed on the same lines (a redraft from Publish's conflict), main's
   *  commit. Applying it moves this copy to main first. */
  main?: string
  // A pending draft revised in the conversation (D066): the follow-up folded into the same change; `previous` is what Undo revision restores
  revised?: { at: string; previous: Pick<Proposal, 'title' | 'rationale' | 'changes' | 'before' | 'writeBack' | 'origin'>
    /** D131: what the follow-up did to the draft, by token name or file path: the page's "Revised just now. Added …. Kept …." */
    summary?: { added: string[]; changed: string[]; kept: string[]; removed: string[] } }
}
export { tokenTypes, type TokenType } from './tokens.ts'

export const emptySystem = (name = 'Untitled system'): System => ({ version: 2, name, description: '', tokens: {}, components: {}, guidelines: {} })

/** The system's modes in order; the first is the default. Empty when the system has one implicit mode. */
export const modesOf = (system: Pick<System, 'modes'>) => system.modes ?? []

/** The token's value in a mode; the first mode, or no mode, is `value`. */
export function valueIn(token: Token, mode?: string): unknown {
  return mode && token.modes && Object.hasOwn(token.modes, mode) ? token.modes[mode] : token.value
}

const loops = ' points back at itself.'
/** Follows a whole-token alias to a concrete value, in the given mode. */
export function resolveToken(tokens: System['tokens'], key: string, mode?: string, visited = new Set<string>()): Token {
  const token = Object.hasOwn(tokens, key) ? tokens[key] : undefined
  if (!token) throw new Error('There is no token called ' + key + '.')
  if (visited.has(key)) throw new Error(key + loops)
  const value = valueIn(token, mode)
  if (!isAlias(value)) return { type: token.type, value, description: token.description } as Token
  visited.add(key)
  const target = resolveToken(tokens, value.slice(1, -1), mode, visited)
  if (target.type !== token.type) throw new Error(key + ' points at a token of another kind.')
  return target
}

export function cssName(key: string) {
  return '--' + key.replaceAll('.', '-')
}
/** A color a Tailwind 3 config or Tailwind 3 itself holds, by its place in the theme: colors.blue.600. Its classes read it by name
 *  (bg-blue-600), and no CSS variable holds it (server/tailwind-colors.ts) */
export const themePath = (token: Token | null | undefined) => {
  const code = token?.extensions?.['org.declar.code'] as { theme?: unknown } | undefined
  return typeof code?.theme === 'string' ? code.theme : undefined
}
/** How the app's CSS reads a token: its variable, or the place in Tailwind 3's theme */
export const cssRead = (key: string, token?: Token) => { const place = themePath(token); return place ? "theme('" + place + "')" : 'var(' + cssName(key) + ')' }
/** The end of a color's class for a token Tailwind 3 holds: blue-600 in bg-blue-600, brand for colors.brand.DEFAULT */
export const classEnd = (token: Token | null | undefined) => themePath(token)?.split('.').slice(1).filter((key, i, all) => key !== 'DEFAULT' || i < all.length - 1).join('-')

export const modeSlug = (mode: string) => mode.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function validateSystem(input: unknown): System {
  const system = systemSchema.parse(input)
  const modes = modesOf(system)
  if (modes.length) system.version = 2
  const slugs = new Set<string>()
  for (const mode of modes) {
    if (slugs.has(modeSlug(mode))) throw new Error('Two modes share the name ' + mode)
    slugs.add(modeSlug(mode))
  }
  const others = new Set(modes.slice(1))
  const cssNames = new Set<string>()
  for (const [key, token] of Object.entries(system.tokens)) {
    for (const mode of Object.keys(token.modes ?? {})) {
      if (!others.has(mode)) throw new Error(key + (mode === modes[0] ? ' repeats its ' + mode + ' value under modes.' : ' has a value for ' + mode + ', which is not a mode of this system.'))
    }
    for (const mode of [undefined, ...others]) {
      resolveToken(system.tokens, key, mode)
      for (const target of referencesIn(valueIn(token, mode))) if (!Object.hasOwn(system.tokens, target)) throw new Error('There is no token called ' + target + '.')
    }
    const names = [cssName(key), ...(token.type === 'typography' ? typographyParts.map(([suffix]) => cssName(key) + '-' + suffix) : [])]
    for (const css of names) {
      if (cssNames.has(css)) throw new Error('Conflicting CSS variable ' + css)
      cssNames.add(css)
    }
  }
  return system
}

export function applyChanges(system: System, changes: Change[]): System {
  const next = structuredClone(system)
  const modesChanged = changes.some(change => change.kind === 'modes')
  for (const change of changes) {
    if (change.kind === 'code') continue
    if (change.kind === 'modes') {
      if (change.value?.length) next.modes = change.value
      else delete next.modes
      continue
    }
    if (change.kind === 'order') {
      if (change.value?.length) next.order = change.value
      else delete next.order
      continue
    }
    if (change.kind === 'library') {
      if (change.value) next.library = change.value
      else delete next.library
      continue
    }
    if (change.kind === 'contrast-pairs') {
      if (change.value) next.contrastPairs = change.value
      else delete next.contrastPairs
      continue
    }
    if (change.kind === 'group' || change.kind === 'unread' || change.kind === 'setting') {
      const into = (change.kind === 'group' ? next.groups ??= {} : change.kind === 'setting' ? next.settings ??= {} : next.unread ??= {}) as Record<string, unknown>
      if (change.value === null) delete into[change.id]
      else Object.defineProperty(into, change.id, { value: change.value, enumerable: true, writable: true, configurable: true })
      continue
    }
    const entries = next[section[change.kind]] as Record<string, Change['value']>
    if (change.value === null) delete entries[change.id]
    else Object.defineProperty(entries, change.id, { value: change.value, enumerable: true, writable: true, configurable: true })
  }
  if (modesChanged) {
    const kept = new Set(modesOf(next).slice(1))
    for (const token of Object.values(next.tokens)) {
      if (!token.modes) continue
      for (const mode of Object.keys(token.modes)) if (!kept.has(mode)) delete token.modes[mode]
      if (!Object.keys(token.modes).length) delete token.modes
    }
  }
  return validateSystem(next)
}

/** A drafted value that only writes out what an alias already gives, in a mode or the base, keeps the alias: an agent that
 *  re-sent Light as #F5F5F5 while changing Dark detached Light from Gray.100 and still said "SDS Light is unchanged" (test
 *  round 6, Ana). The look is the same either way; the alias is what the person has. */
export function keepAliases(system: System, changes: Change[]): Change[] {
  const same = (a: unknown, b: unknown) => {
    const hex = (v: unknown) => v && typeof v === 'object' && typeof (v as { hex?: unknown }).hex === 'string' ? (v as { hex: string }).hex.toLowerCase() : undefined
    return hex(a) !== undefined ? hex(a) === hex(b) : JSON.stringify(a) === JSON.stringify(b)
  }
  return changes.map(change => {
    if (change.kind !== 'token' || !change.value) return change
    const old = Object.hasOwn(system.tokens, change.id) ? system.tokens[change.id] : undefined
    const next = change.value as Token
    if (!old || old.type !== next.type) return change
    // Where the code holds the color stays known: an agent's draft gives the new value without it
    const code = old.extensions?.['org.declar.code'], home = code !== undefined && !next.extensions?.['org.declar.code'] ? { extensions: { ...next.extensions, 'org.declar.code': code } } : {}
    const kept = (mode: string | undefined, now: unknown) => {
      const was = valueIn(old, mode)
      if (!isAlias(was) || isAlias(now) || now === undefined) return undefined
      try { return same(resolveToken(system.tokens, change.id, mode).value, now) ? was : undefined } catch { return undefined }
    }
    const value = kept(undefined, next.value) ?? next.value
    let modes = next.modes ? { ...next.modes } : undefined
    for (const mode of Object.keys(modes ?? {})) {
      const alias = kept(mode, modes![mode])
      if (alias === undefined) continue
      if (old.modes && Object.hasOwn(old.modes, mode)) modes![mode] = alias
      else delete modes![mode]
    }
    if (modes && !Object.keys(modes).length) modes = undefined
    if (value === next.value && JSON.stringify(modes) === JSON.stringify(next.modes)) return 'extensions' in home ? { ...change, value: { ...next, ...home } as Token } : change
    const { modes: _, ...rest } = next
    return { ...change, value: { ...rest, ...home, value, ...(modes ? { modes } : {}) } as Token }
  })
}

/** waits: a cleanup with no colors to name holds nothing until its check, which writes its names in; it can't be applied before */
export function makeProposal(draftInput: unknown, system: System, base: string, author: string, waits = false): Proposal {
  const parsed = (waits ? proposalInput.extend({ changes: z.array(changeSchema).max(3000) }) : proposalInput).parse(draftInput)
  const draft = { ...parsed, changes: keepAliases(system, parsed.changes) }
  applyChanges(system, draft.changes)
  return {
    ...draft, base, author, id: crypto.randomUUID(), created: new Date().toISOString(), status: 'pending',
    before: beforeOf(system, draft.changes)
  }
}

/** What each change replaces in this system: the record Revert undoes to, one per change, in order. */
export function beforeOf(system: System, changes: Change[]): Proposal['before'] {
  return changes.map(change => {
    if (change.kind === 'modes') return system.modes ?? null
    if (change.kind === 'order') return system.order ?? null
    if (change.kind === 'library') return system.library ?? null
    if (change.kind === 'contrast-pairs') return system.contrastPairs ?? null
    if (change.kind === 'code') return null
    if (change.kind === 'group' || change.kind === 'unread' || change.kind === 'setting') { const from = (change.kind === 'group' ? system.groups : change.kind === 'setting' ? system.settings : system.unread) ?? {}; return Object.hasOwn(from, change.id) ? from[change.id] : null }
    const entries = system[section[change.kind]]
    return Object.hasOwn(entries, change.id) ? entries[change.id] : null
  })
}

// Role words agents use for an entry that its name may not contain.
const synonymGroups = [
  ['input', 'field', 'textfield', 'textbox', 'entry', 'form'],
  ['button', 'action', 'cta', 'submit'],
  ['select', 'dropdown', 'picker', 'combobox', 'choice', 'option'],
  ['toggle', 'switch', 'checkbox', 'preference'],
  ['badge', 'tag', 'chip', 'pill', 'status'],
  ['card', 'tile', 'container'],
  ['border', 'stroke', 'outline', 'hairline', 'divider', 'rule'],
  ['radius', 'corner', 'rounded', 'rounding'],
  ['spacing', 'gap', 'padding', 'margin', 'space'],
  ['color', 'colour', 'fill'],
  ['font', 'typeface', 'typography']
]
const stopWords = new Set(['a', 'an', 'and', 'or', 'the', 'of', 'for', 'to', 'in', 'on', 'with', 'by', 'is', 'use', 'using', 'my', 'our', 'need', 'want', 'component', 'components', 'token', 'tokens'])

/** Lowercase words of a query or identifier, with camelCase and PascalCase split apart. */
export function searchWords(text: string) {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(word => word && !stopWords.has(word))
}

function expand(word: string) {
  const stem = word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
  const group = synonymGroups.find(group => group.includes(word) || group.includes(stem))
  return [...new Set([word, stem, ...(group ?? [])])]
}

/** The component name to import, taken from the example, such as TextInput from <TextInput />. Undefined for one that is classes
 *  in a stylesheet (<button class="btn">): there is nothing to import. */
export function exportName(component: { example?: string; name: string; source?: string }) {
  if (/\.(css|scss|less)$/i.test(component.source ?? '')) return undefined
  return /^\s*<([A-Z][A-Za-z0-9]*)/.exec(component.example ?? '')?.[1] ?? component.name.replace(/(?:^|\s+)(\w)/g, (_, letter: string) => letter.toUpperCase())
}

/**
 * Rank approved entries by how many query words, or their synonyms, they contain.
 * Entries that match every word come first, then entries whose name or id matches.
 */
export function searchSystem(system: System, query: string, kind?: EntryKind) {
  const entries = (Object.keys(section) as EntryKind[]).filter(key => !kind || key === kind).flatMap(key =>
    Object.entries(system[section[key]]).map(([id, value]) => ({
      id, kind: key, name: 'name' in value && value.name ? value.name : id, value
    })))
  const words = [...new Set(searchWords(query))]
  if (!words.length) return entries
  return entries.map((entry, order) => {
    const title = ' ' + searchWords(entry.id + ' ' + entry.name + ('example' in entry.value ? ' ' + (exportName(entry.value) ?? '') : '')).join(' ') + ' '
    const raw = JSON.stringify(entry).toLowerCase()
    const body = title + searchWords(JSON.stringify(entry.value)).join(' ') + ' ' + raw
    let matched = 0
    let named = 0
    for (const word of words) {
      const options = expand(word)
      if (options.some(option => body.includes(option))) matched++
      if (options.some(option => title.includes(' ' + option))) named++
    }
    return { entry, order, matched, named }
  }).filter(result => result.matched > 0)
    .sort((a, b) => Number(b.matched === words.length) - Number(a.matched === words.length) || b.named - a.named || b.matched - a.matched || a.order - b.order)
    .map(result => result.entry)
}

// ---------- Names before the raw values they were made from (loop on a real app, 23 Dec): a list cut at 30 held only Tailwind's own
// colors, so an agent wrote gray-400 again where the cleanup had just named it subtle
const madeForRole = /^Tailwind’s (\S+), named by its role: (.+)\.$/, tailwindsOwn = /^Tailwind’s own (\S+)\.$/
/** A step on a scale (gray.400, space-4) or one of Tailwind's own: what names are made from. A name that points at another isn't one */
const isRaw = (id: string, token: Token) => !madeForRole.test(token.description) && !isAlias(token.value) && (tailwindsOwn.test(token.description) || /[.-]\d+$/.test(id))
/** The same entries, raw values after the rest: each half keeps its order */
export function namesFirst<T extends { id: string; kind: EntryKind; value: unknown }>(entries: T[]): T[] {
  const raw = (entry: T) => entry.kind === 'token' && isRaw(entry.id, entry.value as Token)
  return [...entries.filter(entry => !raw(entry)), ...entries.filter(raw)]
}
/** For a raw value a cleanup made names from: which name to use, for the jobs the cleanup recorded. Nothing recorded, nothing said */
export function useInstead(system: System, id: string): string {
  const token = system.tokens[id]
  if (!token || madeForRole.test(token.description)) return ''
  const own = tailwindsOwn.exec(token.description)?.[1]
  return Object.entries(system.tokens).flatMap(([name, other]) => {
    const made = madeForRole.exec(other.description)
    if (!made || name === id || made[1] !== own && other.value !== '{' + id + '}') return []
    const jobs = made[2].split(', ').map(use => use.replace(/\b\d+\b/g, '').trim().replace(/\s+/g, ' ').replace(/(fill|line|placeholder)$/, '$1s')).filter(Boolean)
    return jobs.length ? ['For ' + (jobs.length > 1 ? jobs.slice(0, -1).join(', ') + ' and ' + jobs.at(-1) : jobs[0]) + ', use ' + name + ' instead.'] : []
  }).join(' ')
}

export function hexColor(hex: string): z.infer<typeof color> {
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) throw new Error('Enter a six- or eight-digit hex color.')
  const parts = hex.slice(1).match(/.{2}/g)!.map(pair => parseInt(pair, 16) / 255)
  return { colorSpace: 'srgb', components: [parts[0], parts[1], parts[2]], ...(parts.length === 4 ? { alpha: parts[3] } : {}) }
}

/** A value as people read it; references stay as {name}. */
export function tokenValue(token: Token, mode?: string): string {
  return valueText(token.type, valueIn(token, mode), key => '{' + key + '}')
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

type Raw = { type: unknown; value: unknown; description: unknown; deprecated?: unknown; extensions?: unknown }
type Group = z.infer<typeof groupSchema>
type Unread = z.infer<typeof unreadSchema>
/** Values kept as written for a whole token: the unread entries that aren't a token's kept modes (D091 edge) */
export const keptWhole = (system: Pick<System, 'tokens' | 'unread'>): Record<string, Unread> => Object.fromEntries(Object.entries(system.unread ?? {}).filter(([id]) => !Object.hasOwn(system.tokens, id)))
/** A token's modes kept as written, with their reason: an unread entry under the token's own id holds them */
export const keptModesOf = (system: Pick<System, 'tokens' | 'unread'>, id: string) => Object.hasOwn(system.tokens, id) && system.unread && Object.hasOwn(system.unread, id) ? system.unread[id] : undefined
// $deprecated and $extensions, when the source has them in a usable shape
const flags = (node: { deprecated?: unknown; extensions?: unknown }) => ({
  ...(typeof node.deprecated === 'boolean' || typeof node.deprecated === 'string' ? { deprecated: node.deprecated } : {}),
  ...(isObject(node.extensions) ? { extensions: node.extensions } : {})
})

// Flattens a DTCG token tree into dot-path keys, keeping inherited $type.
/** `root` is the document a value's JSON pointers read from ($ref, DTCG 2025.10): the file itself, or a resolver's sources together */
function collect(input: unknown, issues: string[], label = '', groups?: Map<string, Group>, root: unknown = input) {
  const found = new Map<string, Raw>()
  if (!isObject(input)) { issues.push((label || 'The file') + ' isn’t a tokens file Declar can read.'); return found }
  function walk(node: Record<string, unknown>, path: string[], inherited: unknown) {
    const type = node.$type ?? inherited
    if (Object.hasOwn(node, '$value')) {
      const key = path.join('.')
      if (!id.safeParse(key).success || found.has(key)) issues.push((key || 'Root') + ' has an invalid or duplicate token name.')
      else {
        // A value with JSON pointers is read through them; the pointers are kept as its source form, written back on export
        let value = node.$value, extensions = node.$extensions
        if (hasRef(value)) {
          const read = resolvePointers(value, root)
          if ('value' in read) { extensions = { ...(isObject(extensions) ? extensions : {}), 'org.declar.source': { $value: node.$value, read: read.value } }; value = read.value }
          else issues.push(key + ': ' + read.error + '. It comes in as written.')
        }
        found.set(key, { type, value, description: node.$description, deprecated: node.$deprecated, extensions })
      }
      return
    }
    // A group's own words and flags (D072), kept by its path
    const key = path.join('.')
    if (groups && key && id.safeParse(key).success && (typeof node.$description === 'string' || '$deprecated' in node || isObject(node.$extensions))) {
      const group = { ...(typeof node.$description === 'string' ? { description: node.$description } : {}), ...flags({ deprecated: node.$deprecated, extensions: node.$extensions }) }
      if (Object.keys(group).length) groups.set(key, { ...groups.get(key), ...group })
    }
    if ('$extends' in node) issues.push((path.join('.') || 'Root') + ' uses unsupported group extension.')
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') && key !== '$root') continue
      if (isObject(child)) walk(child, key === '$root' ? path : [...path, key], type)
      else issues.push([...path, key].join('.') + ' is not a token or group.')
    }
  }
  walk(input, [], undefined)
  return found
}

// Turns hex strings into color objects, where the DTCG color module expects objects.
function normalize(type: unknown, value: unknown): unknown {
  if (typeof value === 'string' && value.startsWith('#') && type === 'color') {
    try { return hexColor(value.length === 4 ? '#' + [...value.slice(1)].map(c => c + c).join('') : value) } catch { return value }
  }
  if (type === 'color' || isAlias(value) || value === null || typeof value !== 'object') return value
  const nested: Record<string, string> = { border: 'color', shadow: 'color', gradient: 'color' }
  if (!(String(type) in nested)) return value
  const fix = (item: unknown) => isObject(item) && 'color' in item ? { ...item, color: normalize('color', item.color) } : item
  return Array.isArray(value) ? value.map(fix) : fix(value)
}

/**
 * Builds tokens from a first-mode tree and one tree per other mode.
 * A key that only appears in another mode must already exist in `existing`.
 */
// A value the token schema read whole: nothing in it was dropped (a shadow's extra `alpha`, say). Key order doesn't count.
const canon = (value: unknown): unknown => Array.isArray(value) ? value.map(canon) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])])) : value
const whole = (read: unknown, given: unknown) => JSON.stringify(canon(read)) === JSON.stringify(canon(given))
function build(base: Map<string, Raw>, perMode: Record<string, Map<string, Raw>>, existing: System['tokens'], modes: string[], issues: string[], unread: Map<string, Unread> = new Map()) {
  // A value Declar can't read comes in as written, with its other modes (D072: nothing is dropped)
  const keep = (key: string, entry: Raw, reason: string) => {
    const others = Object.fromEntries(Object.entries(perMode).filter(([, map]) => map.has(key)).map(([mode, map]) => [mode, map.get(key)!.value]))
    unread.set(key, { ...(entry.type !== undefined ? { type: entry.type } : {}), value: entry.value, ...(Object.keys(others).length ? { modes: others } : {}),
      ...(entry.description !== undefined ? { description: entry.description } : {}), ...flags(entry), reason })
  }
  function typeOf(key: string, trail = new Set<string>()): unknown {
    if (trail.has(key)) return undefined
    const entry = base.get(key) ?? Object.values(perMode).find(map => map.has(key))?.get(key)
    if (!entry) return Object.hasOwn(existing, key) ? existing[key].type : undefined
    if (entry.type || !isAlias(entry.value)) return entry.type
    trail.add(key)
    return typeOf(entry.value.slice(1, -1), trail)
  }
  const tokens = new Map<string, Token>()
  for (const [key, entry] of base) {
    const type = typeOf(key)
    const value = normalize(type, entry.value)
    const parsed = tokenSchema.safeParse({ type, value, ...(typeof entry.description === 'string' ? { description: entry.description } : {}), ...flags(entry) })
    if (parsed.success && whole(parsed.data.value, value)) tokens.set(key, parsed.data)
    else keep(key, entry, typeof type === 'string' && (tokenTypes as readonly string[]).includes(type) ? keptReasons.value : keptReasons.unread)
  }
  for (const [mode, map] of Object.entries(perMode)) {
    for (const [key, entry] of map) {
      if (unread.has(key) && !tokens.has(key)) continue
      const current = tokens.get(key) ?? (Object.hasOwn(existing, key) ? structuredClone(existing[key]) : undefined)
      if (!current) { if (!base.has(key)) issues.push(key + ' has a ' + mode + ' value but no ' + (modes[0] ?? 'base') + ' value.'); continue }
      const value = normalize(current.type, entry.value)
      const parsed = tokenSchema.safeParse({ ...current, value })
      if (!parsed.success || !whole(parsed.data.value, value)) {
        // Kept as written is per mode value (D091 edge): the token keeps the modes it reads; this one is kept as written under its id
        if (tokens.has(key)) {
          const part = unread.get(key)
          unread.set(key, { type: current.type, modes: { ...(part?.modes ?? {}), [mode]: entry.value }, reason: keptReasons.value })
        } else issues.push(key + ' has an unsupported ' + mode + ' value.')
        continue
      }
      tokens.set(key, { ...current, modes: { ...current.modes, [mode]: parsed.data.value } } as Token)
    }
  }
  return tokens
}

function check(tokens: Map<string, Token>, existing: System['tokens'], modes: string[], found: number, issues: string[], unread: Map<string, Unread> = new Map(), groups: Map<string, Group> = new Map()) {
  // An alias Declar can't follow (to a missing token, to a value kept as written, or in a loop) keeps its token as written too,
  // and so does every alias to that one: the import never aborts on it (D072)
  const live: System['tokens'] = { ...existing, ...Object.fromEntries(tokens) }
  const drop = (key: string, token: Token, reason: string) => {
    tokens.delete(key); delete live[key]
    unread.set(key, { type: token.type, value: token.value, ...(token.modes ? { modes: token.modes } : {}), ...(token.description ? { description: token.description } : {}), ...flags(token), reason })
  }
  const keepModes = (key: string, token: Token, bad: string[], reason: string) => {
    const modesLeft = Object.fromEntries(Object.entries(token.modes ?? {}).filter(([mode]) => !bad.includes(mode)))
    const { modes: _, ...rest } = token
    const next = { ...rest, ...(Object.keys(modesLeft).length ? { modes: modesLeft } : {}) } as Token
    tokens.set(key, next); live[key] = next
    unread.set(key, { type: token.type, modes: Object.fromEntries(bad.map(mode => [mode, token.modes![mode]])), reason })
  }
  const every = [undefined, ...modes.slice(1)]
  // First the aliases that name a token that isn't there, until none is left, so each says which one; then the loops
  for (let changed = true; changed;) {
    changed = false
    for (const [key, token] of tokens) {
      const missingIn = (mode?: string) => referencesIn(valueIn(token, mode)).find(target => !Object.hasOwn(live, target))
      const missing = every.map(missingIn).find(Boolean)
      if (!missing) continue
      // Kept as written is per mode value (D091 edge): a token whose own value reads keeps it; only the modes that don't are kept as written
      const bad = modes.slice(1).filter(mode => token.modes && Object.hasOwn(token.modes, mode) && missingIn(mode))
      if (!missingIn() && bad.length) { keepModes(key, token, bad, unread.has(missingIn(bad[0])!) ? keptReasons.kept : keptReasons.missing); changed = true; continue }
      drop(key, token, unread.has(missing) ? keptReasons.kept : keptReasons.missing); changed = true
    }
  }
  // Every token in a loop says so: find them all before any is kept aside
  const failing: [string, Token, string][] = []
  for (const [key, token] of tokens) for (const mode of every) {
    try { resolveToken(live, key, mode) } catch (error) { failing.push([key, token, (error as Error).message.endsWith(loops) ? keptReasons.loop : keptReasons.unread]); break }
  }
  for (const [key, token, reason] of failing) drop(key, token, reason)
  const combined = { ...existing, ...Object.fromEntries(tokens) }
  if (!found && !issues.length) issues.push('This file contains no tokens.')
  if (!issues.length) {
    try { validateSystem({ ...emptySystem(), ...(modes.length ? { modes } : {}), tokens: combined }) } catch (error) { issues.push(error instanceof z.ZodError ? 'A token has an unsupported value.' : (error as Error).message) }
  }
  return { tokens: Object.fromEntries(tokens), modes, issues: [...new Set(issues)], unread: Object.fromEntries(unread), groups: Object.fromEntries(groups) }
}

const isResolver = (input: unknown) => isObject(input) && Array.isArray(input.resolutionOrder)

/**
 * Reads a DTCG token file, or a DTCG resolver document with inline token sources.
 * A plain file imports into `mode` when given (the first mode when not).
 */
export function importTokens(input: unknown, existing: System['tokens'] = {}, options: { modes?: string[]; mode?: string } = {}) {
  const issues: string[] = []
  if (isResolver(input)) return importResolver(input as Record<string, unknown>, existing, options.modes ?? [], issues)
  const modes = options.modes ?? []
  const groups = new Map<string, Group>(), unread = new Map<string, Unread>()
  const found = collect(input, issues, '', groups)
  if (options.mode && !modes.includes(options.mode)) issues.push(options.mode + ' is not a mode of this system.')
  const other = options.mode && options.mode !== modes[0]
  const tokens = build(other ? new Map() : found, other ? { [options.mode!]: found } : {}, existing, modes, issues, unread)
  // The source's own order of its tokens (D072)
  return { ...check(tokens, existing, modes, found.size, issues, unread, groups), order: [...found.keys()] }
}

function importResolver(doc: Record<string, unknown>, existing: System['tokens'], current: string[], issues: string[]) {
  const sets = isObject(doc.sets) ? doc.sets : {}
  const modifiers = isObject(doc.modifiers) ? doc.modifiers : {}
  const base = new Map<string, Raw>()
  const perMode: Record<string, Map<string, Raw>> = {}
  const groups = new Map<string, Group>(), unread = new Map<string, Unread>()
  let modes = current
  const given: Record<string, string[]> = {}
  // Sources are inline token trees; a $ref to another file cannot be read from one dropped file.
  // A value's JSON pointers read from every set's sources and this context's, as one document
  const inline = (sources: unknown): unknown[] => (Array.isArray(sources) ? sources : []).flatMap(source => {
    if (!isObject(source)) return []
    const local = typeof source.$ref === 'string' ? /^#\/sets\/(.+)$/.exec(source.$ref) : null
    return local ? (isObject(sets[local[1]]) ? inline((sets[local[1]] as Record<string, unknown>).sources) : []) : typeof source.$ref === 'string' ? [] : [source]
  })
  const everySet = Object.values(sets).flatMap(set => isObject(set) ? inline(set.sources) : [])
  const read = (sources: unknown, into: Map<string, Raw>, label: string) => {
    const root = mergeDocuments([...everySet, ...inline(sources)])
    for (const source of Array.isArray(sources) ? sources : []) {
      if (isObject(source) && typeof source.$ref === 'string') {
        const local = /^#\/sets\/(.+)$/.exec(source.$ref)
        if (local && isObject(sets[local[1]])) read((sets[local[1]] as Record<string, unknown>).sources, into, label)
        else issues.push(label + ' points to ' + source.$ref + '. Export the tokens inline, or drop that file on its own.')
      } else for (const [key, raw] of collect(source, issues, label, groups, root)) into.set(key, raw)
    }
  }
  const settings: Record<string, z.infer<typeof settingSchema>> = {}
  const readSetting = (label: string, body: Record<string, unknown>) => {
    const names = isObject(body.contexts) ? Object.keys(body.contexts) : []
    if (!names.length) { issues.push(label + ' has no contexts.'); return }
    if (!settingName.safeParse(label).success || names.some(name => !settingName.safeParse(name).success)) { issues.push(label + ' is not a usable setting name.'); return }
    const first = typeof body.default === 'string' && names.includes(body.default) ? body.default : names[0]
    const media = isObject(body.$extensions) && isObject(body.$extensions[mediaKey]) ? body.$extensions[mediaKey] as Record<string, unknown> : {}
    const contexts: z.infer<typeof settingSchema>['contexts'] = {}
    for (const name of [first, ...names.filter(other => other !== first)]) {
      const found = new Map<string, Raw>()
      read((body.contexts as Record<string, unknown>)[name], found, label + ' ' + name)
      // The default context applies unless another is chosen: a token only it gives is a token of the system
      if (name === first) for (const [key, raw] of found) if (!base.has(key)) base.set(key, raw)
      contexts[name] = { values: Object.fromEntries([...found].map(([key, raw]) => [key, node(raw)])), ...(typeof media[name] === 'string' ? { media: media[name] as string } : {}) }
    }
    const extensions = isObject(body.$extensions) ? Object.fromEntries(Object.entries(body.$extensions).filter(([key]) => key !== mediaKey)) : {}
    settings[label] = { default: first, contexts, ...(typeof body.description === 'string' ? { description: body.description } : {}), ...(Object.keys(extensions).length ? { extensions } : {}) }
  }
  let modifierSeen = false
  for (const item of doc.resolutionOrder as unknown[]) {
    if (!isObject(item)) continue
    const ref = typeof item.$ref === 'string' ? /^#\/(sets|modifiers)\/(.+)$/.exec(item.$ref) : null
    const kind = ref ? ref[1] : item.type === 'modifier' ? 'modifiers' : 'sets'
    const body = ref ? (kind === 'sets' ? sets : modifiers)[ref[2]] : item
    const label = String(ref?.[2] ?? item.name ?? kind)
    if (!isObject(body)) { issues.push('The resolver lists ' + label + ' but does not define it.'); continue }
    if (kind === 'sets') { read(body.sources, base, label); continue }
    // The first modifier is the modes; any other is a setting (D075), its contexts kept as written
    if (modifierSeen) { readSetting(label, body); continue }
    modifierSeen = true
    const contexts = isObject(body.contexts) ? Object.keys(body.contexts) : []
    if (!contexts.length) { issues.push(label + ' has no contexts.'); continue }
    const first = typeof body.default === 'string' && contexts.includes(body.default) ? body.default : contexts[0]
    modes = [first, ...contexts.filter(name => name !== first)]
    for (const name of modes) {
      if (!modeName.safeParse(name).success) { issues.push(name + ' is not a usable mode name.'); continue }
      const sources = (body.contexts as Record<string, unknown>)[name]
      if (name === first) { const found = new Map<string, Raw>(); read(sources, found, name); given[name] = [...found.keys()]; for (const [key, raw] of found) base.set(key, raw) }
      else { read(sources, perMode[name] = new Map(), name); given[name] = [...perMode[name].keys()] }
    }
  }
  // A mode's value read through JSON pointers keeps its source form on the token, under that mode
  for (const [mode, map] of Object.entries(perMode)) for (const [key, raw] of map) {
    const src = isObject(raw.extensions) ? raw.extensions['org.declar.source'] : undefined
    const at = base.get(key)
    if (!isObject(src) || !at) continue
    const { 'org.declar.source': _, ...rest } = raw.extensions as Record<string, unknown>
    map.set(key, { ...raw, extensions: Object.keys(rest).length ? rest : undefined })
    const mine = isObject(at.extensions) && isObject(at.extensions['org.declar.source']) ? at.extensions['org.declar.source'] as Record<string, unknown> : {}
    base.set(key, { ...at, extensions: { ...(isObject(at.extensions) ? at.extensions : {}), 'org.declar.source': { ...mine, modes: { ...(isObject(mine.modes) ? mine.modes : {}), [mode]: { $value: src.$value, read: src.read } } } } })
  }
  const tokens = build(base, perMode, existing, modes, issues, unread)
  const order = [...new Set([...base.keys(), ...Object.values(perMode).flatMap(map => [...map.keys()])])]
  return { ...check(tokens, existing, modes, base.size + Object.values(perMode).reduce((sum, map) => sum + map.size, 0), issues, unread, groups), order, ...(Object.keys(settings).length ? { settings } : {}), ...(Object.keys(given).length ? { given } : {}) }
}
// Where a setting's context applies in CSS (Primer: `(pointer: coarse)`), kept on the modifier as Declar writes it back
const mediaKey = 'org.declar.media'
// A token's DTCG node as the source wrote it
const node = (raw: Raw) => ({ ...(raw.type !== undefined ? { $type: raw.type } : {}), $value: raw.value, ...(raw.description !== undefined ? { $description: raw.description } : {}),
  ...(raw.deprecated !== undefined ? { $deprecated: raw.deprecated } : {}), ...(raw.extensions !== undefined ? { $extensions: raw.extensions } : {}) })

/** What an import does to a system (design, bugs 1 to 3). One rule: it adds and updates, never deletes.
 *  - Modes only add: the system's modes stay, in their order, and the source's new ones follow. A token keeps its values in modes
 *    the source doesn't write; a token with no value in a mode is listed in `missing` (it uses the first mode's value there).
 *  - Same name, different value: the token is replaced. These lead the change and are listed in `replaced`.
 *  - Same name, different type: never replaced. It is left out and listed in `clashes`, for the person to decide.
 *  - Same name, same value: nothing to change. */
// Equal whatever the order of their keys
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
export type ImportPlan = { changes: Change[]; replaced: string[]; /** Tokens that only gain values for modes new to the system (newModes) */ moded: string[]; newModes: string[]; added: string[]; matching: number; clashes: { key: string; from: Token['type']; to: Token; }[]; missing: { key: string; mode: string }[] }
type Imported = { tokens: System['tokens']; modes?: string[]; unread?: System['unread']; groups?: System['groups']; order?: string[]; settings?: System['settings']
  /** A resolver's modes, each with the tokens its context gives: a token from a set outside the modes has one value by design, never a missing one */
  given?: Record<string, string[]> }
/** The order an import leaves (D072): the source's own into a system with no tokens yet; into one that keeps an order, the new
 *  ones after it. A system that has tokens in name order keeps name order. */
export function orderAfter(result: Imported, system: System) {
  if (!result.order?.length) return undefined
  const fresh = !Object.keys(system.tokens).length && !Object.keys(system.unread ?? {}).length
  if (fresh) return result.order
  if (!system.order) return undefined
  const known = new Set(system.order)
  return [...system.order, ...result.order.filter(id => !known.has(id))]
}
export function importPlan(result: Imported, system: System): ImportPlan {
  const current = modesOf(system)
  const incoming = result.modes ?? []
  const fresh = incoming.filter(mode => !current.includes(mode))
  const modes = current.length ? [...current, ...fresh] : incoming
  const modeChange: Change[] = modes.join('\n') !== current.join('\n') && modes.length ? [{ kind: 'modes', id: 'modes', value: modes }] : []
  const plan: ImportPlan = { changes: [], replaced: [], moded: [], newModes: current.length ? fresh : [], added: [], matching: 0, clashes: [], missing: [] }
  const replacing: Change[] = [], adding: Change[] = []
  const sets = new Map<string, Set<string>>()
  const givenIn = (mode: string) => sets.get(mode) ?? sets.set(mode, new Set(result.given?.[mode] ?? [])).get(mode)!
  for (const [id, token] of Object.entries(result.tokens)) {
    const before = Object.hasOwn(system.tokens, id) ? system.tokens[id] : undefined
    // Re-import merges, never loses (D072 PRD section 2): extensions by key, no type downgrade, a rounded value is the same value
    const incomingToken = before ? mergeToken(before, token) : token
    if (before && before.type !== incomingToken.type) { plan.clashes.push({ key: id, from: before.type, to: keepDescription(before, token) }); continue }
    // Values in modes the source doesn't write stay as they were
    const kept = before?.modes ? Object.fromEntries(Object.entries(before.modes).filter(([mode]) => !(incomingToken.modes && mode in incomingToken.modes))) : {}
    const value = (Object.keys(kept).length ? { ...incomingToken, modes: { ...kept, ...incomingToken.modes } } : incomingToken) as Token
    if (before && same(before, value)) { plan.matching++; continue }
    // Only metadata differs (a key the source carries): the change updates it, but the token isn't counted as replaced
    const how = before ? howChanged(before, value, modesOf(system)) : 'value'
    if (before && how === 'same') { plan.matching++; replacing.push({ kind: 'token', id, value }); continue }
    // Missing only where the token's own collection has the mode and gives it no value there (usability rerun 9e13670)
    const moded = result.given && Object.keys(result.given).some(mode => givenIn(mode).has(id))
    for (const mode of modes.slice(1)) {
      if (value.modes && mode in value.modes) continue
      if (result.given && incoming.includes(mode) && (!moded || givenIn(mode).has(id))) continue
      plan.missing.push({ key: id, mode })
    }
    ;(before ? replacing : adding).push({ kind: 'token', id, value })
    ;(!before ? plan.added : how === 'mode' ? plan.moded : plan.replaced).push(id)
  }
  // D072: values kept as written and the groups' own words come in too; nothing in the source is left out
  const kept: Change[] = [
    ...Object.entries(result.unread ?? {}).map(([id, value]) => [id, keepDescription(system.unread?.[id], value)] as const).filter(([id, value]) => !same(system.unread?.[id], value)).map(([id, value]) => ({ kind: 'unread' as const, id, value })),
    ...Object.entries(result.groups ?? {}).filter(([id, value]) => !same(system.groups?.[id], value)).map(([id, value]) => ({ kind: 'group' as const, id, value })),
    ...Object.entries(result.settings ?? {}).filter(([id, value]) => !same(system.settings?.[id], value)).map(([id, value]) => ({ kind: 'setting' as const, id, value }))]
  const order = orderAfter(result, system)
  const ordered: Change[] = order && order.join('\n') !== (system.order ?? []).join('\n') ? [{ kind: 'order', id: 'order', value: order }] : []
  plan.changes = [...modeChange, ...replacing, ...adding, ...kept, ...ordered]
  return plan
}

/** The changes that apply an import (importPlan): new modes, then the tokens it replaces, then the ones it adds. */
export function importChanges(result: Imported, system: System): Change[] {
  return importPlan(result, system).changes
}

type Entry = [string, unknown, unknown, unknown, { deprecated?: unknown; extensions?: unknown }?]
// A token tree. `groups` writes each group's own $description, $deprecated and $extensions (D072).
function tree(entries: Entry[], groups: System['groups'] = {}) {
  const root: Record<string, unknown> = Object.create(null)
  for (const [key, type, value, description, more] of entries) {
    let group = root
    for (const part of key.split('.')) group = (group[part] ??= Object.create(null)) as Record<string, unknown>
    group.$root = { ...(type !== undefined ? { $type: type } : {}), $value: value, ...(description ? { $description: description } : {}),
      ...(more?.deprecated !== undefined ? { $deprecated: more.deprecated } : {}), ...(more?.extensions !== undefined ? { $extensions: more.extensions } : {}) }
  }
  function simplify(group: Record<string, unknown>, path: string): Record<string, unknown> {
    if (Object.keys(group).length === 1 && isObject(group.$root)) return group.$root
    const own = path && Object.hasOwn(groups, path) ? groups[path] : undefined
    return { ...(own?.description !== undefined ? { $description: own.description } : {}), ...(own?.deprecated !== undefined ? { $deprecated: own.deprecated } : {}),
      ...(own?.extensions !== undefined ? { $extensions: own.extensions } : {}),
      ...Object.fromEntries(Object.entries(group).map(([key, value]) => [key, key === '$root' ? value : simplify(value as Record<string, unknown>, path ? path + '.' + key : key)])) }
  }
  return simplify(root, '')
}
/** Entries in the source's order (D072), then any the order doesn't name, by name. With no order, by name. */
export function inOrder<T extends [string, ...unknown[]]>(system: System, list: T[]): T[] {
  const at = new Map((system.order ?? []).map((id, index) => [id, index]))
  return [...list].sort(([a], [b]) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity) || a.localeCompare(b))
}
// Every entry of the system in a mode: its tokens, and the values it keeps as written (D072)
function entries(system: System, mode?: string, only?: (modes?: Record<string, unknown>) => boolean): Entry[] {
  const more = (item: { deprecated?: unknown; extensions?: unknown }) => ({ deprecated: item.deprecated, extensions: item.extensions })
  return inOrder(system, [
    // A token's mode kept as written (D091 edge) is written as written in that mode, in the token's own entry
    ...Object.entries(system.tokens).filter(([key, token]) => !only || only({ ...token.modes, ...keptModesOf(system, key)?.modes })).map(([key, token]): Entry => {
      const part = keptModesOf(system, key)?.modes
      return [key, token.type, mode && part && Object.hasOwn(part, mode) ? part[mode] : pointerForm(token, mode) ?? valueIn(token, mode), token.description, more(token)]
    }),
    ...Object.entries(keptWhole(system)).filter(([, item]) => !only || only(item.modes)).map(([key, item]): Entry => [key, item.type, mode && item.modes && Object.hasOwn(item.modes, mode) ? item.modes[mode] : item.value, item.description, more(item)])
  ])
}

/** A value read through JSON pointers, written back as its source wrote it ($ref form, org.declar.source) while the token
 *  still is the value it was read as (D096 follow-up) */
function pointerForm(token: Token, mode?: string) {
  const src = token.extensions?.['org.declar.source'] as { $value?: unknown; read?: unknown; modes?: Record<string, { $value?: unknown; read?: unknown }> } | undefined
  if (!src) return undefined
  const own = mode && token.modes && Object.hasOwn(token.modes, mode)
  const at = own ? src.modes?.[mode!] : src
  if (!at || !hasRef(at.$value) || !('read' in at)) return undefined
  return JSON.stringify(normalize(token.type, at.read)) === JSON.stringify(valueIn(token, mode)) ? at.$value : undefined
}

/** One plain DTCG file with every token's value in `mode` (the first mode when not given). */
export function writeDtcg(system: System, mode?: string) {
  return JSON.stringify(tree(entries(system, mode), system.groups), null, 2) + '\n'
}

// Token nodes by dot path, nested into a DTCG tree (a group's own token is its $root)
function nest(values: Record<string, Record<string, unknown>>) {
  // Prototype-free, so a path segment like __proto__ is only a key
  const root: Record<string, unknown> = Object.create(null)
  for (const [key, value] of Object.entries(values)) {
    let at = root
    for (const part of key.split('.')) at = (at[part] ??= Object.create(null)) as Record<string, unknown>
    at.$root = value
  }
  const simplify = (group: Record<string, unknown>): Record<string, unknown> => Object.keys(group).length === 1 && isObject(group.$root) ? group.$root
    : Object.fromEntries(Object.entries(group).map(([key, value]) => [key, key === '$root' ? value : simplify(value as Record<string, unknown>)]))
  return simplify(root)
}

/** One DTCG resolver document: the first mode as a set, the other modes as contexts of one "mode" modifier. */
export function writeResolver(system: System) {
  const modes = modesOf(system)
  const settings = Object.entries(system.settings ?? {})
  if (modes.length < 2 && !settings.length) return writeDtcg(system)
  // Each other mode's context overrides only the values it changes: type and value, no words or flags
  const contexts = Object.fromEntries(modes.map((mode, index) => [mode, index === 0 ? [] : [tree(entries(system, mode, values => !!values && Object.hasOwn(values, mode)).map(([key, type, value]): Entry => [key, type, value, '']))]]))
  return JSON.stringify({
    $schema: 'https://www.designtokens.org/schemas/2025.10/resolver.json',
    version: '2025.10',
    name: system.name,
    sets: { tokens: { sources: [tree(entries(system), system.groups)] } },
    modifiers: {
      ...(modes.length > 1 ? { mode: { contexts, default: modes[0] } } : {}),
      // Each setting as its source wrote it (D075), with where each context applies in CSS
      ...Object.fromEntries(settings.map(([name, setting]) => {
        const media = Object.fromEntries(Object.entries(setting.contexts).flatMap(([context, item]) => item.media !== undefined ? [[context, item.media]] : []))
        const extensions = { ...setting.extensions, ...(Object.keys(media).length ? { [mediaKey]: media } : {}) }
        return [name, { ...(setting.description !== undefined ? { description: setting.description } : {}), contexts: Object.fromEntries(Object.entries(setting.contexts).map(([context, item]) => [context, Object.keys(item.values).length ? [nest(item.values)] : []])),
          default: setting.default, ...(Object.keys(extensions).length ? { $extensions: extensions } : {}) }]
      }))
    },
    resolutionOrder: [{ $ref: '#/sets/tokens' }, ...(modes.length > 1 ? [{ $ref: '#/modifiers/mode' }] : []), ...settings.map(([name]) => ({ $ref: '#/modifiers/' + name }))]
  }, null, 2) + '\n'
}

/** A kept source string is written into CSS only as one plain value: nothing that could end the declaration or start a rule,
 *  no url(), comments or escapes, and balanced parentheses (a file is untrusted input) */
const keptFunctions = new Set(['', 'var', 'calc', 'min', 'max', 'clamp', 'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'cubic-bezier', 'steps', 'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient', 'linear'])
function safeValue(text: string) {
  if (text.length > 400 || /[;{}<>@\\\n\r`!]|url\(|\/\*/i.test(text)) return false
  // Only functions that compute a value: no image-set(), src(), element() or anything else that loads or paints
  for (const call of text.replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/([a-z-]*)\s*\(/gi)) if (!keptFunctions.has(call[1].toLowerCase())) return false
  // Quotes only as a font name's ("Segoe UI", 'Courier New'): every quote closes, and nothing else happens inside one
  let depth = 0, quote = ''
  for (const char of text) {
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") { quote = char; continue }
    depth += char === '(' ? 1 : char === ')' ? -1 : 0; if (depth < 0) return false
  }
  return depth === 0 && !quote
}

/** A CSS value; references become var(). */
export function cssValue(token: Token, mode?: string) {
  // A CSS value kept as the source wrote it (org.declar.source, D072 §2), while it still reads as the token's value
  const src = token.extensions?.['org.declar.source'] as { $value?: unknown; read?: unknown; modes?: Record<string, { $value?: unknown; read?: unknown }> } | undefined
  const entry = src && typeof src === 'object' ? (mode ? src.modes?.[mode] : src) : undefined
  if (entry && typeof entry.$value === 'string' && safeValue(entry.$value) && 'read' in entry && JSON.stringify(entry.read) === JSON.stringify(valueIn(token, mode))) return entry.$value
  return valueText(token.type, valueIn(token, mode), key => 'var(' + cssName(key) + ')', true)
}

/** A text style's parts as its source wrote them (org.declar.source), while the token still is the value they were read as */
export function sourceParts(token: Token, mode?: string) {
  const src = token.extensions?.['org.declar.source'] as { $value?: unknown; read?: unknown } | undefined
  if (!src || !src.$value || typeof src.$value !== 'object' || Array.isArray(src.$value) || !('read' in src) || JSON.stringify(src.read) !== JSON.stringify(valueIn(token, mode))) return
  const parts = Object.entries(src.$value as Record<string, unknown>).filter(([, value]) => typeof value === 'number' || (typeof value === 'string' && safeValue(value)))
  return Object.fromEntries(parts.map(([part, value]) => [part, String(value)])) as Record<string, string>
}

export function declarations(system: System, mode?: string, every = false) {
  // In the source's order where the system keeps one (D072), else by name
  return inOrder(system, Object.entries(system.tokens)).flatMap(([key, token]) => {
    if (mode && !every && !(token.modes && Object.hasOwn(token.modes, mode))) return []
    const lines = [cssName(key) + ': ' + cssValue(token, mode)]
    const value = valueIn(token, mode)
    // A text style read from its parts (Fluent's typographyStyles, D097) writes those parts back as the source wrote them:
    // line height as var(--lineHeightBase300), and no letter spacing the source didn't have (PRD section 2)
    const parts = token.type === 'typography' ? sourceParts(token, mode) : undefined
    if (parts) for (const [suffix, , part] of typographyParts) { if (part in parts) lines.push(cssName(key) + '-' + suffix + ': ' + parts[part]) }
    else if (token.type === 'typography') for (const [suffix, type, part] of typographyParts) {
      lines.push(cssName(key) + '-' + suffix + ': ' + (isAlias(value) ? 'var(' + cssName(value.slice(1, -1)) + '-' + suffix + ')' : valueText(type, (value as Record<string, unknown>)[part], target => 'var(' + cssName(target) + ')', true)))
    }
    return lines
  })
}

const block = (selector: string, lines: string[], indent = '') => indent + selector + ' {\n' + lines.map(line => indent + '  ' + line + ';').join('\n') + '\n' + indent + '}\n'

/**
 * CSS variables: the first mode on :root, each other mode on [data-theme="<mode>"].
 * A mode named Dark also applies when the page follows the system setting and it is dark.
 */
export function writeCss(system: System, only?: string) {
  // One mode alone (Export): every token on :root with that mode's value
  if (only) return fontImports(system) + block(':root', declarations(system, modesOf(system)[0] === only ? undefined : only, true)) + settingBlocks(system)
  let css = fontImports(system) + block(':root', declarations(system))
  for (const mode of modesOf(system).slice(1)) {
    const lines = declarations(system, mode)
    if (!lines.length) continue
    css += '\n' + block('[data-theme="' + modeSlug(mode) + '"]', lines)
    if (modeSlug(mode) === 'dark') css += '\n@media (prefers-color-scheme: dark) {\n' + block(':root:not([data-theme]), [data-theme="system"]', lines, '  ') + '}\n'
  }
  return css + settingBlocks(system)
}
// A font family picked from Google Fonts or Fontshare (its $extensions org.declar.font) is loaded by the exported CSS, first,
// as @import must be (build questions 16 Dec 20:50 answer): Google's css2 API and Fontshare's v2 css API
function fontImports(system: System) {
  const lines = new Set<string>()
  for (const token of Object.values(system.tokens)) {
    const source = (token.extensions?.['org.declar.font'] as { source?: string } | undefined)?.source
    if (token.type !== 'fontFamily' || (source !== 'google' && source !== 'fontshare')) continue
    for (const value of [token.value, ...Object.values(token.modes ?? {})]) {
      const name = [value as string | string[]].flat()[0]
      if (typeof name !== 'string' || /^\{/.test(name)) continue
      lines.add(source === 'google' ? '@import url("https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + '&display=swap");'
        : '@import url("https://api.fontshare.com/v2/css?f[]=' + name.toLowerCase().replace(/\s+/g, '-') + '@400&display=swap");')
    }
  }
  return lines.size ? [...lines].join('\n') + '\n\n' : ''
}
// Each setting's context where its source applies it (D075; Primer: `@media (pointer: coarse)`), with the values it gives
function settingBlocks(system: System) {
  return Object.values(system.settings ?? {}).flatMap(setting => Object.values(setting.contexts)).filter(context => context.media && Object.keys(context.values).length).map(context => {
    // Only values that read as their type are written, as for tokens; a value kept as written stays in the resolver export
    const lines = inOrder(system, Object.entries(context.values)).flatMap(([key, item]) => {
      const parsed = tokenSchema.safeParse({ type: item.$type ?? system.tokens[key]?.type, value: item.$value })
      return parsed.success ? [cssName(key) + ': ' + valueText(parsed.data.type, parsed.data.value, target => 'var(' + cssName(target) + ')', true)] : []
    })
    return '\n@media ' + context.media + ' {\n' + block(':root', lines, '  ') + '}\n'
  }).join('')
}

export function writeDesign(system: System) {
  const groups = [['Colors', ['color', 'gradient']], ['Typography', ['fontFamily', 'fontWeight', 'typography']], ['Layout', ['dimension', 'number']], ['Borders and shadows', ['border', 'strokeStyle', 'shadow']], ['Motion', ['duration', 'cubicBezier', 'transition']]] as const
  const others = modesOf(system).slice(1)
  const tokenSections = groups.map(([heading, types]) => {
    const lines = Object.entries(system.tokens).filter(([, token]) => (types as readonly string[]).includes(token.type)).map(([key, token]) => '- `' + key + '` — ' + tokenValue(token) + others.filter(mode => token.modes && Object.hasOwn(token.modes, mode)).map(mode => ' (' + mode + ': ' + tokenValue(token, mode) + ')').join('') + [token.description, useInstead(system, key)].filter(Boolean).map((text, i) => (i ? ' ' : '. ') + text).join(''))
    return lines.length ? '## ' + heading + '\n\n' + lines.join('\n') : ''
  })
  const fields = [
    ['colors', 'color', (key: string) => tokenValue(resolveToken(system.tokens, key))],
    ['typography', 'fontFamily', (key: string) => ({ fontFamily: tokenValue(resolveToken(system.tokens, key)) })],
    ['spacing', 'dimension', (key: string) => tokenValue(resolveToken(system.tokens, key))]
  ] as const
  const yaml = fields.flatMap(([name, type, convert]) => {
    const entries = Object.entries(system.tokens).filter(([, token]) => token.type === type)
    return entries.length ? [name + ':', ...entries.map(([key]) => '  ' + JSON.stringify(cssName(key).slice(2)) + ': ' + JSON.stringify(convert(key)))] : []
  })
  const frontMatter = ['---', 'version: alpha', 'name: ' + JSON.stringify(system.name), 'description: ' + JSON.stringify(system.description), ...yaml, '---'].join('\n')
  const components = Object.values(system.components).map(item => '### ' + item.name + '\n\n' + item.description + (item.source ? '\n\nImport from `' + item.source + '`.' : '') + (item.story ? '\n\n[Storybook](' + item.story + ')' : '') + (item.example ? '\n\n' + item.example : ''))
  const guidelines = Object.values(system.guidelines).map(item => '### ' + item.name + '\n\n' + item.body)
  return [frontMatter, '# ' + system.name, '## Overview\n\n' + system.description, ...tokenSections, components.length ? '## Components\n\n' + components.join('\n\n') : '', guidelines.length ? "## Do’s and Don’ts\n\n" + guidelines.join('\n\n') : ''].filter(Boolean).join('\n\n') + '\n'
}

export const exportSystem = { json: (system: System) => writeDtcg(system), resolver: writeResolver, css: writeCss, md: writeDesign } as const
export type ExportFormat = keyof typeof exportSystem

/** A references draft as Declar stores it (usability rerun b1-02fd62c):
 *  - a value the same in every mode is stored once, with no mode copies, as every other import stores it (gray.0, not
 *    "#ffffff | Dark #ffffff");
 *  - each value keeps where it came from in $extensions["org.declar.reference"], read from the description the agent gives it
 *    ("<host> · <source> · <day>", or "Declar default"): { from, source, read } for a reference the draft was given, or
 *    { from: null } for Declar's default. A description naming a reference the draft wasn't given stores nothing. */
export const referenceKey = 'org.declar.reference'
export type ReferenceSource = ({ from: string; source?: string; read?: string; theme?: string } | { from: null }) & { modes?: Record<string, ReferenceSource> }
/** What Declar read from one reference: each color with the variable or element it came from, and the theme its rule is in */
export type ReferenceColors = { url?: string; name?: string; read?: string; colors?: { hex: string; source?: string; theme?: string }[]; palette?: { hex: string }[]; variables?: Record<string, string>; themes?: Record<string, string> }
/** A references draft, tidied each time the agent drafts or revises it (b1-rerun-02fd62c, b1-recheck-96dfbe0, b1-redo-return):
 *  a value the same in every mode is stored once, and each value's source is worked out again, per mode, from what Declar read:
 *  the reference whose color it is (in that mode's theme first), or Declar's default when no reference has it. The agent's
 *  description "<host> · <source> · <day>" is used only for a value Declar can't place (one with no color in it). */
const hex6 = (hex: string) => '#' + (hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1)).toLowerCase()
export function tidyDraft(changes: Change[], references: string[], facts: ReferenceColors[] = []): Change[] {
  const drafted = new Map(changes.flatMap(change => change.kind === 'token' && change.value ? [[change.id, change.value as Token] as const] : []))
  const hexIn = (value: unknown, mode: string | undefined, seen = new Set<string>()): string | undefined => {
    if (typeof value === 'string' && isAlias(value)) {
      const key = value.slice(1, -1), target = drafted.get(key)
      if (!target || seen.has(key)) return undefined
      seen.add(key)
      return hexIn(mode && target.modes?.[mode] !== undefined ? target.modes[mode] : target.value, mode, seen)
    }
    const parsed = color.safeParse(value)
    if (!parsed.success) return undefined
    const components = parsed.data.components
    if (parsed.data.colorSpace !== 'srgb' || components.some(c => typeof c !== 'number')) return undefined
    return '#' + (components as number[]).map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
  }
  const sourceOf = (hex: string, mode: string | undefined, fallback?: ReferenceSource): ReferenceSource => {
    const theme = (mode ?? '').toLowerCase()
    // The variables a site declares count too (Linear's --color-bg-primary is its Dark canvas), each in the theme it is declared for
    const declared = (fact: ReferenceColors) => Object.entries(fact.variables ?? {}).flatMap(([name, value]) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? [{ hex: hex6(value.trim()), source: name, theme: fact.themes?.[name] }] : [])
    const found = facts.flatMap(fact => [...(fact.colors ?? []), ...(fact.palette ?? []) as { hex: string; source?: string; theme?: string }[], ...declared(fact)].filter(item => item.hex.toLowerCase() === hex).map(item => ({ fact, item })))
    const best = found.find(({ item }) => theme && item.theme === theme) ?? found.find(({ item }) => !item.theme || item.theme === theme) ?? found[0]
    if (!best) return fallback ?? { from: null }
    const name = best.fact.url ? best.fact.url.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') : best.fact.name ?? ''
    const known = references.find(reference => reference.toLowerCase() === name.toLowerCase() || reference.toLowerCase().split('/')[0] === name.toLowerCase().split('/')[0]) ?? name
    return { from: known, ...(best.item.source ? { source: best.item.source } : {}), ...(best.fact.read ? { read: best.fact.read } : {}), ...(best.item.theme ? { theme: best.item.theme } : {}) }
  }
  return changes.map(change => {
    if (change.kind !== 'token' || !change.value) return change
    let token = change.value as Token
    if (token.modes && Object.values(token.modes).every(value => JSON.stringify(value) === JSON.stringify(token.value))) {
      const { modes: _modes, ...rest } = token
      token = rest as Token
    }
    const first = hexIn(token.value, undefined)
    const described = referenceOf(token.description, references)
    // A measured picture's colors are rarely matched exactly: the agent's own description stands for a value Declar can't find
    let source: ReferenceSource | undefined = first && facts.length ? sourceOf(first, undefined, described) : described
    if (source && token.modes && facts.length) {
      const modes: Record<string, ReferenceSource> = {}
      for (const [mode, value] of Object.entries(token.modes)) { const hex = hexIn(value, mode); if (hex) modes[mode] = sourceOf(hex, mode) }
      if (Object.keys(modes).length) source = { ...source, modes }
    }
    const { [referenceKey]: _old, ...extensions } = (token.extensions ?? {}) as Record<string, unknown>
    token = { ...token, extensions: source ? { ...extensions, [referenceKey]: source } : extensions } as Token
    if (!Object.keys(token.extensions ?? {}).length) { const { extensions: _e, ...rest } = token; token = rest as Token }
    return { ...change, value: token }
  })
}
function referenceOf(description: unknown, references: string[]): ReferenceSource | undefined {
  if (typeof description !== 'string') return undefined
  const text = description.trim()
  if (/^declar(’s|'s)? default\.?$/i.test(text)) return { from: null }
  const [from, source, read] = text.split(' · ').map(part => part.trim())
  if (!from) return undefined
  const host = (value: string) => value.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '')
  const known = references.find(reference => host(reference) === host(from) || host(reference).split('/')[0] === host(from))
  if (!known) return undefined
  return { from: known, ...(source ? { source } : {}), ...(read && /^\d{4}-\d{2}-\d{2}$/.test(read) ? { read } : {}) }
}
/** What a draft row says under its name (D079, sc-references-draft-color): "From vercel.com", or
 *  "No reference had one · Declar’s default"; a mode whose value came from elsewhere adds it ("· Dark from linear.app") */
export function referenceLine(token: Pick<Token, 'extensions'>) {
  const source = (token.extensions as Record<string, unknown> | undefined)?.[referenceKey] as ReferenceSource | undefined
  if (!source || typeof source !== 'object') return undefined
  const from = (item: ReferenceSource) => item.from === null ? 'Declar’s default' : typeof item.from === 'string' ? item.from : undefined
  const head = source.from === null ? 'No reference had one · Declar’s default' : typeof source.from === 'string' ? 'From ' + source.from : undefined
  if (!head) return undefined
  const others = Object.entries(source.modes ?? {}).filter(([, item]) => from(item) && from(item) !== from(source)).map(([mode, item]) => mode + ' from ' + from(item))
  return [head, ...others].join(' · ')
}

/** A project card's four swatches (sc-projects): the primary action, ink, muted ink and a quiet surface, else its first four colors */
export function cardColors(system: System) {
  const roles = ['action.primary', 'ink.primary', 'ink.muted', 'surface.quiet']
  const colors = Object.entries(system.tokens).filter(([, token]) => token.type === 'color')
  const pick = roles.map(role => colors.find(([key]) => key === role)).filter(Boolean) as typeof colors
  return (pick.length === 4 ? pick : colors.slice(0, 4)).map(([key]) => { try { return cssValue(resolveToken(system.tokens, key) as Token) } catch { return '' } }).filter(Boolean)
}
