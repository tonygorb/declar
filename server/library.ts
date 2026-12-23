// The Library: open design systems shipped with the app (library/*.json.gz, built by scripts/library/build.ts from each system's
// published package). Duplicate turns one into a single pending change in a repo, with one question: which themes to keep.
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import type { Change, Draft, System } from '../shared/system.ts'
import { modesOf, validateSystem } from '../shared/system.ts'
import { versionOf, type ChatMessage, type Provider, type Repo, type Thread } from '../shared/workspace.ts'
import { dataPath, draftProposal, nextDevRan, proposalsOf, readSystem, reviseProposal, updateProposal, saveThread, threads } from './store.ts'
import { replaceRows, updatePlan } from '../shared/update.ts'

export type LibraryEntry = {
  id: string; name: string; org: string; kind: string; package: string; license: string; source: string
  mark: { path: string; hex: string; slug: string; license: string }
  strip: string[]; font?: string
  counts: { tokens: number; color: number; typography: number; spacing: number; radius: number; elevation?: number; motion?: number; other?: number }
  modes: string[]; /** Values kept as aliases (shared/changes.ts aliasCount) */ aliases: number; bytes: number; description: string
  /** The source's values, and how many differ in Declar's export of what it read (the receipt, D072 PRD section 4) */ roundTrip: { values: number; differences: number }
}
export type LibraryData = { system: System; groups: Record<string, string[]> }

const dir = fileURLToPath(new URL('../library/', import.meta.url))
let cachedIndex: LibraryEntry[] | undefined
const cachedSystems = new Map<string, LibraryData>()

export function libraryIndex(): LibraryEntry[] {
  return cachedIndex ??= JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as LibraryEntry[]
}
export function libraryEntry(id: string) {
  const entry = libraryIndex().find(item => item.id === id)
  if (!entry) throw new Error('That system is not in the Library.')
  return entry
}
export function librarySystem(id: string): LibraryData {
  libraryEntry(id)
  let data = cachedSystems.get(id)
  if (!data) {
    const raw = JSON.parse(gunzipSync(readFileSync(join(dir, id + '.json.gz'))).toString()) as LibraryData
    data = { system: validateSystem(raw.system), groups: raw.groups }
    cachedSystems.set(id, data)
  }
  return data
}

/** The system with only its first two themes (Light and Dark); a system with fewer themes is returned as it is. */
export function keepDefaultThemes(system: System): System {
  const modes = modesOf(system)
  if (modes.length <= 2) return system
  const keep = new Set(modes.slice(1, 2))
  const trim = <T extends { modes?: Record<string, unknown> }>(item: T): T => {
    if (!item.modes) return item
    const kept = Object.fromEntries(Object.entries(item.modes).filter(([mode]) => keep.has(mode)))
    const { modes: _, ...rest } = item
    return (Object.keys(kept).length ? { ...rest, modes: kept } : rest) as T
  }
  const tokens = Object.fromEntries(Object.entries(system.tokens).map(([id, token]) => [id, trim(token)]))
  // Values kept as written lose the other themes the same way (D072)
  const unread = system.unread && Object.fromEntries(Object.entries(system.unread).map(([id, item]) => [id, trim(item)]))
  return validateSystem({ ...system, modes: modes.slice(0, 2), tokens, ...(unread ? { unread } : {}) })
}

/** The one change: the system's modes, then every token, with the library's own words in the rationale. */
/** Another release of a Library system than the one the Library ships: only the dev seed (scripts/library/seed-release.ts)
 *  passes one, so a test repo gets a genuine Duplicate of an older release */
export type Release = { entry: LibraryEntry; system: System }
export function libraryChange(id: string, themes: 'all' | 'default', release?: Release): Draft {
  const entry = release?.entry ?? libraryEntry(id)
  const source = release?.system ?? librarySystem(id).system
  const system = themes === 'default' ? keepDefaultThemes(source) : source
  const modes = modesOf(system)
  const changes: Change[] = [
    ...(modes.length ? [{ kind: 'modes' as const, id: 'modes' as const, value: modes }] : []),
    // Where it comes from, so a later release of it opens Replaces (D072 section 4, "When Duplicate opens Replaces")
    { kind: 'library' as const, id: 'library' as const, value: { id, version: releaseOf(entry) } },
    // Its own contrast pairs come with it (build questions, 14 Dec 01:10)
    ...(system.contrastPairs ? [{ kind: 'contrast-pairs' as const, id: 'contrast-pairs' as const, value: system.contrastPairs }] : []),
    ...Object.entries(system.tokens).map(([key, value]) => ({ kind: 'token' as const, id: key, value })),
    // D072: what Declar can't read yet, the groups' own words and the source's order come in too
    ...Object.entries(system.unread ?? {}).map(([key, value]) => ({ kind: 'unread' as const, id: key, value })),
    ...Object.entries(system.groups ?? {}).map(([key, value]) => ({ kind: 'group' as const, id: key, value })),
    ...Object.entries(system.settings ?? {}).map(([key, value]) => ({ kind: 'setting' as const, id: key, value })),
    ...(system.order?.length ? [{ kind: 'order' as const, id: 'order' as const, value: system.order }] : [])
  ]
  const { counts } = entry
  return {
    title: 'Duplicate ' + entry.name,
    rationale: `${entry.name} from ${entry.package} (${entry.license}): ${counts.color} colors${modes.length ? ' in ' + modes.length + ' themes' : ''}, ${counts.typography} type tokens, ${counts.spacing} spacing and ${counts.radius} radius values. ${entry.description}`,
    changes
  }
}

