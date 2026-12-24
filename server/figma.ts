// Import from Figma or a tokens file, on the server (D019, D043): the dropped files are read here, on this computer, and become
// one pending change in the repo with the conversation that explains it. A .fig file is recognized but not read (see readUpload).
import { randomUUID } from 'node:crypto'
import { classEnd, modesOf, orderAfter, resolveToken, valueIn, type Change, type Draft, type Proposal, type System, type Token, keptWhole } from '../shared/system.ts'
import { isAlias, referencesIn } from '../shared/tokens.ts'
import { aliasCount, readDropped, summary, type Read, type TokenFile } from '../shared/figma.ts'
import { versionOf, type ChatMessage, type Provider, type Repo, type Shown, type Thread, type TurnQuestion } from '../shared/workspace.ts'
import { draftProposal, proposalsOf, readData, readSystem, saveThread, threads, updateProposal, writeData } from './store.ts'
import { figVariables, readCanvas, readFig } from './fig.ts'
import { isZip, unzip } from './zip.ts'
import { keepNames, nameRows, useNames, type NameRow } from '../shared/figma-names.ts'
import { keepsName, lookOf, renameEdits } from '../shared/merge.ts'
import { howChanged, keepDescription, mergeToken } from '../shared/reimport.ts'
import { written } from './adopt.ts'

