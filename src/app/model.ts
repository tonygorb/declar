// What the pages read from a system: which tokens belong to which area, counts, versions, and the values the specimens draw.
import { shortPath } from '../../shared/platform.ts'
import type { Missed } from '../../shared/css-writeback.ts'
import { applyChanges, cssValue, inOrder, type Proposal, modesOf, resolveToken, valueIn, type System, type Token, keptWhole } from '../../shared/system.ts'
import { valueText } from '../../shared/tokens.ts'
import { versionOf, type ChatMessage, type Workspace } from '../../shared/workspace.ts'
import type { Area } from './route.ts'
import { systemAt } from '../../shared/changes.ts'
import { areaOf as sharedAreaOf } from '../../shared/check.ts'

type Entry = [string, Token]
// A token's area. The areas the design draws (D039, D053): Color, Typography, Spacing, Radius and borders, Elevation, Motion.
/** The area a token is in: shared/check.ts areaOf, the one rule (PRD d072 section 3); Other is no drawn area */
export function areaOf(key: string, token: Token): Area | undefined {
  return areaIds[sharedAreaOf(key, token)]
}
const areaIds: Record<ReturnType<typeof sharedAreaOf>, Area | undefined> = { Color: 'color', Typography: 'typography', Spacing: 'spacing', 'Radius and borders': 'radius', Elevation: 'elevation', Motion: 'motion', Layout: 'layout', 'Z-index': 'z-index', Opacity: 'opacity', Contrast: undefined, Other: undefined, Components: 'components' }
// A value kept as written (D072) sits in its own group, in the area that group's other tokens are in; a group no area takes is Other.
// The nearest enclosing group with tokens decides, by the area most of them are in.
export type Kept = NonNullable<System['unread']>[string]
export function keptArea(system: System, key: string): Area {
  // Its own type first where that names an area: a kept shadow is Elevation even in a group of colors (Primer's avatar.shadow,
  // button.*.shadow.selected), so a color count is only colors (D072 PRD: 1,205)
  const own = system.unread?.[key]
  const typed = own ? areaOf(key, { type: own.type, value: own.value } as Token) : undefined
  if (typed) return typed
  // A kept value named by a Layout, Z-index or Opacity word goes there whatever its type (PRD d072 area rule, 17 Dec 11:50:
  // Primer's viewportRange.* are Layout)
  const named = areaOf(key, { type: 'dimension', value: '' } as Token)
  if (named === 'layout' || named === 'z-index' || named === 'opacity') return named
  // A font family or weight a Figma file writes as text
  if (own?.type === 'string' && named === 'typography') return named
  const parts = key.split('.')
  for (let n = parts.length - 1; n > 0; n--) {
    const prefix = parts.slice(0, n).join('.') + '.'
    const tally = new Map<Area, number>()
    for (const [id, token] of Object.entries(system.tokens)) {
      if (!id.startsWith(prefix)) continue
      const area = areaOf(id, token) ?? 'other'
      if (area) tally.set(area, (tally.get(area) ?? 0) + 1)
    }
    if (tally.size) return [...tally].sort((a, b) => b[1] - a[1])[0][0]
  }
  return 'other'
}
export function keptIn(system: System, area: Area): [string, Kept][] {
  return Object.entries(keptWhole(system)).filter(([key]) => keptArea(system, key) === area)
}
/** A kept value as its source wrote it */
export const keptText = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value)
export function tokensIn(system: System, area: Area): Entry[] {
  // A token no area takes (Primer's control sizes) is under Other, so every token is on some page
  const list = Object.entries(system.tokens).filter(([key, token]) => (areaOf(key, token) ?? 'other') === area)
  // In the source's order where the system keeps one (D072)
  return system.order ? inOrder(system, list) : list
}
/** The system's totals once a change is applied, as the area pages count them (values kept as written included): what
 *  "Applying makes this version 2: 15 colors" and the import's totals cards state in sc-adopt-proposal-ready (15 = 9 there
 *  + 6 new), never only the tokens the change touches (usability recheck-02fd62c) */