/** The release a Library entry ships: the version its package names ("@primer/primitives 11.10.1") */
export const releaseOf = (entry: LibraryEntry) => entry.package.split(' ').pop()!

/** The Library release a repo's system came from, when Duplicate of `id` should open Replaces: the same system, another release.
 *  Anything else (no record, another system, the same release) opens move-in as before. Never inferred from token ids. */
export function olderRelease(repo: Repo, id: string): string | undefined {
  const recorded = readSystem(repo).system.library
  return recorded && recorded.id === id && recorded.version !== releaseOf(libraryEntry(id)) ? recorded.version : undefined
}

const plural = (n: number, one: string) => n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's')

/** The question a system with several themes asks before it can be applied. */
export function themesQuestion(entry: LibraryEntry, proposal: string): NonNullable<ChatMessage['question']> | undefined {
  const modes = entry.modes
  if (modes.length <= 2) return undefined
  const words = [...new Set(modes.slice(2).map(mode => mode.replace(/^(Light|Dark) ?/, '').replace(/ ?high contrast$/, '').trim()).filter(Boolean))]
  const highContrast = modes.some(mode => / high contrast$/.test(mode))
  const list = [...words, ...(highContrast ? ['high contrast'] : [])]
  const named = list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0]
  return {
    proposal,
    text: `${entry.name} has ${modes.length} themes: ${modes[0]} and ${modes[1]}, and versions for ${named}. Bring all ${modes.length}, or ${modes[0]} and ${modes[1]} only?`,
    options: [{ value: 'all', label: 'All ' + modes.length + ' themes', note: 'Recommended' }, { value: 'default', label: modes[0] + ' and ' + modes[1] + ' only' }]
  }
}

/** Duplicate a Library system into a repo: one pending change and the conversation that explains it. */
export function duplicateLibrary(repo: Repo, id: string, provider: Provider, author: string, release?: Release) {
  const entry = release?.entry ?? libraryEntry(id)
  const thread: Thread = { id: randomUUID(), title: 'Duplicate ' + entry.name, provider, created: new Date().toISOString(), kind: 'library', messages: [] }
  const asked = entry.modes.length > 2
  const proposal = draftProposal(repo, libraryChange(id, 'all', release), author, undefined, { kind: 'library', id, thread: thread.id, ...(asked ? {} : { themes: 'all' as const }) })
  const { counts } = entry
  thread.messages = [
    { role: 'user', text: `Duplicate ${entry.name} into ${repo.name}.` },
    {
      role: 'assistant',
      steps: [
        { label: entry.modes.length ? 'Read the themes' : 'Read the tokens', detail: entry.modes.length ? `${plural(counts.color, 'color')} in ${entry.modes.length} themes` : plural(counts.color, 'color') },
        // sc-library-proposal: everything that isn't a color, as one count ("Read type, size, shadows and motion · 290 values")
        { label: 'Read type, size, shadows and motion', detail: plural(counts.tokens - counts.color, 'value') },
        { label: 'Followed aliases', detail: `${entry.aliases.toLocaleString('en-US')} kept as aliases` }
      ],
      text: `${entry.name} is one change on the right, with aliases kept as aliases. ${asked ? 'One thing is yours to decide.' : 'Review it, then apply.'}`,
      ...(asked ? { question: themesQuestion(entry, proposal.id) } : {})
    }
  ]
  saveThread(repo, thread)
  return { proposal, thread }
}

/** A newer release onto a repo that has an older one of the same system (sc-library-replaces, D072 PRD section 4): one change
 *  that replaces the tokens whose own definition changed, adds the new ones, and leaves the rest and the repo's own as they
 *  are. "Keep current" on a row (keepLibraryToken) takes that token's change out; Apply applies what is left. */