export type Upload = { name: string; data: string; path?: string }
export type Ask = 'modes' | 'hidden'
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
const list = (items: string[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] ?? ''
/** Collections by name; one Declar could not name (no zip, folder or alias names it) is counted, not called "Collection 3" */
const names = (collections: Read['collections']) => { const unnamed = collections.filter(c => !c.named).length; return list([...collections.filter(c => c.named).map(c => c.name), ...(unnamed ? [plural(unnamed, collections.length > unnamed ? 'other collection' : 'collection')] : [])]) }

/** The dropped files as text. A .fig file (D019: Figma's own binary, a ZIP with canvas.fig inside, or the bare fig-kiwi
 *  blob) is read for its local variables, as Figma's Export modes files; a FigJam or Slides file is named, not read. */
export function decodeUploads(uploads: Upload[]): { files: TokenFile[]; fig?: string; title?: string } {
  const files: TokenFile[] = []
  for (const upload of uploads) {
    const bytes = new Uint8Array(Buffer.from(upload.data, 'base64'))
    const prelude = new TextDecoder().decode(bytes.subarray(0, 8))
    if (/\.(jam|deck)$/i.test(upload.name)) return { files: [], fig: upload.name }
    // A .fig saved locally is a ZIP holding canvas.fig: recognized by its contents whatever its name
    const zipped = isZip(bytes) && unzip(bytes, 512 * 1024 * 1024, name => name === 'canvas.fig').length > 0
    if (/\.fig$/i.test(upload.name) || prelude === 'fig-kiwi' || zipped) {
      const { name, message } = prelude === 'fig-kiwi' ? { name: '', message: readCanvas(bytes) } : readFig(bytes)
      const read = figVariables(message)
      if (!read.length) return { files: [], fig: upload.name }
      return { files: read.map(item => ({ ...item, from: upload.name })), title: name || upload.name.replace(/\.fig$/i, '') }
    }
    const folder = upload.path?.includes('/') ? upload.path.split('/').slice(-2, -1)[0] : undefined
    if (isZip(bytes)) {
      const entries = unzip(bytes)
      for (const entry of entries) if (/\.json$/i.test(entry.name)) files.push({ name: entry.name.split('/').pop()!, text: new TextDecoder().decode(entry.data), collection: upload.name.replace(/\.zip$/i, ''), from: upload.name })
    } else files.push({ name: upload.name, text: new TextDecoder().decode(bytes), ...(folder ? { collection: folder, from: folder } : {}) })
  }
  return { files }
}

export type ReadSummary = { kind: 'figma' | 'tokens' | 'fig'; name: string; format: string; summary: string; tokens: number; modes: string[]; issues: string[] }

/** What the dialog shows before anything is created: the file, one sentence of what it holds, and what can't come in. */
export function readUpload(uploads: Upload[]): ReadSummary {
  const { files, fig, title } = decodeUploads(uploads)
  // A .fig is read (D019, server/fig.ts); one with no variables of its own, or a FigJam or Slides file, has nothing to bring in
  if (fig) return { kind: 'fig', name: fig, format: 'Figma file', summary: 'This file has no variables Declar can bring in. In Figma, open the Variables panel, right-click the collection and choose Export modes, then drop the files here.', tokens: 0, modes: [], issues: [] }
  if (!files.length) return { kind: 'tokens', name: uploads[0]?.name ?? '', format: '', summary: 'No tokens Declar can read.', tokens: 0, modes: [], issues: ['Drop a Figma variables export, or a DTCG, Tokens Studio or Spectrum tokens file.'] }
  const read = readDropped(files)
  // A .fig is named by its own name (meta.json), and read as Figma variables
  if (title) Object.assign(read, { title, format: 'Figma file' })
  return { kind: read.kind, name: read.title, format: read.format + (read.collections.length > 1 ? ' · ' + plural(read.collections.length, 'collection') : ''), summary: summary(read), tokens: Object.keys(read.tokens).length, modes: read.modes, issues: read.issues }
}

// ---------- The change
type Stored = Read & { name: string }
const file = (proposal: string) => 'import-' + proposal + '.json'

/** The imported tokens fitted to the system's modes: its own modes first, new ones after; a mode both have takes the import's values. */
type Answers = { modes?: 'all' | 'default'; hidden?: 'keep' | 'leave' }
function fit(read: Read, system: System, answers: Answers) {
  let tokens = structuredClone(read.tokens)
  let modes = read.modes
  if (answers.modes === 'default' && modes.length > 2) {
    const keep = new Set(modes.slice(1, 2))
    modes = modes.slice(0, 2)
    for (const token of Object.values(tokens)) {
      if (!token.modes) continue
      for (const mode of Object.keys(token.modes)) if (!keep.has(mode)) delete token.modes[mode]
      if (!Object.keys(token.modes).length) delete token.modes
    }
  }
  if (answers.hidden === 'leave' && read.hidden.length) {
    // An alias to a variable that stays out becomes its value
    const out = new Set(read.hidden)
    const all = tokens
    tokens = {}
    for (const [id, token] of Object.entries(all)) {
      if (out.has(id)) continue
      const at = (mode?: string) => {
        const value = valueIn(token, mode)
        if (isAlias(value) && out.has(value.slice(1, -1))) return resolveToken(all, id, mode).value
        return value
      }
      const next = { ...token, value: at() } as Token
      if (token.modes) next.modes = Object.fromEntries(Object.keys(token.modes).map(mode => [mode, at(mode)])) as Token['modes']
      if ([next.value, ...Object.values(next.modes ?? {})].some(value => referencesIn(value).some(ref => out.has(ref)))) continue
      tokens[id] = next
    }
  }
  const own = modesOf(system)
  if (!own.length || !Object.keys(system.tokens).length || !modes.length) return { tokens, modes: own.length && Object.keys(system.tokens).length ? own : modes }
  const merged = [...own, ...modes.filter(mode => !own.includes(mode))]
  const fitted: System['tokens'] = {}
  for (const [id, token] of Object.entries(tokens)) {
    const first = modes.includes(merged[0]) ? valueIn(token, merged[0] === modes[0] ? undefined : merged[0]) : token.value
    const others = Object.fromEntries(merged.slice(1).filter(mode => modes.includes(mode)).map(mode => [mode, valueIn(token, mode === modes[0] ? undefined : mode)]).filter(([, value]) => JSON.stringify(value) !== JSON.stringify(first)))
    const { modes: _, ...rest } = token
    fitted[id] = { ...rest, value: first, ...(Object.keys(others).length ? { modes: others } : {}) } as Token
  }
  return { tokens: fitted, modes: merged }
}

function draftOf(stored: Stored, system: System, answers: Answers, names: NameRow[] = [], files: { path: string; text: string }[] = []): Draft {
  // D089: the file as the system names it (rows on Keep), and the system renamed to the file's spelling (rows on Use)
  const read = { ...keepNames(stored, names), name: stored.name }
  const { system: base, ids } = useNames(system, names)
  const { tokens: fitted, modes } = fit(read, base, answers)
  // Re-import merges, never loses (D072 PRD section 2): a token the system has keeps what the new file doesn't say
  const tokens = Object.fromEntries(Object.entries(fitted).map(([id, token]) => [id, base.tokens[id] ? mergeToken(base.tokens[id], token) : token])) as System['tokens']
  const changes: Change[] = [
    ...(modes.join('\n') !== modesOf(system).join('\n') ? [{ kind: 'modes' as const, id: 'modes' as const, value: modes.length ? modes : null }] : []),
    ...Object.entries(tokens).map(([id, value]) => ({ kind: 'token' as const, id, value })),
    // A renamed variable's old name goes; the system's own tokens that pointed at it, or held a renamed mode, follow
    ...[...ids.keys()].filter(id => !(id in tokens) && id in system.tokens).map(id => ({ kind: 'token' as const, id, value: null })),
    ...Object.entries(base.tokens).filter(([id, token]) => !(id in tokens) && JSON.stringify(token) !== JSON.stringify(system.tokens[id])).map(([id, value]) => ({ kind: 'token' as const, id, value })),
    // D072: nothing the source has is left out
    ...Object.entries(read.unread ?? {}).map(([id, value]) => ({ kind: 'unread' as const, id, value: keepDescription(base.unread?.[id], value) })),
    ...[...ids.keys()].filter(id => !(id in (read.unread ?? {})) && Object.hasOwn(system.unread ?? {}, id)).map(id => ({ kind: 'unread' as const, id, value: null })),
    ...Object.entries(read.meta ?? {}).map(([id, value]) => ({ kind: 'group' as const, id, value })),
    ...Object.entries(read.settings ?? {}).map(([id, value]) => ({ kind: 'setting' as const, id, value })),
    ...names.filter(row => row.kind === 'setting' && row.pick === 'use' && !(row.current in (read.settings ?? {}))).map(row => ({ kind: 'setting' as const, id: row.current, value: null })),
    // Use carries the rename into the code, every --old-name, as D077's Use does
    ...[...ids].flatMap(([from, to]) => renameEdits(files, from, to).changes)
  ]
  // D072: the file's own order of its tokens comes with them
  const order = orderAfter({ tokens, order: read.order?.filter(id => id in tokens || id in (read.unread ?? {})) }, system)
  if (order && order.join('\n') !== (system.order ?? []).join('\n')) changes.push({ kind: 'order', id: 'order', value: order })
  const n = Object.keys(tokens).length
  return {
    title: read.kind === 'figma' ? 'Import from Figma' : 'Import ' + read.name,
    rationale: `${read.name} (${read.format}): ${plural(n, 'token')}${modes.length > 1 ? ' in ' + plural(modes.length, 'mode') : ''}, ${plural(aliasCount(tokens), 'alias', 'aliases')} kept as aliases.`,
    changes
  }
}

function questions(read: Stored, proposal: string, asks: Ask[]): TurnQuestion[] {
  return asks.map((ask, i) => ask === 'modes' ? {
    id: 'modes', proposal, index: i + 1, of: asks.length,
    text: `${read.kind === 'figma' ? read.collections.find(c => c.modes.length === read.modes.length)?.name ?? 'The file' : read.name} has ${read.modes.length} modes. Bring all ${read.modes.length}, or start with ${read.modes[0]} and ${read.modes[1]}?${read.kind === 'figma' ? ` The other ${read.modes.length - 2} stay in Figma either way.` : ''}`,
    options: [{ value: 'all', label: 'All ' + read.modes.length + ' modes', note: 'Recommended' }, { value: 'default', label: read.modes[0] + ' and ' + read.modes[1] + ' only' }]
  } : {
    id: 'hidden', proposal, index: i + 1, of: asks.length,
    text: `${plural(read.hidden.length, 'variable is', 'variables are')} hidden from publishing in Figma. Bring ${read.hidden.length === 1 ? 'it' : 'them'} too? Aliases to ${read.hidden.length === 1 ? 'it' : 'them'} become plain values if not.`,
    options: [{ value: 'keep', label: 'Bring them too' }, { value: 'leave', label: 'Leave them out' }]
  })
}

/** The import as one pending change and the conversation that explains it. Steps are what was read, counted from the files. */
export function startUpload(repo: Repo, uploads: Upload[], provider: Provider, author: string, items?: Shown[]) {
  const started = Date.now()
  const { files, fig, title } = decodeUploads(uploads)
  if (fig) throw new Error('This file has no variables Declar can bring in. Export the variables from Figma and drop those files.')
  if (!files.length) throw new Error('Drop a Figma variables export, or a DTCG, Tokens Studio or Spectrum tokens file.')
  const read = readDropped(files)
  // A .fig is named by its own name (meta.json), and read as Figma variables
  if (title) Object.assign(read, { title, format: 'Figma file' })
  const n = Object.keys(read.tokens).length
  if (!n && !Object.keys(read.unread ?? {}).length) throw new Error(read.issues[0] ?? 'These files hold no tokens Declar can read.')
  const stored: Stored = { ...read, name: read.title }
  const asks: Ask[] = [...(read.modes.length > 2 ? ['modes' as const] : []), ...(read.hidden.length ? ['hidden' as const] : [])]
  const thread: Thread = { id: randomUUID(), title: read.kind === 'figma' ? 'Import from Figma' : 'Import ' + read.title, provider, created: new Date().toISOString(), kind: 'figma', messages: [] }
  const { system } = readSystem(repo)
  // D089: the same file again; every name spelled another way starts on Keep the system's
  const code = written(repo)
  const incoming = { ...system, tokens: stored.tokens, modes: stored.modes }
  const renames = nameRows(stored, system).map(row => row.kind === 'token' ? { ...row, elsewhere: classEnd(system.tokens[row.current]) ? [] : renameEdits(code, row.current, row.incoming).elsewhere, look: { current: lookOf(system, row.current), incoming: lookOf(incoming, row.incoming) } } : row)
  const proposal = draftProposal(repo, draftOf(stored, system, {}, renames, code), author, undefined, { kind: 'figma', thread: thread.id, asks, answers: {}, ...(renames.length ? { names: renames } : {}) })
  writeData(repo, file(proposal.id), stored)
  const settingsRead = Object.entries(read.settings ?? {}).map(([name, setting]) => name + ' (' + list(Object.keys(setting.contexts)) + ')')
  const aliases = aliasCount(read.tokens)
  const steps = read.kind === 'figma'
    // The file's real counts, as the dialog says them (usability rerun 86a9fb3: "4 in 2 modes" for SDS's 347): every variable
    // in the system's modes, then each further collection with modes, which comes in as a setting
    ? [{ label: 'Read the variables', detail: read.variables.toLocaleString('en-US') + (read.modes.length > 1 ? ' in ' + read.modes.length + ' modes' : '') },
      ...(settingsRead.length ? [{ label: settingsRead.length === 1 ? 'Read the setting' : 'Read the settings', detail: list(settingsRead) }] : []),
      ...(aliases ? [{ label: 'Followed aliases', detail: aliases.toLocaleString('en-US') + ' kept as aliases' }] : [])]
    : [{ label: 'Read the tokens', detail: n.toLocaleString('en-US') + (read.modes.length > 1 ? ' in ' + read.modes.length + ' modes' : '') },
      ...(aliases ? [{ label: 'Followed aliases', detail: aliases.toLocaleString('en-US') + ' kept as aliases' }] : [])]
  const skipped = read.skipped.reduce((sum, s) => sum + s.count, 0)
  const unreadCount = Object.keys(keptWhole(read)).length
  const asked = questions(stored, proposal.id, asks)
  thread.messages = [
    { role: 'user', text: read.kind === 'figma' ? 'Import our Figma variables.' : 'Import ' + read.title + '.', ...(items ? { items } : {}) },
    {
      role: 'assistant', steps, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)),
      text: `Everything comes in as one change on the right${aliases ? ', with aliases kept as aliases' : ''}.${unreadCount ? ' ' + plural(unreadCount, 'value') + ' Declar can’t read yet ' + (unreadCount === 1 ? 'comes' : 'come') + ' in as written.' : ''}${skipped ? ' ' + list(read.skipped.map(s => plural(s.count, s.what.replace(/s$/, ''), s.what))) + ' stay in Figma; Declar doesn’t hold those yet.' : ''} ${read.issues.slice(0, 2).map(issue => issue + ' ').join('')}${asks.length === 2 ? 'Two things are yours to decide.' : asks.length ? 'One thing is yours to decide.' : 'Review it, then apply.'}`,
      ...(asked.length ? { question: asked[0] } : {})
    }
  ]
  saveThread(repo, thread)
  return { proposal, thread, steps, pills: pills(read) }
}

