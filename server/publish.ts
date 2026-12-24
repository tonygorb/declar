// Publish (D031, D035, D037): what you reviewed goes out as one draft pull request: the system file and every line of code the
// applied changes edit, on a new branch from the latest main. When Declar's pull request is still open, Publish adds to it
// ("Update #N") instead of opening a second one. When main has moved, Publish brings it in first (one tap); a conflict stops it.
// Everything runs through git and the person's own gh sign-in; Declar holds no token.
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { changedModes, describe, list } from '../shared/changes.ts'
import { blocksOf, configPlaces, listed, namesIn } from '../shared/color-roles.ts'
import { writtenLines } from '../shared/css-writeback.ts'
import { kindCount } from '../shared/figma.ts'
import { cssName, modesOf, type Proposal, type System, type Token } from '../shared/system.ts'
import { versionOf, type ChatMessage, type Repo, type Thread } from '../shared/workspace.ts'
import { captureAgain, importRun } from './adopt.ts'
import { madeStandalone } from './home.ts'
import { command } from './process.ts'
import { safeGit } from './git-safe.ts'
import { assertApprovedOnDisk, getSettings, markPublished, proposalsOf, publicationState, readSystem, savePublication, saveThread, setPublishedState, settleStyles, systemFile, threads, workspace } from './store.ts'

const active = new Set<string>()
const git = (cwd: string, ...args: string[]) => command('git', args, cwd, 45000)
const gh = (repo: Repo, args: string[], timeout = 30000) => command('gh', args, repo.path, timeout)
const digest = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

export type DiffLine = { a?: number; b?: number; mark: ' ' | '+' | '-'; text: string }
export type PublishFile = { path: string; what: string; added: number; removed: number; diff: DiffLine[]
  /** sc-std-publish: a file whose classes now read the roles of a colors change; the dialog lists these as one row */ classes?: number }
export type Blocked = { reason: 'no-remote' | 'no-gh' | 'signed-out' | 'diverged' | 'no-base'; text: string }
export type OpenPr = { number: number; url: string; title: string; branch: string; body?: string }
export type PublishPreview = {
  slug?: string; base?: string; head?: string; upstream?: string; behind: number; touching: string[]; conflict: string[]
  title: string; files: PublishFile[]; proposals: string[]; open?: OpenPr; openFiles?: PublishFile[]; blocked?: Blocked; digest: string
  /** Lines for the open pull request's description that its body doesn't have yet (prNotes, sc-publish-update) */
  notes?: string[]
  /** Commits on this checkout's main that aren't on GitHub yet (sc-publish-local-commits): the pull request takes them along */
  ahead?: number
  /** D129: the checkout's branch when it isn't the main branch and has commits main doesn't (sc-publish-branch-commits); ahead counts them */
  from?: string
  /** D073: a system's own folder that isn't on GitHub yet. Publish creates the repo and pushes version 1. */
  newRepo?: { owner: string; name: string; /** D115: an app's repo with no remote: create it, push main, then the pull request */ app?: boolean }
}

/** owner/name from origin's URL as written in the repo's config (so a test can point it elsewhere with insteadOf). */
export async function slugOf(repo: Repo) {
  const url = await git(repo.path, 'config', '--get', 'remote.origin.url').catch(() => '')
  return url.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1]
}

export async function signedIn(repo: Repo): Promise<Blocked | undefined> {
  // Disconnected in Settings › Profile: Publish waits until GitHub is connected again
  if (getSettings().githubOff) return { reason: 'signed-out', text: 'GitHub is disconnected in Settings. Connect it to publish; your change stays saved here.' }
  try { await gh(repo, ['api', 'user', '--jq', '.login'], 10000); return undefined }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { reason: 'no-gh', text: 'Declar opens pull requests with GitHub’s own tool, gh, which isn’t on this computer. Your change stays saved here.' }
    if (unreachable(error)) throw new Error('Couldn’t reach GitHub. Your change is saved here.')
    return { reason: 'signed-out', text: 'Declar opens pull requests with your own sign-in. Your change stays saved here.' }
  }
}

/** Applied changes that haven't gone out in a pull request yet, oldest first. */
export const unpublished = (proposals: Proposal[]) => proposals.filter(item => item.status === 'applied' && (!item.published || item.published.state === 'closed')).sort((a, b) => (a.decided ?? a.created).localeCompare(b.decided ?? b.created))

export function parseDiff(text: string) {
  const lines: DiffLine[] = []
  let a = 0, b = 0, added = 0, removed = 0
  for (const line of text.split('\n')) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunk) { a = Number(hunk[1]); b = Number(hunk[2]); continue }
    if (!a && !b) continue
    if (line.startsWith('+')) { lines.push({ b: b++, mark: '+', text: line.slice(1) }); added++ }
    else if (line.startsWith('-')) { lines.push({ a: a++, mark: '-', text: line.slice(1) }); removed++ }
    else if (line.startsWith(' ')) lines.push({ a: a++, b: b++, mark: ' ', text: line.slice(1) })
  }
  return { lines, added, removed }
}

/** More than two tokens read as a count on the system file's row, never one by one (sc-publish-no-remote: "15 colors and action.focus,
 *  Light and Dark"): each kind counted, a kind's only token by its name, then the modes whose values change, and what is removed.
 *  `tokens` holds each token before the first change that touches it and after the last; one that ends as it began isn't counted. */
export function tokensLine(system: Pick<System, 'modes'>, tokens: Map<string, { before: Token | null; after: Token | null }>, asWritten = 0) {
  const net = [...tokens].filter(([, t]) => JSON.stringify(t.before) !== JSON.stringify(t.after))
  const kept = net.filter(([, t]) => t.after) as [string, { before: Token | null; after: Token }][], removed = net.length - kept.length
  const kinds = new Map<Token['type'], string[]>()
  for (const [id, { after }] of kept) kinds.set(after.type, [...(kinds.get(after.type) ?? []), id])
  const said = [...kinds].sort((a, b) => b[1].length - a[1].length).map(([type, ids]) => ids.length === 1 ? ids[0] : kindCount(type, ids.length))
  const modes = modesOf(system), touched = new Set(kept.flatMap(([, { before, after }]) => before ? changedModes(system, before, after)
    : modes.filter((mode, i) => !i || !!after.modes && Object.hasOwn(after.modes, mode))))
  const where = modes.length < 2 ? '' : touched.size > 3 ? plural(touched.size, 'mode') : list(modes.filter(mode => touched.has(mode)))
  return [list(said), kept.length ? where : '', asWritten ? asWritten.toLocaleString('en-US') + ' kept as written' : '', removed ? plural(removed, 'token') + ' removed' : ''].filter(Boolean).join(', ')
}