export function totalsAfter(system: System, proposal: Proposal, proposals: Proposal[]) {
  let after = system
  // Applied, it keeps the totals of its own version, whatever came after it
  try { after = proposal.status === 'pending' ? applyChanges(system, proposal.changes) : systemAt(system, proposals, proposal, true) } catch { /* a change that no longer applies: the system as it is */ }
  const all = (area: Area) => tokensIn(after, area).length + keptIn(after, area).length
  return { colors: all('color'), typography: all('typography'), radius: all('radius') }
}
// ---------- A second setting (D075: Primer's pointer, a Brand), drawn in sc-library-pointer
export type Varies = { name: string; contexts: string[]; at: (key: string, context: string) => unknown }
const upperFirst = (text: string) => text ? text[0].toUpperCase() + text.slice(1) : text
/** The setting the given tokens vary by, if any: its contexts (the default first) and each token's value in a context
 *  (undefined where the context gives it no other value). */
export function variesBy(system: System, keys: string[]): Varies | undefined {
  for (const [name, setting] of Object.entries(system.settings ?? {})) {
    const others = Object.keys(setting.contexts).filter(context => context !== setting.default)
    const at = (key: string, context: string) => {
      const own = system.tokens[key]?.value ?? system.unread?.[key]?.value
      if (context === setting.default) return own
      const given = setting.contexts[context]?.values[key]
      return given && JSON.stringify(given.$value) !== JSON.stringify(own) ? given.$value : undefined
    }
    if (keys.some(key => others.some(context => at(key, context) !== undefined))) return { name, contexts: [setting.default, ...others], at }
  }
  return undefined
}
export const settingLabel = (context: string) => upperFirst(context)
/** "Pointer: Fine and Coarse", for the page line of an area whose tokens vary by a setting */
export function settingLine(varies?: Varies) {
  if (!varies) return ''
  const names = varies.contexts.map(settingLabel)
  return upperFirst(varies.name) + ': ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0])
}
/** What a context shows for a token that doesn't vary: "Same for both" with two contexts, else "Same as <default>" */
export const sameText = (varies: Varies) => varies.contexts.length === 2 ? 'Same for both' : 'Same as ' + settingLabel(varies.contexts[0])

export function counts(workspace: Workspace): Partial<Record<Area, number>> {
  const { system } = workspace
  const pending = workspace.proposals.filter(item => item.status === 'pending').length
  // Values kept as written count in their area like any token (D072)
  const all = (area: Area) => tokensIn(system, area).length + keptIn(system, area).length
  return {
    changes: pending || undefined, color: all('color'), typography: all('typography'),
    spacing: all('spacing'), radius: all('radius'),
    elevation: all('elevation'), motion: all('motion'), layout: all('layout'), 'z-index': all('z-index'), opacity: all('opacity'), other: all('other') || undefined,
    components: Object.keys(system.components).length, guidelines: Object.keys(system.guidelines).length
  }
}
// Version 1 is the file as it was first written; every applied change makes the next version.
// A change applied to a repo with no system file yet (Import from code, a Library duplicate, a references draft) writes version 1 itself.
export const version = (workspace: Workspace) => versionOf(workspace.proposals)

export const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
export function modesLine(system: System) {
  const modes = modesOf(system)
  // Many themes read as the first and a count (library-applied: "Light and 13 more themes")
  if (modes.length > 4) return modes[0] + ' and ' + (modes.length - 1) + ' more themes'
  return modes.length > 1 ? modes.slice(0, -1).join(', ') + ' and ' + modes[modes.length - 1] : ''
}
// The facts line under a project's title (system.DESC): version, branch, modes, pending changes. Never an explanation.
// example: the browser demo's Declar Starter (sc-demo-overview), "Example" where a repo shows its version and branch
export function factsLine(workspace: Workspace, example = false) {
  const pending = workspace.proposals.filter(item => item.status === 'pending').length
  return [...(example ? ['Example'] : [workspace.initialized ? 'Version ' + version(workspace) : 'No version yet', workspace.repo.branch]), modesLine(workspace.system), pending ? plural(pending, 'pending change') : ''].filter(Boolean).join(' · ')
}