/** The working stage's steps, as small pills: what was read, in order. */
function pills(read: Read) {
  const follow = aliasCount(read.tokens) ? [{ icon: 'link-simple', label: 'Aliases', line: 'Following aliases' }] : []
  return read.kind === 'figma'
    ? [{ icon: 'stack', label: plural(read.variables, 'variable'), line: 'Reading the variables' },
      ...follow, { icon: 'git-diff', label: 'Proposal', line: 'Writing the proposal' }]
    : [{ icon: 'stack', label: plural(Object.keys(read.tokens).length, 'token'), line: 'Reading the tokens' },
      ...follow, { icon: 'git-diff', label: 'Proposal', line: 'Writing the proposal' }]
}

/** What the proposal page lists: the import's groups (collections, or the file's own top groups), which are hidden, and the counts. */
export function importDetail(repo: Repo, proposal: string) {
  const stored = readData<Stored | null>(repo, file(proposal), null)
  if (!stored) throw new Error('This import’s files are gone. Drop them again to start over.')
  // Groups and hidden variables as the change names them (D089: the system's names on Keep)
  const origin = proposalsOf(repo).find(item => item.id === proposal)?.origin
  const read: Stored = origin?.kind === 'figma' && origin.names ? { ...keepNames(stored, origin.names), name: stored.name } : stored
  return { kind: read.kind, name: read.name, format: read.format, modes: read.modes, variables: read.variables, groups: regroup(read, readSystem(repo).system), hidden: read.hidden, skipped: read.skipped, issues: read.issues }
}