export function updateLibraryChange(current: System, incoming: System, skip: string[] = []): Change[] {
  const plan = updatePlan(current, incoming)
  const kind = (system: System, id: string) => Object.hasOwn(system.tokens, id) ? 'token' as const : 'unread' as const
  const entry = (id: string) => (Object.hasOwn(incoming.tokens, id) ? incoming.tokens[id] : incoming.unread![id]) as Change['value']
  const changes: Change[] = []
  const incomingModes = modesOf(incoming), currentModes = modesOf(current)
  if (incomingModes.length && incomingModes.join('\n') !== currentModes.join('\n')) changes.push({ kind: 'modes', id: 'modes', value: incomingModes } as Change)
  // A value the release now reads (kept as written before) or no longer reads moves place even when it says the same: tokens
  // that point at it need it where they look
  const moved = plan.unchanged.filter(id => kind(current, id) !== kind(incoming, id))
  for (const id of [...plan.replaces.map(item => item.id).filter(id => !skip.includes(id)), ...plan.added, ...moved]) {
    // A value that moves between read and kept as written leaves its old place
    if (Object.hasOwn(current.tokens, id) || Object.hasOwn(current.unread ?? {}, id)) { const was = kind(current, id); if (was !== kind(incoming, id)) changes.push({ kind: was, id, value: null } as Change) }
    changes.push({ kind: kind(incoming, id), id, value: entry(id) } as Change)
  }
  for (const [id, value] of Object.entries(incoming.groups ?? {})) changes.push({ kind: 'group', id, value } as Change)
  // Applying it records the new release
  if (incoming.contrastPairs && JSON.stringify(incoming.contrastPairs) !== JSON.stringify(current.contrastPairs)) changes.push({ kind: 'contrast-pairs', id: 'contrast-pairs', value: incoming.contrastPairs })
  if (incoming.library) changes.push({ kind: 'library', id: 'library', value: incoming.library })
  return changes
}

export function updateLibrary(repo: Repo, id: string, from: string, provider: Provider, author: string) {
  const entry = libraryEntry(id)
  const current = readSystem(repo).system, to = releaseOf(entry)
  const incoming = { ...librarySystem(id).system, library: { id, version: to } }
  const plan = updatePlan(current, incoming)
  const title = `Update ${entry.name} to ${to}`
  const thread: Thread = { id: randomUUID(), title, provider, created: new Date().toISOString(), kind: 'library', messages: [] }
  const update = { from, to, replaces: replaceRows(current, incoming, plan), skip: [], added: plan.added.length, unchanged: plan.unchanged.length, kept: plan.kept.length, yours: plan.kept }
  const proposal = draftProposal(repo, { title, rationale: `${entry.name} ${from} to ${to} from ${entry.package} (${entry.license}).`, changes: updateLibraryChange(current, incoming) }, author, undefined,
    { kind: 'library', id, thread: thread.id, themes: 'all', update })
  thread.messages = [
    { role: 'user', text: `Update ${entry.name} in ${repo.name} to ${to}.` },
    { role: 'assistant', text: `${entry.name} ${to} is one change on the right. Review it, then apply.` }
  ]
  saveThread(repo, thread)
  return { proposal, thread }
}

/** What Duplicate would do to a folder that holds an older release of this system (sc-library-duplicate-update): the counts its
 *  dialog says before anything is made. Undefined for any other folder. */
export function updatePreview(repo: Repo, id: string) {
  const from = olderRelease(repo, id)
  if (!from) return undefined
  const entry = libraryEntry(id), to = releaseOf(entry)
  const plan = updatePlan(readSystem(repo).system, { ...librarySystem(id).system, library: { id, version: to } })
  return { from, to, changes: plan.replaces.length, added: plan.added.length, unchanged: plan.unchanged.length }
}

/** "Keep current" on a Replaces row, and its Undo: the token's change leaves the pending change, or comes back */
export function keepLibraryToken(repo: Repo, proposalId: string, token: string, keep: boolean) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  if (!proposal || proposal.status !== 'pending' || proposal.origin?.kind !== 'library' || !proposal.origin.update) throw new Error('This change has no updates to keep.')
  const { origin } = proposal, update = origin.update!
  if (!update.replaces.some(row => row.id === token)) throw new Error('This update doesn’t replace ' + token + '.')
  const skip = keep ? [...new Set([...update.skip, token])] : update.skip.filter(id => id !== token)
  const changes = updateLibraryChange(readSystem(repo).system, { ...librarySystem(origin.id).system, library: { id: origin.id, version: update.to } }, skip)
  return reviseProposal(repo, proposalId, { title: proposal.title, rationale: proposal.rationale, changes }, { ...origin, update: { ...update, skip } })
}