export function css(system: System, key: string, mode?: string) {
  try { return cssValue(resolveToken(system.tokens, key, mode) as Token) } catch { return '' }
}
export { cssFlat } from '../../shared/changes.ts'
export function px(system: System, key: string): number | undefined {
  try {
    const value = resolveToken(system.tokens, key).value as { value: number; unit: string } | number
    if (typeof value === 'number') return value
    return value.unit === 'rem' ? value.value * 16 : value.value
  } catch { return undefined }
}
// The system's own font, for its type specimen (the first fontFamily, or a typography token's family)
export function fontOf(system: System) {
  // A sans family first, kept values too (Primer keeps its Mona Sans stack as written; its only token is the monospace stack), as
  // the Library index picks it. A family written as one comma list (Primer's "ui-monospace, SFMono-Regular, ...") is a CSS stack
  const families = [...Object.entries(system.tokens), ...Object.entries(keptWhole(system))].filter(([, item]) => item.type === 'fontFamily')
  const sans = families.find(([key]) => /sans/i.test(key)) ?? families[0]
  if (sans) {
    const [key, item] = sans
    if (typeof item.value === 'string' && !item.value.startsWith('{')) return item.value
    if (Object.hasOwn(system.tokens, key)) return css(system, key)
  }
  for (const [key, token] of Object.entries(system.tokens)) {
    if (token.type === 'fontFamily') return css(system, key)
    if (token.type === 'typography') { const family = (token.value as { fontFamily?: unknown }).fontFamily; if (typeof family === 'string' && !family.startsWith('{')) return family; if (Array.isArray(family)) return family.join(', ') }
  }
  return undefined
}
export const roleColor = (system: System, role: string, fallback: string) => system.tokens[role]?.type === 'color' ? css(system, role) || fallback : fallback

/** The home folder as ~, as Declar shows paths. */
export const home = shortPath
/** A system with nothing in it yet and nothing waiting (Start blank, D056). */
export const isBlank = (workspace: Workspace) => workspace.initialized && !Object.keys(workspace.system.tokens).length && !Object.keys(workspace.system.components).length
  && !Object.keys(workspace.system.guidelines).length && !workspace.proposals.some(p => p.status === 'pending')
/** The agent that runs inside Declar is called Declar (the person picks Claude Code or Codex to run it); other authors keep their
 *  names. An outside agent's draft says so in its origin and keeps the agent's own name, also when that agent is Claude Code or
 *  Codex (sc-agent-draft: "from Claude Code"). */
export const authorName = (item: Pick<Proposal, 'author' | 'origin'>) => item.origin?.kind === 'agent' ? item.origin.agent
  : item.origin?.kind === 'color-roles' && item.origin.agent ? item.origin.agent
  : item.author === 'Claude Code' || item.author === 'Codex' ? 'Declar' : item.author

/** Next steps show only under Declar's latest reply, and go as soon as the person sends anything (D066 item 6, as in
 * Claude.ai and ChatGPT): not under an older reply, not once a later message exists, not while an answer runs. */
export function showsNext(messages: { role: string }[], index: number, running: boolean) {
  return !running && messages[index]?.role === 'assistant' && index === messages.length - 1
}

/** D068 (card 13 Dec 00:57): an agent picked from the menu that Send opened sends the message, if that agent is ready.
 *  A pick made any other way, or a menu closed without a pick, sends nothing. */
export const sendsOnPick = (askedBySend: boolean, state?: { state: string }) => askedBySend && state?.state === 'ready'

/** One CSS edit as the change table reads it (design spacing-change: Line, Rule, Sets, Now, After): the rules it touches, the
 *  properties whose value it changes, and each value before and after. Lines that aren't plain declarations give no cells. */