/** A re-import's groups are the system's (D091): a token or kept value the system already has sits in the collection its current
 *  one sits in, kept values included, so "What comes in" lists the system's collections, not the file's spelling of them */
function regroup(read: Stored, system: System): [string, string[]][] {
  const collection = (id: string) => {
    const item = system.tokens[id] ?? (Object.hasOwn(system.unread ?? {}, id) ? system.unread![id] : undefined)
    const named = (item as { extensions?: Record<string, { collection?: unknown }> } | undefined)?.extensions?.['org.declar.figma']?.collection
    return typeof named === 'string' ? named : undefined
  }
  const ids = [...read.groups.flatMap(([, list]) => list), ...Object.keys(read.unread ?? {})]
  if (!ids.some(id => collection(id))) return read.groups
  const home = new Map(read.groups.flatMap(([name, list]) => list.map(id => [id, name] as const)))
  const groups = new Map<string, string[]>()
  for (const id of ids) {
    const name = collection(id) ?? home.get(id)
    if (name === undefined) continue
    groups.set(name, [...(groups.get(name) ?? []), id])
  }
  return [...groups]
}

/** One answer: set on the pending change (which is redrawn from the files), and written into the conversation. */
export function answerUpload(repo: Repo, proposalId: string, ask: Ask, value: string) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  if (!proposal || proposal.origin?.kind !== 'figma' || !proposal.origin.asks.includes(ask)) throw new Error('This change has no such question.')
  if (ask === 'modes' ? value !== 'all' && value !== 'default' : value !== 'keep' && value !== 'leave') throw new Error('That is not one of the answers.')
  const origin = proposal.origin
  const read = readData<Stored | null>(repo, file(proposalId), null)
  if (!read) throw new Error('This import’s files are gone. Drop them again to start over.')
  const answers = { ...origin.answers, [ask]: value } as Answers
  const { system } = readSystem(repo)
  const draft = draftOf(read, system, answers, origin.names, written(repo))
  const had = (from: Record<string, unknown> | undefined, id: string) => from && Object.hasOwn(from, id) ? from[id] : null
  const before = draft.changes.map(change => change.kind === 'token' ? had(system.tokens, change.id) : change.kind === 'unread' ? had(system.unread, change.id) : change.kind === 'setting' ? had(system.settings, change.id) : change.kind === 'group' ? had(system.groups, change.id) : change.kind === 'modes' ? system.modes ?? null : change.kind === 'order' ? system.order ?? null : null) as Proposal['before']
  const next = updateProposal(repo, proposalId, item => ({ ...item, changes: draft.changes, rationale: draft.rationale, before, origin: { ...origin, answers } }))
  const thread = threads(repo).find(item => item.id === origin.thread)
  if (thread) {
    const asked = questions(read, proposalId, origin.asks)
    const remaining = asked.filter(q => !(answers as Record<string, string>)[q.id!])
    let messages: ChatMessage[] = thread.messages.map(message => message.question?.proposal === proposalId ? { ...message, question: remaining[0] ?? { ...asked[asked.length - 1], answer: (answers as Record<string, string>)[asked[asked.length - 1].id!] } } : message)
    if (!remaining.length) {
      const said = asked.map(q => q.options.find(option => option.value === (answers as Record<string, string>)[q.id!])!.label)
      // Answered (sc-figma-proposal-ready): the questions go, the steps fold into "Done in · see what I did", and Declar says what
      // applying makes, as the 4.3 import does (adopt-proposal-ready)
      messages = messages.map(message => message.question?.proposal === proposalId ? { ...message, question: undefined, steps: undefined, log: message.steps ?? message.log } : message)
      messages = [...messages, { role: 'user', text: said.join('. ') + '.' }, { role: 'assistant', text: readyLine(repo, read, next, answers, asked.length), seconds: 1, bare: true }]
    }
    saveThread(repo, { ...thread, messages })
  }
  return next
}