/** What each file changes, against HEAD, or against the open pull request's branch when Publish updates it. */
async function filesOf(repo: Repo, items: Proposal[], against?: string) {
  const system = readSystem(repo).system
  const what = new Map<string, string[]>()
  const classes = new Map<string, number>()
  const tokens = new Map<string, { before: Token | null; after: Token | null }>(), each = new Set<string>(), asWritten = new Set<string>(), made = new Set<string>()
  for (const item of items) {
    // sc-std-publish: a colors change names the version on the system file, the roles on the stylesheet, and its class edits
    if (item.origin?.kind === 'color-roles') {
      const tokens = Object.values(system.tokens).filter(token => token.type === 'color').length
      const modes = system.modes?.length ? system.modes : []
      what.set(systemFile, [...(what.get(systemFile) ?? []), 'version ' + versionOf(proposalsOf(repo)) + ': ' + plural(tokens, 'color') + (modes.length > 1 ? ' in ' + modes.join(' and ') : '')])
      // A cleanup checked in the app names other kinds of values too
      const values = item.origin.values && namesIn(item.origin.values) ? item.origin.values.names : [], roles = item.origin.roles.length + values.length, what1 = values.length ? 'value' : 'role', into = [...new Set((item.origin.merged ?? []).map(m => m.into))]
      const names = new Set([...item.origin.roles.map(role => role.name), ...into.map(name => cssName(name).slice(2)), ...values.map(v => v.kind === 'space' ? v.name : v.name.includes('-') ? v.name.slice(v.name.indexOf('-') + 1) : '')])
      for (const change of item.changes) {
        if (change.kind !== 'code') continue
        const edits = (change.value as { edits: { before: string; after: string }[] }).edits
        if (change.id === item.origin.config) what.set(change.id, [...(what.get(change.id) ?? []), plural(item.origin.roles.length + values.filter(v => !v.own).length, what1) + ' under ' + listed([...(item.origin.roles.length ? ['theme.extend.colors'] : []), ...configPlaces(values)])])
        else if (/\.(css|scss|sass|less|pcss)$/.test(change.id)) {
          // Only the blocks it changes: with nothing named, a merge adds a Tailwind name alone
          const blocks = blocksOf(item.origin, edits), own = values.length ? blocks : blocks.filter(b => b !== '@theme inline'), theme = blocks.length > own.length
          what.set(change.id, [...(what.get(change.id) ?? []), own.length ? (roles ? plural(roles - values.filter(v => v.own).length, what1) : plural(into.length, 'token')) + ' under ' + own.join(' and ') + (theme ? ', and in @theme inline' : '') : 'a Tailwind name in @theme inline'])
        } else {
          // border-1.5 is also in p-1.5, and border stands alone: only what the change brought counts
          const inIt = (text: string, name: string) => text.match(name ? new RegExp('-' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])', 'g') : /(?<![\w-])(?:border(?:-[xytrblse])?|divide-[xy]|ring|rounded(?:-[a-z]{1,2})?)(?![\w-])/g)?.length ?? 0
          const swaps = [...names].reduce((n, name) => n + edits.reduce((m, edit) => m + Math.max(0, inIt(edit.after, name) - (values.length ? inIt(edit.before, name) : 0)), 0), 0)
          classes.set(change.id, (classes.get(change.id) ?? 0) + swaps)
          what.set(change.id, [...(what.get(change.id) ?? []), plural(swaps, 'class', 'classes') + (values.length ? ' read the tokens' : ' read the roles')])
        }
      }
      continue
    }
    // D117 (sc-reach-publish-css): a change that edits the app's stylesheet names its tokens on the system file, and the lines on each stylesheet
    if (item.writeBack?.length) {
      const modes = [...new Set(item.writeBack.flatMap(file => file.rows.map(row => row.mode)))]
      const names = item.changes.flatMap(change => change.kind === 'token' ? [change.id] : []).sort()
      what.set(systemFile, [...(what.get(systemFile) ?? []), names.join(', ') + (modes.length === 1 && (system.modes?.length ?? 0) > 1 ? ' in ' + modes[0] : '')])
      for (const file of item.writeBack) {
        const lines = writtenLines(file)
        const list = lines.length < 3 ? lines.join(' and ') : lines.slice(0, -1).join(', ') + ' and ' + lines[lines.length - 1]
        what.set(file.path, [...(what.get(file.path) ?? []), (lines.length === 1 ? 'line ' + list + ' holds the token' : 'lines ' + list + ' hold the tokens')])
      }
      const other = item.changes.filter(change => change.kind === 'code' && !item.writeBack!.some(file => file.path === change.id))
      if (!other.length) continue
    }
    const rows = describe(system, item), counts = rows.some(row => row.kind === 'token')
    for (const row of rows) {
      if (item.writeBack?.some(file => row.kind === 'token' || (row.kind === 'code' && row.name === file.path))) continue
      const path = row.kind === 'code' ? row.name : systemFile
      const token = row.kind === 'token' ? row.what.replace(/ · [^·]* unchanged$/, '') : ''
      const one = /^([^:·→]+): .+ → (.+)$/.exec(token)  // one mode changed: "action.focus in Dark → action.text"
      const words = row.kind === 'code' ? row.what : one ? row.name + ' in ' + one[1] + ' → ' + one[2] : row.name + ' ' + (row.kind === 'token' ? token : row.what.toLowerCase())
      // An import's modes, groups and values kept as written come with its tokens: the count says them once
      if (counts && path === systemFile && ['token', 'modes', 'group', 'unread'].includes(row.kind)) {
        each.add(words)
        const change = item.changes[row.index]
        if (change.kind === 'token') tokens.set(change.id, { before: tokens.has(change.id) ? tokens.get(change.id)!.before : item.before[row.index] as Token | null, after: change.value })
        if (change.kind === 'unread') { if (change.value) asWritten.add(change.id); else asWritten.delete(change.id) }
      }
      if (row.kind === 'component' && row.what === 'New component') made.add(words)
      what.set(path, [...(what.get(path) ?? []), words])
    }
  }
  const line = tokens.size > 2 ? tokensLine(system, tokens, [...asWritten].filter(id => !tokens.get(id)?.after).length) : ''
  // The new components beside them are counted the same way
  const parts = made.size > 2 ? made : new Set<string>()
  if (line) what.set(systemFile, [line, ...(parts.size ? [parts.size + ' new components'] : []), ...what.get(systemFile)!.filter(words => !each.has(words) && !parts.has(words))])
  // Never published: whoever reads the pull request sees the end result, not the versions that led to it
  const first = what.has(systemFile) && !proposalsOf(repo).some(item => item.published && item.published.state !== 'closed') && await git(repo.path, 'cat-file', '-e', 'HEAD:' + systemFile).then(() => false, () => true)
  if (first) {
    const all = new Map(Object.entries(system.tokens).map(([id, after]) => [id, { before: null, after }]))
    const named = (entries: Record<string, { name: string }>, one: string) => { const made = Object.values(entries); return made.length > 2 ? [plural(made.length, 'new ' + one)] : made.map(entry => entry.name + ' new ' + one) }
    what.set(systemFile, [tokensLine(system, all, Object.keys(system.unread ?? {}).filter(id => !system.tokens[id]).length), ...named(system.components, 'component'), ...named(system.guidelines, 'guideline')].filter(Boolean))
  }
  // A system file Declar wrote outside a change (a new project's Starter) goes out too, until it is on main
  const fresh = !what.has(systemFile) && readSystem(repo).initialized && await git(repo.path, 'ls-files', '--error-unmatch', '--', systemFile).then(() => false, () => true)
  if (fresh) what.set(systemFile, [])
  const files: PublishFile[] = []
  for (const [path, words] of what) {
    const tracked = !against && await git(repo.path, 'ls-files', '--error-unmatch', '--', path).then(() => true, () => false)
    const diff = parseDiff(tracked ? await git(repo.path, 'diff', '--no-color', '--no-ext-diff', '-U1', 'HEAD', '--', path).catch(() => '')
      : await noIndex(repo, path, against))
    if (!diff.lines.length) continue
    if (!words.length) words.push('new · ' + plural(Object.keys(readSystem(repo).system.tokens).length, 'token'))
    files.push({ path, what: [...new Set(words)].join(' · '), added: diff.added, removed: diff.removed, diff: diff.lines, ...(classes.has(path) ? { classes: classes.get(path) } : {}) })
  }
  // The system file first, then code, as the change pages list them
  return files.sort((a, b) => Number(b.path === systemFile) - Number(a.path === systemFile))
}