export const NOT_SET = 'Not set', REMOVED = 'Removed'
/** A line of markup whose classes changed: only the classes that differ, not the whole line twice. Undefined when more than that changed */
export function classEditCells(edit: { before: string; after: string }) {
  const words = (text: string) => text.split(/[\s"'`{}]+/).filter(Boolean), was = words(edit.before), now = words(edit.after)
  if (was.length !== now.length) return undefined
  const at = was.flatMap((word, i) => word === now[i] ? [] : [i])
  return at.length && at.every(i => /^[!-]?[\w@:[\]()/%.#,&>*=!-]+$/.test(was[i]) && was[i].includes('-') && now[i].includes('-')) ? { rule: '', sets: '', now: at.map(i => was[i]), after: at.map(i => now[i]) } : undefined
}
export function cssEditCells(edit: { before: string; after: string }) {
  const decls = (text: string, selector = '') => {
    const out = new Map<string, { selector: string; value: string }>()
    for (const line of text.split('\n')) {
      const brace = line.indexOf('{')
      const sel = brace >= 0 ? line.slice(0, brace).trim() : selector
      if (brace >= 0) selector = sel
      const body = (brace >= 0 ? line.slice(brace + 1) : line).replace(/\}\s*$/, '')
      for (const part of body.split(';')) {
        const m = /^\s*(--[\w-]+|[a-z-]+)\s*:\s*(.+?)\s*$/i.exec(part)
        if (m) out.set(sel + '\u0000' + m[1], { selector: sel, value: m[2] })
      }
    }
    return out
  }
  const was = decls(edit.before), now = decls(edit.after)
  const keys = [...new Set([...was.keys(), ...now.keys()])].filter(key => was.get(key)?.value !== now.get(key)?.value)
  if (!keys.length) return classEditCells(edit)
  const prop = (key: string) => key.split('\u0000')[1]
  return {
    rule: [...new Set(keys.map(key => (was.get(key) ?? now.get(key))!.selector).filter(Boolean))].join(', '),
    sets: keys.map(prop).join(', '),
    // An empty side says so in place of the value (design questions, sc-change, 13 Dec); the page shows it in ink-3
    now: keys.map(key => was.get(key)?.value ?? NOT_SET),
    after: keys.map(key => now.get(key)?.value ?? REMOVED)
  }
}

/** How a run in the conversation ended, for the page to decide whether it follows (D069). */
/** redo: the run redid a rejected screen (sc-review-redo); the page stays on that screen, where its draft is reviewed */
export type RunEnd = { repo: string; thread: string; drafted: string[]; stopped?: boolean; error?: string; redo?: string }
/** A run's length as the app writes it: "41s", "1m 48s" (sc-review-redo); an hour or more as Settings' usage writes it, "5h 6m" */
export const duration = (seconds: number) => seconds < 60 ? seconds + 's' : seconds < 3600 ? Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
  : Math.floor(seconds / 3600) + 'h ' + Math.round((seconds % 3600) / 60) + 'm'
/** D069, The page and Declar's work: when a run you sent in this conversation ends having drafted a change, and you didn't
 *  move the page while it worked, the page opens that change, once. It stays where it is when you moved the page (changed
 *  area, opened the editor, typed in search) or a dialog is open, when the run only revised a draft that was already
 *  there, when it stopped or failed, when another conversation or project finished, and on a phone, where Conversation
 *  and Page are two tabs. Several changes: the first. Returns the change to open, or nothing. */
export function followTo(end: RunEnd, now: { repo?: string; thread?: string; before: string[]; touched: boolean; dialog: boolean; compact: boolean; on?: string }) {
  if (end.redo || end.stopped || end.error || now.touched || now.dialog || now.compact) return undefined
  if (!end.repo || end.repo !== now.repo || !end.thread || end.thread !== now.thread) return undefined
  const first = end.drafted.find(id => !now.before.includes(id))
  return first && first !== now.on ? first : undefined
}

/** A new conversation's first turn (D086, sc-new-conversation): one Declar line of the project's real state and up to three
 *  next steps, the first filled. Pending changes ("Review <title>"), then findings (their fix label), then "Check the system";
 *  a system no app uses yet ends with "Connect to an app". Before the first version only the waiting changes can be acted on
 *  (`first`, sc-first-agent-draft). Local: no agent call, and it goes once you send. */
export function opener(input: { name: string; version: number; pending: { id: string; title: string }[]; findings: { id: string; label: string }[]; noApp: boolean; first?: boolean }): ChatMessage {
  const steps = [
    ...input.pending.map(item => ({ icon: 'circle-dashed', label: 'Review ' + item.title, action: 'review:' + item.id })),
    ...input.findings.map(item => ({ icon: 'warning', label: item.label, action: 'finding:' + item.id })),
    ...(input.first ? [] : [{ icon: 'list-checks', label: 'Check the system', action: 'check' }])
  ].slice(0, input.noApp ? 2 : 3)
  if (input.noApp) steps.push({ icon: 'app-window', label: 'Connect to an app', action: 'connect-app' })
  const state = input.version ? input.name + ' is on version ' + input.version + '.' : input.name + ' has no version yet.'
  return { role: 'assistant', text: state + ' Ask anything, describe a change, or start here.', next: steps }
}

// ---------- D101: what a message holds
/** One thing attached to a message: an entry (token:, component:, guideline:), an image (image:) or a file (file:).
 *  thumb is a color for a token or a data URL for an image. */
export type Attachment = { key: string; name: string; thumb?: string }
/** The most a message holds (D017; card 13 Dec 22:48: stop at 15 and say so) */
export const CAP = 15
export const capLine = 'Up to 15 per message. Remove one to add another.'
/** Adds what fits under the cap and keeps everything already attached; says whether any had to be left out */
export function addWhatFits<T extends Attachment>(items: T[], more: T[]) {
  const fresh = more.filter((item, i) => !items.some(had => had.key === item.key) && more.findIndex(other => other.key === item.key) === i)
  const room = Math.max(0, CAP - items.length)
  return { items: [...items, ...fresh.slice(0, room)], refused: fresh.length > room }
}


/** The first-time Duplicate summary (PRD D072 section 4, sc-library-duplicate): every area that has tokens, in area order, from the
 *  review's own count, an area with 0 left out. Primer: "1,205 colors in 14 themes; 60 typography, 50 spacing, 46 radius and
 *  border, 13 elevation, 30 motion and 84 other values." (1,488 in all) */
export function firstSummary(counts: { color: number; typography: number; spacing: number; radius: number; elevation?: number; motion?: number; other?: number }, themes: string) {
  const n = (value: number) => value.toLocaleString('en-US')
  const rest = ([[counts.typography, 'typography'], [counts.spacing, 'spacing'], [counts.radius, 'radius and border'], [counts.elevation ?? 0, 'elevation'], [counts.motion ?? 0, 'motion'], [counts.other ?? 0, 'other']] as const)
    .filter(([value]) => value > 0).map(([value, name]) => n(value) + ' ' + name)
  const list = rest.length > 1 ? rest.slice(0, -1).join(', ') + ' and ' + rest.at(-1) : rest[0]
  return (counts.color ? n(counts.color) + (counts.color === 1 ? ' color' : ' colors') + themes : '') + (counts.color && list ? '; ' : '') + (list ? list + ' values' : '') + '.'
}


/** The first run's word for what you sent (Got it, one reference. … to draft from it): one reads singular, more plural */
export const gotReferences = (n: number, word = String(n)) => ({ line: `Got it, ${word} reference${n === 1 ? '' : 's'}.`, them: n === 1 ? 'it' : 'them' })

/** A layout token is a breakpoint when its name says so; every other is a grid value (11:50: breakpoints are a plain list of widths) */
export const isBreakpoint = (key: string) => /(^|[.\-_])breakpoints?([.\-_]|$)/i.test(key)
/** A radius token names a corner; every other is a border width (Radius and borders) */
export const isCorner = (key: string) => /(^|[.-])(radius|radii|rounded|corner)|[a-z]Radius|^r\./i.test(key)

/** D126 C1 (sc-d126-c1-applied): an applied, unpublished change says which of the app's files it wrote, or that it wrote none */
/** D142, decided overnight 22 Dec: an import says what Apply writes before you press it (test round 9: six testers feared for their code) */
export const writesNote = (proposal: Parameters<typeof wroteNote>[0]) => proposal.status === 'pending' && !proposal.changes.some(c => c.kind === 'code') ? 'Apply writes .declar/system.json. Your app’s code isn’t touched.' : wroteNote(proposal)
export function wroteNote(proposal: { status: string; origin?: Proposal['origin']; published?: unknown; changes: { kind: string; id: string }[]; writeBack?: { path: string }[]; missed?: unknown[] }) {
  // Said on every change that edits the app's code, before and after (23 Dec: "so we wont break their apps")
  const code = new Set(proposal.changes.filter(c => c.kind === 'code').map(c => c.id)).size
  // A cleanup that asks to be checked in the app says what became of that (sc-clean-change-run, -change, -later, -colors)
  const checked = proposal.origin?.kind === 'color-roles' ? proposal.origin.values?.state : undefined
  if (proposal.status === 'pending' && checked === 'ask') return 'Nothing changes until you apply it.'
  if (proposal.status === 'pending' && code && checked) return 'Apply edits ' + plural(code, 'file') + ' in your app.' + (checked === 'done' ? '' : ' Declar ' + (checked === 'failed' ? 'couldn’t check' : 'hasn’t checked') + ' it, so look at it before you publish.')
  if (proposal.status === 'pending' && code) return 'Apply edits ' + plural(code, 'file') + ' in your app. Declar doesn’t build it or compare its screens, so look at it before you publish.'
  if (proposal.status !== 'applied' || proposal.published) return undefined
  const files = [...new Set([...proposal.changes.filter(c => c.kind === 'code').map(c => c.id), ...(proposal.writeBack ?? []).map(f => f.path)])]
  // Values whose lines Declar couldn't write: the app still has the old ones, so it never says the app shows the change
  const missed = proposal.missed?.length ?? 0
  if (!files.length) return missed ? 'Wrote .declar/system.json. Publish sends it for review.' : 'Wrote .declar/system.json. Your app’s code isn’t touched; Publish sends it for review.'
  const lead = files.find(f => /\.(css|scss|sass|less|pcss)$/.test(f)) ?? files[0], rest = files.length - 1
  return 'Wrote ' + lead + (rest === 1 ? ' and ' + files.find(f => f !== lead) : rest ? ' and ' + plural(rest, 'file') : '') + (missed ? ', except ' + plural(missed, 'value') + '.' : '. Your app shows it now.') + (checked === 'done' ? '' : ' Declar didn’t build it or compare its screens, so look at it before you publish.')
}

/** "the old value", or the modes it is still old in when others took it: "the old Dark value" */
export function oldValue(missed: Missed[], modes: string[]) {
  const old = modes.filter(mode => missed.some(value => value.mode === mode))
  return 'your app still has the old ' + (old.length && old.length < modes.length ? old.join(' and ') + ' ' : '') + (old.length > 1 && old.length < modes.length ? 'values' : 'value')
}
/** What Copy request gives the person's agent: each value the stylesheet didn't take, with its line and both values */
export const oldRequest = (missed: Missed[], modes: string[]) => 'Some values in my design system didn’t reach my app’s stylesheet. Set only these, and keep how the file writes its themes:\n'
  + missed.map(value => '- ' + value.variable + (modes.length > 1 ? ' in ' + value.mode : '') + ', ' + value.path + ' line ' + value.line + ', from ' + value.now + ' to ' + value.after).join('\n') + '\nChange nothing else.'

/** On a phone the conversation and the page are tabs, so what Declar's own replies place "on the right" is under Page. Only the
 *  sentences Declar writes about a change or a list are matched; the saved text stays, and so does "on the right" in any other. */
export const underPage = (text: string) => text.replace(/(\bchange|\blisted|, open|\bdraft, shown|\bside by side|\bsay why) on the right\b/g, '$1 under Page')