/** What applying makes once every question is answered (sc-figma-proposal-ready, -ready-two, -reimport-ready):
 *  "Both answered. Applying makes this version 1: 1,006 tokens in 9 modes, aliases kept. The 174 hidden ones stay in Figma." A
 *  system that has tokens already hears what changes: "brand_b_light comes in as a third mode and 6 tokens get new values." */
function readyLine(repo: Repo, read: Stored, proposal: Proposal, answers: Answers, asked: number) {
  const { system } = readSystem(repo)
  const version = versionOf(proposalsOf(repo)) + (Object.keys(system.tokens).length ? 1 : 0)
  const lead = (asked === 1 ? 'Answered.' : asked === 2 ? 'Both answered.' : 'All ' + asked + ' answered.') + ' Applying makes this version ' + version + ': '
  const modes = (proposal.changes.find(change => change.kind === 'modes')?.value as string[] | undefined) ?? modesOf(system)
  const tokens = proposal.changes.filter(change => change.kind === 'token' && change.value)
  const where = read.kind === 'figma' ? 'Figma' : read.name
  const left = [
    answers.modes === 'default' && read.modes.length > 2 ? (read.modes.length === 3 ? 'The other mode stays in ' : 'The other ' + (read.modes.length - 2) + ' modes stay in ') + where + '.' : '',
    answers.hidden === 'leave' ? 'The ' + plural(read.hidden.length, 'hidden one') + (read.hidden.length === 1 ? ' stays' : ' stay') + ' in ' + where + '.' : ''].filter(Boolean)
  if (!Object.keys(system.tokens).length) {
    const inModes = modes.length === 2 ? ' in ' + list(modes) : modes.length > 2 ? ' in ' + modes.length + ' modes' : ''
    return lead + plural(tokens.length, 'token') + inModes + (aliasCount(read.tokens) ? ', aliases kept' : '') + '.' + (left.length ? ' ' + left.join(' ') : '')
  }
  // Into a system that has tokens: its new modes, and only real changes counted (D091, the page's What comes in)
  const had = modesOf(system), added = modes.filter(mode => !had.includes(mode))
  const ordinal = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
  const changed = proposal.changes.filter((change, i) => change.kind === 'token' && change.value && proposal.before[i] && howChanged(proposal.before[i] as Token, change.value as Token, had) === 'value').length
  const fresh = proposal.changes.filter((change, i) => change.kind === 'token' && change.value && !proposal.before[i]).length
  const parts = [added.length === 1 ? added[0] + ' comes in as a ' + (ordinal[modes.indexOf(added[0])] ?? 'new') + ' mode' : added.length ? list(added) + ' come in as new modes' : '',
    changed ? (changed === 1 ? '1 token gets a new value' : changed + ' tokens get new values') : '', fresh ? plural(fresh, 'token') + (fresh === 1 ? ' is new' : ' are new') : ''].filter(Boolean)
  const names = proposal.origin?.kind === 'figma' ? proposal.origin.names ?? [] : []
  const renamed = names.filter(row => row.pick === 'use').length
  const named = !names.length ? '' : renamed ? ' ' + plural(renamed, 'name') + ' change to ' + read.name + '’s.' : ' Every name stays as ' + repo.name + ' has it.'
  return lead + (parts.length ? list(parts) : 'nothing changes') + '.' + named + (left.length ? ' ' + left.join(' ') : '')
}