/** The answer to the themes question: set on the pending change, and written into the conversation. */
export function answerLibrary(repo: Repo, proposalId: string, themes: 'all' | 'default', release?: Release) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  if (!proposal || proposal.origin?.kind !== 'library') throw new Error('This change has no question to answer.')
  const { origin } = proposal
  const entry = release?.entry ?? libraryEntry(origin.id)
  const draft = libraryChange(origin.id, themes, release)
  const next = updateProposal(repo, proposalId, item => ({ ...item, ...(themes !== origin.themes ? { changes: draft.changes, before: draft.changes.map(() => null) } : {}), origin: { ...origin, themes } }))
  const thread = threads(repo).find(item => item.id === origin.thread)
  if (thread) {
    const label = themes === 'all' ? 'All ' + entry.modes.length + ' themes' : entry.modes[0] + ' and ' + entry.modes[1] + ' only'
    const messages = thread.messages.map(message => message.question?.proposal === proposalId ? { ...message, question: { ...message.question, answer: themes } } : message)
    saveThread(repo, { ...thread, messages: [...messages, { role: 'user', text: label }] })
  }
  return next
}

/** After a change from a Library or a references draft is applied, Declar says what happened in the same conversation. */
export function afterApply(repo: Repo, proposalId: string, say?: string) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  const origin = proposal?.origin
  if (!proposal || !origin || origin.kind === 'figma' || origin.kind === 'agent' || origin.kind === 'part') return
  const thread = threads(repo).find(item => item.id === origin.thread)
  if (!thread) return
  // Every value the change brings, kept as written included, as its receipt counts them (Primer: 1,488)
  const ids = new Set(proposal.changes.filter(change => change.kind === 'token' && change.value).map(change => change.id))
  const tokens = ids.size + proposal.changes.filter(change => change.kind === 'unread' && change.value && !ids.has(change.id)).length
  const modes = proposal.changes.find(change => change.kind === 'modes')?.value as string[] | null | undefined
  const files = proposal.changes.flatMap(change => change.kind === 'code' && change.value ? [change.id] : [])
  const where = 'written to .declar/system.json' + (files.length === 1 ? ' and ' + files[0] : files.length ? ' and ' + files.length + ' files of the app' : '')
  // A second start on a system that has one (Kai, journey sims round 2: references after Primer) isn't its first version
  const version = versionOf(proposalsOf(repo))
  const first = version === 1 ? 'its first version' : 'version ' + version
  // Named as the sidebar names it, the system's own name, which can differ from its folder (QA 16 Dec 22:23)
  const name = readSystem(repo).system.name || repo.name
  let text: string
  if (origin.kind === 'library' && origin.update) {
    // An update (sc-library-applied-update): what changed, from the update's own rows, and what stays
    const entry = libraryEntry(origin.id), u = origin.update
    const changed = u.replaces.length - u.skip.length
    const parts = [changed ? plural(changed, 'token') + ' changed' : '', u.added ? u.added + (u.added === 1 ? ' is new' : ' are new') : ''].filter(Boolean)
    const kept = [u.skip.length === 1 ? 'The one you kept' : u.skip.length ? 'The ' + u.skip.length + ' you kept' : '', u.kept ? (u.skip.length ? 'your own ' : 'Your own ') + u.kept : ''].filter(Boolean)
    const stays = kept.length ? ' ' + kept.join(' and ') + (u.skip.length + u.kept === 1 ? ' stays as it is.' : ' stay as they are.') : ''
    text = `Applied. ${name} has ${entry.name} ${u.to} now: ${parts.length ? parts.join(' and ') : 'nothing changed'}, ${where}.${stays} Publish opens a pull request.`
  } else if (origin.kind === 'library') {
    const entry = libraryEntry(origin.id)
    text = `Applied${modes && modes.length > 1 ? ', with ' + (origin.themes === 'default' ? modes[0] + ' and ' + modes[1] : 'all ' + modes.length + ' themes') : ''}. ${name} has ${first}: ${plural(tokens, 'token')} from ${entry.name}, ${where}. Change anything now; Publish opens a pull request.`
  } else {
    text = !tokens ? `Applied. ${name} has ${first}, ${where}. Publish opens a pull request.` : `Applied. ${name} has ${first}: ${plural(tokens, 'token')}${modes && modes.length > 1 ? ' in ' + (modes.length > 4 ? modes.length + ' modes' : modes.slice(0, -1).join(', ') + ' and ' + modes[modes.length - 1]) : ''}, ${where}. Publish opens a pull request.`
  }
  // Next's dev server, off during Apply, starts with the styles it kept when the stylesheet and other files changed together. Saving the
  // stylesheet as it is doesn't make it read it again; any change does (measured on 16.2.4)
  const sheet = files.length > 1 ? files.find(file => file.endsWith('.css') && nextDevRan(join(repo.path, file))) : undefined
  if (sheet) text += ` If something looks off when you start the app, add an empty line to ${sheet} and save it.`
  const messages: ChatMessage[] = [
    ...(say ? [{ role: 'user' as const, text: say }] : []),
    { role: 'assistant', text, next: [{ icon: 'git-pull-request', label: 'Publish version ' + versionOf(proposalsOf(repo)), action: 'publish' }, { icon: 'palette', label: 'Open Color', action: 'open:color' }] }
  ]
  saveThread(repo, { ...thread, messages: [...thread.messages.map(message => message.next ? { ...message, next: undefined } : message), ...messages] })
}