/** Version 1 of a system's own folder: every file in it that Git would take, the system file first. */
async function versionOne(repo: Repo): Promise<PublishFile[]> {
  const listed = (await git(repo.path, 'ls-files', '--cached', '--others', '--exclude-standard')).split('\n').filter(Boolean)
  const files: PublishFile[] = []
  for (const path of [...new Set(listed)]) {
    const diff = parseDiff(await noIndex(repo, path))
    files.push({ path, what: path === systemFile ? 'version 1' : plural(diff.added, 'line'), added: diff.added, removed: 0, diff: diff.lines })
  }
  return files.sort((a, b) => Number(b.path === systemFile) - Number(a.path === systemFile))
}

/** D073 (frame publish-new-repo): creates owner/name on GitHub with your gh sign-in, Private unless you pick Public, commits the
 *  folder as version 1 on main and pushes it. Later changes open pull requests, as usual. */
export async function publishNewRepo(repo: Repo, input: { owner: string; name: string; visibility: 'private' | 'public'; digest: string; thread?: string }) {
  settleStyles()
  assertApprovedOnDisk(repo)
  if (active.has(repo.id)) throw new Error('Publish is already running for this project.')
  active.add(repo.id)
  try {
    const preview = await previewPublish(repo)
    if (!preview.newRepo) throw new Error(preview.blocked?.text ?? repo.name + ' is already on GitHub.')
    if (preview.digest !== input.digest) throw new Error('Something changed since you opened this. The files are updated; review them, then publish.')
    if (preview.newRepo.app) return await appRepo(repo, input, preview)
    if (!/^[\w.-]+$/.test(input.owner) || !/^[\w.-]+$/.test(input.name) || /^\.+$/.test(input.name)) throw new Error('A repo name can use letters, numbers, ., - and _.')
    const slug = input.owner + '/' + input.name
    const paths = preview.files.map(file => file.path)
    // Version 1 is one commit on main, made with hooks off as Publish's commits are
    await git(repo.path, 'add', '--', ...paths)
    const staged = await git(repo.path, 'diff', '--cached', '--name-only').then(out => !!out, () => true)
    assertApprovedOnDisk(repo)
    if (staged) await git(repo.path, '-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'Version 1 of ' + readSystem(repo).system.name, '--', ...paths)
    await git(repo.path, 'branch', '-M', 'main')
    await reach(() => gh(repo, ['repo', 'create', slug, input.visibility === 'public' ? '--public' : '--private', '--source', repo.path, '--remote', 'origin', '--push'], 120000))
    const url = 'https://github.com/' + slug
    const items = workspace(repo).proposals.filter(item => preview.proposals.includes(item.id))
    if (items.length) markPublished(repo, items.map(item => item.id), { number: 0, url, state: 'merged', branch: 'main' })
    const thread = say(repo, input.thread, [{ role: 'user', text: 'Publish it.' }, {
      role: 'assistant', text: 'Created ' + slug + ' on GitHub, ' + (input.visibility === 'public' ? 'public' : 'private') + ', and pushed version 1 to main. Later changes open pull requests, as usual.',
      next: [{ icon: 'arrow-square-out', label: 'Open on GitHub', action: 'url:' + url }]
    }], 'Publish to GitHub')
    return { url, slug, thread }
  } finally { active.delete(repo.id) }
}

const contents = (repo: Repo, files: { path: string }[]) => files.map(file => existsSync(join(repo.path, file.path)) ? readFileSync(join(repo.path, file.path), 'utf8') : null)

export async function previewPublish(repo: Repo): Promise<PublishPreview> {
  settleStyles()
  const items = unpublished(workspace(repo).proposals)
  const title = items.length === 1 ? items[0].title : items.length ? items[0].title + ' and ' + plural(items.length - 1, 'more change') : ''
  const files = await filesOf(repo, items)
  const empty = { behind: 0, touching: [], conflict: [], title, files, proposals: items.map(item => item.id), digest: digest(JSON.stringify(contents(repo, files))) }
  const slug = await slugOf(repo)
  if (!slug) {
    const noRemote = { ...empty, blocked: { reason: 'no-remote' as const, text: 'This repo has no GitHub remote. Add one as origin, then publish.' } }
    // D073: a system's own folder (Start blank, references) isn't on GitHub yet: Publish creates the repo with your sign-in.
    // D115: an app's repo with no remote is the same dialog: create it, push main, then open the pull request
    const blocked = await signedIn(repo)
    if (blocked) return { ...empty, blocked }
    const owner = (await gh(repo, ['api', 'user', '--jq', '.login'])).trim()
    if (!madeStandalone(repo)) {
      const head = await git(repo.path, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => '')
      return head ? { ...empty, newRepo: { owner, name: repo.name, app: true } } : noRemote
    }
    const first = await versionOne(repo)
    return { ...empty, files: first, digest: digest(JSON.stringify(contents(repo, first))), newRepo: { owner, name: repo.name } }
  }
  const blocked = await signedIn(repo)
  if (blocked) return { ...empty, slug, blocked }
  const base = await gh(repo, ['repo', 'view', slug, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name']).catch(error => { if (unreachable(error)) throw new Error('Couldn’t reach GitHub. Your change is saved here.'); return '' })
  if (!base) return { ...empty, slug, blocked: { reason: 'no-base', text: 'GitHub couldn’t find ' + slug + ' or its main branch. Push an initial commit, then publish.' } }
  const head = await git(repo.path, 'rev-parse', 'HEAD')
  // A base branch GitHub names but the remote doesn't have reads as no-base, in words, not git's (journey sims round 1, M3)
  const fetched = await reach(() => git(repo.path, 'fetch', '--no-tags', 'origin', 'refs/heads/' + base)).then(() => true, error => {
    if (/couldn.t find remote ref/i.test((error as Error).message)) return false
    throw error
  })
  if (!fetched) return { ...empty, slug, blocked: { reason: 'no-base', text: 'GitHub lists ' + base + ' as ' + slug + '’s main branch, but it isn’t there yet. Push it once, then publish.' } }
  const upstream = await git(repo.path, 'rev-parse', 'FETCH_HEAD')
  const preview: PublishPreview = { ...empty, slug, base, head, upstream }
  if (upstream !== head) {
    const ancestor = await git(repo.path, 'merge-base', '--is-ancestor', head, upstream).then(() => true, () => false)
    // Commits here that aren't on GitHub yet, on top of main: the pull request carries them (sc-publish-local-commits)
    const ahead = !ancestor && await git(repo.path, 'merge-base', '--is-ancestor', upstream, head).then(() => true, () => false)
    if (!ancestor) preview.ahead = Number(await git(repo.path, 'rev-list', '--count', upstream + '..' + head))
    // D129: a branch with its own commits, while main moved on, no longer blocks: the pull request starts from it and takes them
    // along, as GitHub opens one from any branch and shows whether it merges (test round 6, R6-3: "switch to it first", Cancel only)
    const branch = await git(repo.path, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => 'HEAD')
    if (!ancestor && branch !== base && branch !== 'HEAD') preview.from = branch
    else if (!ancestor && !ahead) return { ...preview, blocked: { reason: 'diverged', text: 'This checkout has commits that aren’t on ' + base + '. Publish starts from the latest ' + base + ', so switch to it first.' } }
  }
  if (upstream !== head && !preview.ahead) {
    preview.behind = Number(await git(repo.path, 'rev-list', '--count', head + '..' + upstream))
    const moved = (await git(repo.path, 'diff', '--name-only', head, upstream)).split('\n').filter(Boolean)
    preview.touching = (await declarDirty(repo)).filter(path => moved.includes(path))
    preview.conflict = (await merged(repo, preview.touching, head, upstream)).filter(item => item.text === undefined).map(item => item.path)
  }
  const pending = publicationState(repo)
  if (pending?.number && pending.repo === slug && !pending.merged) {
    const pr = await gh(repo, ['pr', 'view', String(pending.number), '--repo', slug, '--json', 'number,state,title,url,headRefName,body']).then(JSON.parse).catch(() => undefined)
    if (pr?.state === 'OPEN') {
      preview.open = { number: pr.number, url: pr.url, title: pr.title, branch: pr.headRefName, body: pr.body ?? '' }
      // The lines asked for in the pull request (prNotes) on its changes or the ones going out now, that its body lacks
      const notes = [...new Set(workspace(repo).proposals.filter(item => item.status === 'applied' && (item.published?.number === pr.number || items.some(next => next.id === item.id))).flatMap(item => item.prNotes ?? []))]
        .filter(line => !(pr.body ?? '').includes(line))
      if (notes.length) { preview.notes = notes; preview.digest = digest(JSON.stringify([preview.digest, notes])) }
      // Update #N adds to that branch: what changes is measured against it, not against main
      const tip = await git(repo.path, 'fetch', '--no-tags', 'origin', 'refs/heads/' + pr.headRefName).then(() => git(repo.path, 'rev-parse', 'FETCH_HEAD'), () => '')
      if (tip) {
        preview.openFiles = await filesOf(repo, items, tip)
        preview.digest = digest(JSON.stringify([contents(repo, files), contents(repo, preview.openFiles)]))
      }
    }
  }
  return preview
}

/** Files Declar wrote that differ from HEAD: the system file and every file an applied change's code edits (published or not). */
async function declarDirty(repo: Repo) {
  const paths = [systemFile, ...new Set(workspace(repo).proposals.filter(item => item.status === 'applied').flatMap(item => item.changes.flatMap(change => change.kind === 'code' ? [change.id] : [])))]
  const status = await rawCommand('git', ['status', '--porcelain', '-z', '--', ...paths], repo.path) ?? ''
  return status.split('\0').filter(Boolean).map(entry => entry.slice(3)).filter(path => paths.includes(path))
}

/** Each of our files merged with what main changed in it (a three-way merge, no repo change); text is undefined on a conflict. */
async function merged(repo: Repo, paths: string[], head: string, upstream: string) {
  const out: { path: string; text?: string }[] = []
  for (const path of paths) {
    if (!existsSync(join(repo.path, path))) { out.push({ path }); continue }
    const temp = mkdtempSync(join(tmpdir(), 'declar-merge-'))
    try {
      const [ours, base, theirs] = ['ours', 'base', 'theirs'].map(name => join(temp, name))
      // A Windows checkout can write CRLF where git keeps LF: compared as git keeps it, written back as it was
      const mine = readFileSync(join(repo.path, path), 'utf8'), crlf = mine.includes('\r\n')
      writeFileSync(ours, mine.replace(/\r\n/g, '\n'))
      writeFileSync(base, (await showFile(repo, head, path)).replace(/\r\n/g, '\n'))
      writeFileSync(theirs, (await showFile(repo, upstream, path)).replace(/\r\n/g, '\n'))
      const text = await rawCommand('git', ['merge-file', '-p', '--quiet', ours, base, theirs], temp)
      out.push({ path, text: crlf ? text?.replace(/\n/g, '\r\n') : text })
    } finally { rmSync(temp, { recursive: true, force: true }) }
  }
  return out
}
// git show and merge-file output exactly as written (command() trims, which would drop a file's last newline)
const rawCommand = (file: 'git', args: string[], cwd: string) => new Promise<string | undefined>(done => {
  const safe = safeGit(cwd, args)
  execFile(file, safe.args, { cwd, env: safe.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 45000 }, (error, stdout) => done(error ? undefined : stdout)) })
// git diff --no-index exits 1 when the files differ; read its output anyway
// With a revision, the file as that revision has it is the old side (empty when it isn't there)
const noIndex = async (repo: Repo, path: string, rev?: string) => {
  const temp = rev ? mkdtempSync(join(tmpdir(), 'declar-diff-')) : undefined
  const old = temp ? join(temp, 'old') : '/dev/null'
  if (temp) writeFileSync(old, await showFile(repo, rev!, path))
  try {
    const out = await new Promise<string>(done => { const safe = safeGit(repo.path, ['diff', '--no-color', '--no-index', '-U1', '--', old, path]); execFile('git', safe.args, { cwd: repo.path, env: safe.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) => done(stdout || '')) })
    return out
  } finally { if (temp) rmSync(temp, { recursive: true, force: true }) }
}
const showFile = async (repo: Repo, rev: string, path: string) => (await rawCommand('git', ['show', rev + ':' + path], repo.path)) ?? ''

export function say(repo: Repo, threadId: string | undefined, messages: ChatMessage[], title: string) {
  const existing = threadId ? threads(repo).find(item => item.id === threadId) : undefined
  const thread: Thread = existing ?? { id: randomUUID(), title, provider: getSettings().profile.provider, created: new Date().toISOString(), messages: [] }
  saveThread(repo, { ...thread, messages: [...thread.messages.map(message => message.next ? { ...message, next: undefined } : message), ...messages] })
  return thread.id
}

const filesSentence = (files: PublishFile[]) => {
  // sc-std-published: a colors change's class edits are named together, "and the class edits in 13 files"
  const edited = files.filter(file => file.classes !== undefined)
  const names = files.filter(file => edited.length < 2 || file.classes === undefined).map(file => file.path === systemFile ? file.path : file.path + (file.what.startsWith('line ') ? ', ' + file.what.split(' · ')[0] : ''))
  if (edited.length > 1) names.push('the class edits in ' + plural(edited.length, 'file'))
  return plural(files.length, 'file') + ': ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0])
}

/** Where both sides changed the same lines (sc-states-3, Conflict) */
export const conflictText = (preview: { base?: string; conflict: string[] }) => (preview.base ?? 'main') + ' changed ' + preview.conflict.join(' and ') + ' on the same lines. Nothing was merged.'

/** gh or git could not reach GitHub at all (sc-states-3, Offline) */
const unreachable = (error: unknown) => /could not resolve host|unable to access|failed to connect|network is unreachable|connection (refused|reset|timed out)|timed out|dial tcp|error connecting|no route to host|temporary failure in name resolution/i.test((error as Error)?.message ?? '')
export const reach = async <T>(work: () => Promise<T>): Promise<T> => { try { return await work() } catch (error) { throw unreachable(error) ? new Error('Couldn’t reach GitHub. Your change is saved here.') : error } }

/** Update from main (D037): bring main's new commits in, keeping the applied changes. Stops, changing nothing, on a conflict. */
export async function updateFromMain(repo: Repo, threadId?: string, quiet = false) {
  const started = Date.now()
  const preview = await previewPublish(repo)
  if (preview.blocked) throw new Error(preview.blocked.text)
  if (!preview.behind) return { pulled: 0, preview, thread: threadId }
  if (preview.conflict.length) throw Object.assign(new Error(conflictText(preview)), { preview })
  const ours = await declarDirty(repo)
  const texts = await merged(repo, preview.touching, preview.head!, preview.upstream!)
  const keep = new Map(ours.filter(path => existsSync(join(repo.path, path))).map(path => [path, readFileSync(join(repo.path, path), 'utf8')]))
  // Set our edits aside, move to main, then write them back (merged with main's edits where main touched the same file)
  if (ours.length) await git(repo.path, 'stash', 'push', '--include-untracked', '-m', 'declar: applied changes', '--', ...ours)
  try { await git(repo.path, 'merge', '--ff-only', preview.upstream!) }
  catch (error) { if (ours.length) await git(repo.path, 'stash', 'pop'); throw new Error('Declar couldn’t move to the latest ' + preview.base + ': ' + (error as Error).message.split('\n')[0]) }
  // An applied change that was never committed (an import's .declar/system.json) went into the stash with its folder: make the
  // folder again before writing it back
  for (const [path, text] of keep) { mkdirSync(dirname(join(repo.path, path)), { recursive: true }); writeFileSync(join(repo.path, path), texts.find(item => item.path === path)?.text ?? text) }
  for (const path of ours) if (!keep.has(path)) rmSync(join(repo.path, path), { force: true })
  if (ours.length) await git(repo.path, 'stash', 'drop')
  const n = preview.behind
  let thread = threadId
  const after = await previewPublish(repo)
  // Declar's own pull request was merged and main now has everything applied here: the pulled commits are that merge
  // (sc-publish-up-to-date, build questions 16 Dec 00:15 item 2)
  const last = publicationState(repo)
  const merge = last?.merged && last.number && !after.files.length && !after.behind ? last : undefined
  if (merge) savePublication(repo, { ...merge, synced: true })
  if (!quiet && merge) {
    const compare = 'https://github.com/' + preview.slug + '/compare/' + preview.head!.slice(0, 12) + '...' + preview.upstream!.slice(0, 12)
    thread = say(repo, threadId, [{ role: 'user', text: 'Update from main.' }, {
      role: 'assistant', seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), text: 'Pulled ' + plural(n, 'commit') + ' from ' + preview.base + ', PR #' + merge.number + ' among them. This copy now matches ' + preview.base + '.',
      next: [{ icon: 'git-commit', label: 'See the ' + plural(n, 'commit'), action: 'url:' + compare }]
    }], 'Update from main')
  } else if (!quiet) {
    const touched = preview.touching
    const where = touched.length ? (n === 1 ? 'It edits ' : 'They edit ') + touched.join(' and ') + ' elsewhere, so your change still applies as reviewed.' : ours.length ? (n === 1 ? 'It doesn’t' : 'They don’t') + ' touch the files your change edits.' : ''
    const compare = 'https://github.com/' + preview.slug + '/compare/' + preview.head!.slice(0, 12) + '...' + preview.upstream!.slice(0, 12)
    thread = say(repo, threadId, [{ role: 'user', text: 'Update from main.' }, {
      // How long the update took, as a run's (sc-updated-from-main: "4s")
      role: 'assistant', seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), text: ['Pulled ' + plural(n, 'commit') + ' from ' + preview.base + '.', where, preview.files.length ? 'Ready to publish.' : ''].filter(Boolean).join(' '),
      next: [...(preview.files.length ? [{ icon: 'git-pull-request', label: 'Publish', action: 'publish' }] : []), { icon: 'git-commit', label: 'See the ' + plural(n, 'commit'), action: 'url:' + compare }]
    }], 'Update from main')
  }
  return { pulled: n, preview: after, thread }
}

/** D114 (sc-publish-redraft-running): "Redraft “<title>” on the latest main." from Publish's conflict. Declar reads main's
 *  version of the files main changed on the same lines and gives the agent the lines the applied change edits there, as main has
 *  them, so the redraft's code edits read main's lines. undefined when main no longer conflicts. */
export async function redraftOnMain(repo: Repo, title: string) {
  const preview = await previewPublish(repo).catch(() => undefined)
  if (!preview?.conflict.length || !preview.upstream) return undefined
  const base = preview.base ?? 'main'
  const item = workspace(repo).proposals.filter(p => p.status === 'applied' && p.title === title).pop()
  const said: string[] = []
  for (const path of preview.conflict) {
    const lines = (await showFile(repo, preview.upstream, path)).split(/\r?\n/)
    const at = item?.changes.flatMap(change => change.kind === 'code' && change.id === path && change.value ? change.value.edits.map(edit => edit.line) : []) ?? []
    for (const n of at) said.push(base + '’s ' + path + ' line ' + n + ' reads: ' + (lines[n - 1] ?? ''))
    if (!at.length) said.push(base + '’s ' + path + ' (data): ' + lines.slice(0, 600).join('\n'))
  }
  return { upstream: preview.upstream, text: base + ' changed ' + preview.conflict.join(' and ') + ' on the same lines as the applied change “' + title + '”, so it can’t be merged. Draft it again as a new change on ' + base + '’s version of those files: each code edit’s line and before text must read as ' + base + ' has them. The applied change stays applied.\n' + said.join('\n') }
}

/** D114: before a redraft made on main's files is applied, this copy moves to main: the files it edits take main's text (the
 *  applied change's edits there are what the redraft replaces), then Update from main brings the rest in. */
export async function moveToMain(repo: Repo, proposal: Proposal) {
  const preview = await previewPublish(repo)
  if (preview.blocked) throw new Error(preview.blocked.text)
  if (!preview.behind || !preview.upstream) return
  for (const path of new Set(proposal.changes.flatMap(change => change.kind === 'code' ? [change.id] : []))) writeFileSync(join(repo.path, path), await showFile(repo, preview.upstream, path))
  await updateFromMain(repo, undefined, true)
}

/** Update from main asked for in the conversation (build questions, 14 Dec 14:47): when it fails, nothing changes and Declar says
 *  why in its error line, with the next step as its button. Never a browser alert. */
export async function updateFromMainInThread(repo: Repo, threadId?: string) {
  try { return await updateFromMain(repo, threadId) }
  catch (error) {
    const preview = (error as { preview?: PublishPreview }).preview
    const message = (error as Error).message
    const again = { icon: 'arrow-counter-clockwise', label: 'Try again', action: 'update-main' }
    const [text, next] = unreachable(error) || /^Couldn’t reach GitHub/.test(message) ? ['Couldn’t reach GitHub, so nothing was updated.', [again]]
      : preview?.conflict.length ? [(preview.base ?? 'main') + ' changed the same lines as your change in ' + preview.conflict.join(' and ') + ', so nothing was merged.',
        [{ icon: 'arrow-square-out', label: 'Open on GitHub', action: 'url:https://github.com/' + preview.slug + '/compare/' + preview.head!.slice(0, 12) + '...' + preview.upstream!.slice(0, 12) }]]
      : [message.split('\n')[0], [again]]
    const thread = say(repo, threadId, [{ role: 'user', text: 'Update from main.' }, { role: 'assistant', text, error: true, failed: true, at: new Date().toISOString(), next }], 'Update from main')
    return { pulled: 0, failed: text, thread }
  }
}

const branchName = (title: string) => 'declar/' + (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'system') + '-' + randomUUID().slice(0, 6)

const noteLines = (notes: string[]) => notes.map(line => '- ' + line)
function body(items: Proposal[], files: PublishFile[]) {
  const notes = [...new Set(items.flatMap(item => item.prNotes ?? []))]
  return ['Drafted and reviewed in Declar.', '', ...items.map(item => '- **' + item.title + '**: ' + item.rationale.replace(/\s+/g, ' ')), '', ...files.map(file => '- `' + file.path + '`: ' + file.what), ...(notes.length ? ['', ...noteLines(notes)] : [])].join('\n')
}

/** Opens a draft pull request with every applied change, or adds them to Declar's open one (mode "update"). */
export async function publish(repo: Repo, input: { title: string; digest: string; mode: 'new' | 'update'; update?: boolean; thread?: string; leaveOut?: boolean }, lead = '') {
  settleStyles()
  // An edit to the system file Declar didn't make is reviewed before anything goes out (fix 2)
  assertApprovedOnDisk(repo)
  if (active.has(repo.id)) throw new Error('Publish is already running for this project.')
  active.add(repo.id)
  const started = Date.now()
  try {
    let preview = await previewPublish(repo)
    if (preview.digest !== input.digest) throw new Error('Something changed since you opened this. The files are updated; review them, then publish.')
    if (preview.blocked) throw new Error(preview.blocked.text)
    if (preview.behind) {
      if (!input.update) throw new Error(preview.base + ' moved since you opened this. Update from main first.')
      preview = (await updateFromMain(repo, input.thread, true)).preview
    }
    const update = input.mode === 'update' && preview.open
    // D134 (sc-publish-leave-out): the branch's own commits stay out; the pull request starts from main with only the change's files
    const leave = !update && !!input.leaveOut && !!preview.from && !!preview.ahead
    // Update #N carries what differs from that pull request's branch; a new one carries what differs from main
    const files = update ? preview.openFiles ?? preview.files : preview.files
    const notes = update ? preview.notes ?? [] : []
    if (!files.length && !notes.length) throw new Error(update ? 'Pull request #' + preview.open!.number + ' already has these files as they are here.' : 'There’s nothing to publish: apply a change first.')
    const title = input.title.trim().slice(0, 200) || preview.title || 'Update design system'
    const temp = mkdtempSync(join(tmpdir(), 'declar-pr-'))
    const checkout = join(temp, 'checkout')
    // The branch reached GitHub but the pull request didn't (states-4, Half done): the retry uses the same branch
    const last = publicationState(repo)
    const retry = !update && last && !last.number && !last.merged && last.repo === preview.slug ? last.branch : undefined
    const branch = update ? preview.open!.branch : retry ?? branchName(title)
    let created = false
    // Only the description changes: no branch, no commit (sc-publish-update)
    if (files.length) try {
      if (update) await git(repo.path, 'fetch', '--no-tags', 'origin', 'refs/heads/' + branch)
      await git(repo.path, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', checkout, update ? 'FETCH_HEAD' : preview.ahead && !leave ? preview.head! : preview.upstream!)
      created = true
      for (const file of files) {
        const target = resolve(checkout, file.path)
        if (!target.startsWith(checkout + sep) || [dirname(target), target].some(path => existsSync(path) && lstatSync(path).isSymbolicLink())) throw new Error(file.path + ' must be a regular file inside the repository.')
        mkdirSync(dirname(target), { recursive: true })
        // Checked again as the file is copied: an edit made since the preview doesn't go out unreviewed
        if (file.path === systemFile) assertApprovedOnDisk(repo)
        // Left out, a file the branch's commits also edit would carry their lines along with the change's: say so instead
        if (leave && await git(repo.path, 'diff', '--quiet', preview.upstream!, preview.head!, '--', file.path).then(() => false, () => true))
          throw new Error(preview.from + '’s commits also edit ' + file.path + ', so the change can’t go without them. Take them along, or publish from ' + preview.base + '.')
        // A component file that was undone after it was published goes from the branch too
        if (!existsSync(join(repo.path, file.path))) { rmSync(target, { force: true }); continue }
        writeFileSync(target, readFileSync(join(repo.path, file.path)))
      }
      const paths = files.map(file => file.path)
      await git(checkout, 'add', '--', ...paths)
      const changed = await git(checkout, 'diff', '--cached', '--name-only').then(out => !!out)
      if (!changed && !update) throw new Error('main already has these files as they are here. There’s nothing to publish.')
      if (changed) await git(checkout, '-c', 'core.hooksPath=/dev/null', 'commit', '-m', title, '--', ...paths)
      await reach(() => git(checkout, '-c', 'core.hooksPath=/dev/null', 'push', 'origin', (retry ? '+' : '') + 'HEAD:refs/heads/' + branch))
    } finally {
      if (created) await git(repo.path, 'worktree', 'remove', '--force', checkout).catch(() => undefined)
      rmSync(temp, { recursive: true, force: true })
    }
    const items = workspace(repo).proposals.filter(item => preview.proposals.includes(item.id))
    let number: number, url: string
    if (update) {
      ({ number, url } = preview.open!)
      if (notes.length) await reach(() => gh(repo, ['pr', 'edit', String(number), '--repo', preview.slug!, '--body', [preview.open!.body ?? '', ...noteLines(notes)].join('\n').trim()], 45000))
    }
    else {
      savePublication(repo, { branch, repo: preview.slug!, base: preview.base!, revision: readSystem(repo).revision, thread: input.thread })
      try { url = await gh(repo, ['pr', 'create', '--repo', preview.slug!, '--draft', '--base', preview.base!, '--head', branch, '--title', title, '--body', body(items, files)], 45000) }
      catch { throw new Error('The branch ' + branch + ' is on GitHub, but the pull request wasn’t created. Publish again to create it.') }
      url = url.split('\n').filter(Boolean).pop()!
      number = Number(url.match(/\/pull\/(\d+)/)?.[1])
      if (!number) throw new Error('GitHub didn’t return the pull request’s number.')
    }
    // D129: Declar opens every pull request as a draft; an update keeps the stage GitHub has
    const draft = update ? proposalsOf(repo).find(item => item.published?.number === number)?.published?.draft : true
    markPublished(repo, preview.proposals, { number, url, state: 'open', branch, ...(draft === undefined ? {} : { draft }), ...(leave ? { left: { from: preview.from!, commits: preview.ahead! } } : !update ? { took: preview.ahead ?? 0 } : {}) })
    const text = update && !files.length ? 'Updated pull request #' + number + '’s description: ' + notes.join('; ') + '. The code doesn’t change.'
      : (update ? 'Updated pull request #' + number + ' with ' : 'Opened draft pull request #' + number + ' with ') + (!update && preview.ahead && !leave ? 'your ' + plural(preview.ahead, 'commit') + ' and ' : '') + filesSentence(files) + (notes.length ? ', and its description' : '') + '. ' + (leave ? 'Your ' + plural(preview.ahead!, 'commit') + ' on ' + preview.from + (preview.ahead === 1 ? ' isn’t in it. ' : ' aren’t in it. ') : '') + 'Nothing changes on ' + preview.base + ' until you merge it.'
    const thread = say(repo, input.thread, [{ role: 'user', text: 'Publish it.' }, {
      // How long Publish took, beside Declar's name like a run's (sc-publish-focus-done: "9s")
      role: 'assistant', text: lead + text, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), next: [{ icon: 'arrow-square-out', label: 'Open on GitHub', action: 'url:' + url }, ...(update ? [] : [{ icon: 'git-pull-request', label: 'Ready for review', action: 'ready:' + number }])]
    }], title)
    savePublication(repo, { branch, repo: preview.slug!, base: preview.base!, revision: readSystem(repo).revision, number, url, thread })
    return { number, url, updated: !!update, thread }
  } finally { active.delete(repo.id) }
}

/** D115 (sc-publish-no-remote-done): an app's repo goes on GitHub as it is on main, then the applied changes open pull request #1
 *  as usual. The repo is created with your sign-in; nothing is committed on main here. */
async function appRepo(repo: Repo, input: { owner: string; name: string; visibility: 'private' | 'public'; thread?: string }, preview: PublishPreview) {
  if (!/^[\w.-]+$/.test(input.owner) || !/^[\w.-]+$/.test(input.name) || /^\.+$/.test(input.name)) throw new Error('A repo name can use letters, numbers, ., - and _.')
  const slug = input.owner + '/' + input.name
  const branch = await git(repo.path, 'rev-parse', '--abbrev-ref', 'HEAD')
  await reach(() => gh(repo, ['repo', 'create', slug, input.visibility === 'public' ? '--public' : '--private', '--source', repo.path, '--remote', 'origin', '--push'], 120000))
  const created = 'Created ' + slug + ' on GitHub, ' + (input.visibility === 'public' ? 'public' : 'private') + ', and pushed ' + branch + '. '
  active.delete(repo.id)
  const next = await previewPublish(repo)
  if (!next.files.length) {
    const thread = say(repo, input.thread, [{ role: 'user', text: 'Publish it.' }, { role: 'assistant', text: created.trim(), next: [{ icon: 'arrow-square-out', label: 'Open on GitHub', action: 'url:https://github.com/' + slug }] }], 'Publish to GitHub')
    return { url: 'https://github.com/' + slug, slug, thread }
  }
  const opened = await publish(repo, { title: preview.title, digest: next.digest, mode: 'new', thread: input.thread }, created)
  return { url: opened.url, slug, thread: opened.thread }
}

/** Ready for review: the draft pull request becomes a normal one, on GitHub. */
export async function markReady(repo: Repo, number: number) {
  const slug = await slugOf(repo)
  if (!slug) throw new Error('This repo has no GitHub remote.')
  await gh(repo, ['pr', 'ready', String(number), '--repo', slug])
  setPublishedState(repo, number, 'open', false)
  // Said where it was asked, and the button goes: pressed, it changed nothing on screen (journey sims round 2, Ana)
  const action = 'ready:' + number
  const thread = threads(repo).find(item => item.messages.some(message => message.next?.some(next => next.action === action)))
  if (thread) saveThread(repo, { ...thread, messages: [...thread.messages.map(message => message.next?.some(next => next.action === action) ? { ...message, next: message.next.filter(next => next.action !== action) } : message),
    { role: 'assistant', text: 'Pull request #' + number + ' is ready for review on GitHub. GitHub lets the people who watch ' + slug + ' know; send the link to whoever should review it.' }] })
  return { ready: true }
}

/** Looks at Declar's last pull request; once it's merged, its changes read Merged and Declar says so in its conversation. */
export async function pullRequestState(repo: Repo) {
  const pending = publicationState(repo)
  if (!pending?.number || pending.merged) return { state: pending?.merged ? 'done' : undefined }
  const slug = await slugOf(repo)
  if (!slug) return { state: undefined }
  const pr = await gh(repo, ['pr', 'view', String(pending.number), '--repo', slug, '--json', 'state,isDraft']).then(JSON.parse).catch(() => undefined)
  // Another look ended first, while GitHub answered this one: what it recorded stands. A slow "open" from before the close landed
  // after it, and Changes read "published as PR #3" for good, since a closed pull request is never looked at again
  const now = publicationState(repo)
  if (now?.number !== pending.number || now.merged) return { state: 'done' }
  // D129: marked ready (or back to draft) on GitHub shows on the change page too
  if (pr?.state === 'OPEN' && typeof pr.isDraft === 'boolean') setPublishedState(repo, pending.number, 'open', pr.isDraft)
  if (!pr || pr.state === 'OPEN') return { state: 'open' }
  const state = pr.state === 'MERGED' ? 'merged' as const : 'closed' as const
  setPublishedState(repo, pending.number, state)
  savePublication(repo, { ...pending, merged: true })
  // Closed without merging (sc-publish-closed): the change is still applied here, so Publish carries it again
  if (state === 'closed') say(repo, pending.thread, [{ role: 'assistant', text: 'PR #' + pending.number + ' was closed without merging. Your change is still applied here, so you can publish it again.', at: new Date().toISOString(),
    next: [{ icon: 'git-pull-request', label: 'Publish', action: 'publish' }, ...(pending.url ? [{ icon: 'arrow-square-out', label: 'Open PR #' + pending.number, action: 'url:' + pending.url }] : [])] }], 'Publish to GitHub')
  if (state === 'merged') {
    const preview = await previewPublish(repo).catch(() => undefined)
    const behind = preview?.behind ?? 0
    const touch = preview?.touching.length ? ', and ' + (behind === 1 ? 'it touches ' : 'they touch ') + preview.touching.join(' and ') : ''
    const text = 'PR #' + pending.number + ' was merged.' + (behind ? ' ' + pending.base + ' has ' + plural(behind, 'new commit') + touch + '. Bring ' + (behind === 1 ? 'it' : 'them') + ' in before you publish again?' : '')
    // A colors change merged with nothing new on main (sc-std-published): say what main has now, and capture the app again
    // so the same message says whether anything moved (sc-std-preview-merged)
    const all = proposalsOf(repo), shipped = all.filter(item => item.published?.number === pending.number)
    const roles = shipped.flatMap(item => item.origin?.kind === 'color-roles' ? [...item.origin.roles.map(role => role.name), ...(item.origin.values && namesIn(item.origin.values) ? item.origin.values.names.map(v => v.name) : [])] : [])
    if (!behind && roles.length) {
      const named = roles.length > 2 ? roles.slice(0, 2).join(', ') + ' and the other ' + plural(roles.length - 2, 'role') : roles.join(' and ')
      const said = text + ' ' + (pending.base ?? 'main') + ' has version ' + versionOf(all) + ', and your app reads ' + named + '.'
      const run = importRun(repo)
      if (run?.captures.some(c => c.status === 'done')) try { captureAgain(repo, pending.thread, true, { number: pending.number, text: said }); return { state } } catch { /* a capture is running: say it without one */ }
      say(repo, pending.thread, [{ role: 'assistant', text: said, at: new Date().toISOString() }], 'Publish to GitHub')
      return { state }
    }
    say(repo, pending.thread, [{ role: 'assistant', text, at: new Date().toISOString(), ...(behind ? { next: [{ icon: 'arrows-clockwise', label: 'Update from main', action: 'update-main' }, { icon: 'git-commit', label: 'See the ' + plural(behind, 'commit'), action: 'url:https://github.com/' + slug + '/compare/' + preview!.head!.slice(0, 12) + '...' + preview!.upstream!.slice(0, 12) }] } : {}) }], 'Pull request #' + pending.number)
  }
  return { state }
}