/** A name row's choice (D089), or every row's (Set all to): the change is drawn again from the files. Use on a variable the
 *  code names some other way is refused, as D077's: that rename needs an agent's edits, and never ships without every edit. */
export function pickUploadName(repo: Repo, proposalId: string, choice: { row?: string; kind?: NameRow['kind']; group?: string; pick: 'keep' | 'use' }) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  if (!proposal || proposal.status !== 'pending' || proposal.origin?.kind !== 'figma' || !proposal.origin.names?.length) throw new Error('This change has already been reviewed.')
  const origin = proposal.origin
  const rows = origin.names!
  if (choice.row !== undefined && !rows.some(row => row.current === choice.row && (!choice.kind || row.kind === choice.kind))) throw new Error('That name is gone.')
  const { system } = readSystem(repo), held = (row: NameRow) => row.kind === 'token' && row.current !== row.incoming && classEnd(system.tokens[row.current])
  const can = (row: NameRow) => choice.pick === 'keep' || !held(row) && !row.elsewhere?.length
  const asked = rows.find(row => choice.pick === 'use' && row.current === choice.row && (!choice.kind || row.kind === choice.kind) && held(row))
  if (asked) throw new Error(keepsName(asked.current, system.tokens[asked.current]))
  if (choice.row !== undefined && !rows.filter(row => row.current === choice.row && (!choice.kind || row.kind === choice.kind)).every(can)) throw new Error('Renaming needs an agent to edit the code')
  // One row, one collection's variables (its group row), or every row (Set all to); a Use the code can't take stays on Keep
  const chosen = (row: NameRow) => choice.row !== undefined ? row.current === choice.row && (!choice.kind || row.kind === choice.kind) : choice.group !== undefined ? row.kind === 'token' && row.collection === choice.group : true
  if (choice.group !== undefined && !rows.some(chosen)) throw new Error('That group is gone.')
  const names = rows.map(row => chosen(row) && can(row) ? { ...row, pick: choice.pick } : row)
  const read = readData<Stored | null>(repo, file(proposalId), null)
  if (!read) throw new Error('This import’s files are gone. Drop them again to start over.')
  const draft = draftOf(read, system, origin.answers, names, written(repo))
  const had = (from: Record<string, unknown> | undefined, id: string) => from && Object.hasOwn(from, id) ? from[id] : null
  const before = draft.changes.map(change => change.kind === 'token' ? had(system.tokens, change.id) : change.kind === 'unread' ? had(system.unread, change.id) : change.kind === 'setting' ? had(system.settings, change.id)
    : change.kind === 'group' ? had(system.groups, change.id) : change.kind === 'modes' ? system.modes ?? null : change.kind === 'order' ? system.order ?? null : null)
  return updateProposal(repo, proposalId, item => ({ ...item, changes: draft.changes, rationale: draft.rationale, before: before as Proposal['before'], origin: { ...origin, names } }))
}