// ---------- A Library system opens as a read-only workspace (#147): the same pages, the conversation and the tools a project has.
// Its folder lives in Declar's own data folder, not in a repo, so nothing here can be published or changed.
const root = join(dataPath, 'library')
export const libraryRoot = root
export const libraryWorkspaceId = (id: string) => createHash('sha256').update('library:' + id).digest('hex').slice(0, 24)
export const isLibraryRepo = (repo: Repo) => repo.path.startsWith(root + sep)
/** Marked when a tool refused to change this Library system: the run's reply offers Duplicate */
export const refusedMark = (repo: Repo) => join(repo.path, '.declar', 'refused')
export const libraryOf = (repo: Repo) => isLibraryRepo(repo) ? repo.path.slice(root.length + 1) : undefined

/** The greeting of a Library system's conversation, from the Library's own counts (the same the Duplicate dialog shows) */
export function aboutText(entry: LibraryEntry) {
  const { counts } = entry
  const themes = entry.modes.length > 1 ? ` in ${entry.modes.length} themes` : ''
  return `This is ${entry.org.endsWith('s') ? entry.org + '’' : entry.org + '’s'} ${entry.name}, read-only: ${plural(counts.color, 'color')}${themes}, ${plural(counts.typography, 'type token')}, ${counts.spacing} spacing and ${counts.radius} radius values. Ask me anything about it, or duplicate it into your repo to make it yours.`
}
const hashes = new Map<string, string>()
/** The Library file's own hash, so a rebuild of the same release is seen */
function libraryHash(id: string) {
  if (!hashes.has(id)) hashes.set(id, createHash('sha1').update(readFileSync(join(dir, id + '.json.gz'))).digest('hex').slice(0, 12))
  return hashes.get(id)!
}
/** The workspace for a Library system's id, written to disk on first use; undefined when the id is not a Library system's. */
export function libraryRepo(workspaceId: string, provider: Provider = 'claude'): Repo | undefined {
  const entry = libraryIndex().find(item => libraryWorkspaceId(item.id) === workspaceId)
  if (!entry) return undefined
  const repo: Repo = { id: workspaceId, name: entry.name, path: join(root, entry.id), branch: 'main' }
  const file = join(repo.path, '.declar', 'system.json'), mark = join(repo.path, '.declar', 'package.txt')
  // The copy on disk follows the Library's own file, not only its package name: a rebuild of the same release (a new area
  // rule, more of the source read) changes the counts and the tokens, and the read-only copy and its greeting follow
  const stamp = entry.package + ' ' + libraryHash(entry.id)
  const stale = !existsSync(file) || !existsSync(mark) || readFileSync(mark, 'utf8') !== stamp
  if (stale) {
    mkdirSync(join(repo.path, '.declar'), { recursive: true })
    writeFileSync(file, JSON.stringify(librarySystem(entry.id).system, null, 2) + '\n')
    writeFileSync(mark, stamp)
  }
  const about = threads(repo).find(item => item.kind === 'library')
  const text = aboutText(entry)
  if (!about) saveThread(repo, {
    id: randomUUID(), title: 'About ' + entry.name, provider, created: new Date().toISOString(), kind: 'library',
    messages: [{ role: 'assistant', text, next: [{ icon: 'copy', label: 'Duplicate', action: 'duplicate' }, { icon: 'palette', label: 'Open Color', action: 'open:color' }] }]
  })
  else if (about.messages[0]?.role === 'assistant' && about.messages[0].text !== text) saveThread(repo, { ...about, messages: [{ ...about.messages[0], text }, ...about.messages.slice(1)] })
  return repo
}