/** After the import is applied, Declar says what happened in the same conversation. */
export function afterUpload(repo: Repo, proposalId: string) {
  const proposal = proposalsOf(repo).find(item => item.id === proposalId)
  if (!proposal || proposal.origin?.kind !== 'figma') return
  const origin = proposal.origin
  const thread = threads(repo).find(item => item.id === origin.thread)
  const read = readData<Stored | null>(repo, file(proposalId), null)
  if (!thread || !read) return
  const tokens = proposal.changes.filter(change => change.kind === 'token' && change.value).length
  const modes = modesOf(readSystem(repo).system)
  const left = origin.answers.hidden === 'leave' ? `, the ${plural(read.hidden.length, 'hidden one')} left out` : ''
  // A Figma file (sc-figma-tokens, -tokens-two): "Primer is now in this repo as version 1: 1,180 tokens in Light and Dark, aliases
  // kept. Nothing in Figma changed." A tokens file (sc-figma-reimport-applied) names the repo and the file it was written to
  const version = versionOf(proposalsOf(repo))
  const text = read.kind === 'figma'
    ? `Applied. ${read.name} is now in this repo as version ${version}: ${plural(tokens, 'token')}${modes.length === 2 ? ' in ' + list(modes) : modes.length > 2 ? ' in ' + modes.length + ' modes' : ''}${aliasCount(read.tokens) ? ', aliases kept' : ''}${left}. Nothing in Figma changed.`
    : `Applied. ${read.name} is now in ${repo.name}: ${plural(tokens, 'token')}${modes.length > 1 ? ' in ' + modes.length + ' modes' : ''}${aliasCount(read.tokens) ? ', aliases kept' : ''}${left}, written to .declar/system.json.`
  saveThread(repo, { ...thread, messages: [...thread.messages, { role: 'assistant', text, next: [{ icon: 'palette', label: 'Open Color', action: 'open:color' }, { icon: 'git-pull-request', label: 'Publish', action: 'publish' }] }] })
}
