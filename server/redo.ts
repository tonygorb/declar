// Rejections are worked first (design D103, sc-review-redo, sc-review-rejected; design answer 14 Dec 09:20). Reject starts Declar's
// turn at once in the same conversation: the note, its spot and the screen go to the agent, which drafts one pending change. The
// draft is captured in a preview copy of the app (a temporary git worktree with the draft applied, its dev script run on a free
// port, the app's own node_modules linked, never written to) and the screen is back In review with Approve and apply. When the
// agent can't run or drafts nothing, the screen stays Rejected with the reason and the conversation offers Try again.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { inside, windows } from './platform.ts'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { applyChanges, modesOf, type Proposal } from '../shared/system.ts'
import type { ChatMessage, ComposerEvent, Repo } from '../shared/workspace.ts'
import { browser, captureDir, devScript, shoot, startApp, viewport, type Running } from './capture.ts'
import { diffBox, readPng, type Box, type ChangedFile } from './compare.ts'
import { formatLike } from './format.ts'
import { importRun, pixelsOf, probeFor, update, type Capture, type ImportRun } from './adopt.ts'
import { readReview } from './review.ts'
import { codeEdits, dataPath, gitSync, proposalsOf, readSource, readSystem, systemFile } from './store.ts'

/** A screen's redo: the draft it made and its preview capture, or why it couldn't run */
export type Redo = {
  at: string; proposal?: string
  /** The agent couldn't run or drafted nothing: the screen stays Rejected, "not redone: <reason>" (sc-review-rejected) */ failed?: string
  /** The draft's capture in the preview copy, in the captures folder (After, "Declar's draft") */ file?: string; pixels?: string
  /** The preview couldn't run: In review all the same, After says why (design answer 14 Dec 09:20, 1) */ unpreviewed?: string
  box?: Box; before?: string; after?: string; why?: string; files?: ChangedFile[]
}

/** What Declar adds to the agent's turn: the rejection, as data, and what to do with it */
export function redoBrief(capture: Capture, note: string, spot?: { x: number; y: number }) {
  return [
    'The person rejected the screen ' + capture.name + ' (' + capture.path + ', ' + capture.mode + ') on Screens, with this note' + (spot ? ', pinned at ' + Math.round(spot.x * 100) + '% across and ' + Math.round(spot.y * 100) + '% down the screen' : '') + ': ' + JSON.stringify(note),
    'Fix the rejection first: draft one pending change that fixes what the note says, with the smallest edit to the app’s code or tokens that does it. Read the code to find where.',
    'Begin your reply with "Fixing your rejection first." then say in one or two sentences what the draft changes and where. Declar captures the draft in a copy of your app itself; never say you captured or tested it, and never send the person to Changes: they review it on the screen. Write nothing while you work: one short answer at the end.',
    'End your answer with one last line, exactly: Before: <a few words on what the note says is wrong on the screen> · After: <a few words on what the draft makes it look like>. Sentence case, no full stop.'
  ].join('\n')
}

/** The two captions the redo's answer ends with (design answer 14 Dec 13:25): Before from the note, After from what the draft does.
 *  The line comes off the reply; none, and both captions are the mode alone. */
export function captionsOf(text: string) {
  const m = /\n?[ \t]*Before:\s*(.+?)\s*[·|]\s*After:\s*(.+?)\s*$/i.exec(text.trimEnd())
  const clean = (words: string) => words.trim().replace(/^["“]|["”]$/g, '').replace(/[.\s]+$/, '').slice(0, 60)
  return m && clean(m[1]) && clean(m[2]) ? { text: text.trimEnd().slice(0, m.index).trimEnd(), before: clean(m[1]), after: clean(m[2]) } : { text }
}

const opening = 'Fixing your rejection first.'
/** The redo's reply as sc-review-redo words it: "Fixing your rejection first." once, never "Review it in Changes" (the person
 *  reviews it on the screen), and, once the preview is captured, that the app is unchanged until they approve */
export function redoReply(text: string, previewed: boolean) {
  const at = text.indexOf(opening)
  let reply = at < 0 ? text : text.slice(0, at + opening.length) + text.slice(at + opening.length).split(opening).join('')
  reply = reply.replace(/[^.!?\n]*\b[Rr]eview (it|the (draft|change)) (in|on) (the )?Changes( page)?\b[^.!?\n]*[.!?]?/g, '').replace(/[ \t]{2,}/g, ' ').trim()
  return previewed ? reply.replace(/([^.!?])$/, '$1.') + ' I captured it in a copy of your app, so your app is unchanged until you approve.' : reply
}

const freePort = () => new Promise<number>((done, fail) => {
  const server = createServer()
  server.once('error', fail)
  server.listen(0, '127.0.0.1', () => { const port = (server.address() as { port: number }).port; server.close(() => done(port)) })
})

/** The app's packages, linked one by one into the preview copy: its tools resolve as in the app, while what a dev server writes
 *  into node_modules (Vite's .vite, Next's cache) lands in the copy, never in the app's own folder */
function linkPackages(from: string, to: string) {
  if (!existsSync(from)) return
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) if (!['.vite', '.cache', '.vite-temp'].includes(name)) linkOne(join(from, name), join(to, name))
}
// Windows links folders without asking for admin rights only as junctions, and can't link files that way
function linkOne(from: string, to: string) {
  if (!windows) symlinkSync(from, to)
  else if (statSync(from).isDirectory()) symlinkSync(from, to, 'junction')
  else copyFileSync(from, to)
}
/** Takes the links out before the copy is removed: an older Git for Windows follows a junction and would empty the app's own folder */
function unlinkPackages(dir: string) {
  if (!windows || !existsSync(dir)) return
  for (const name of readdirSync(dir)) if (lstatSync(join(dir, name)).isSymbolicLink()) unlinkSync(join(dir, name))
}

/** Captures the draft in a preview copy of the app: HEAD plus the app's uncommitted edits, the draft applied, the dev script on a
 *  free port (PORT; the address is read from what it prints). The copy is removed afterwards, whatever happened. */
export async function previewDraft(repo: Repo, run: ImportRun, capture: Capture, proposal: Proposal, signal: AbortSignal) {
  const dev = devScript(repo, run.script)
  if (!dev) throw new Error('this app has no dev script to run a copy of')
  mkdirSync(join(dataPath, 'runtime'), { recursive: true })
  const dir = join(dataPath, 'runtime', 'preview-' + randomUUID())
  gitSync(repo.path, 'worktree', 'add', '--detach', dir, 'HEAD')
  let app: Running | undefined
  let instance: Awaited<ReturnType<typeof browser>> | undefined
  try {
    const edits = execFileSync('git', ['diff', '--binary', 'HEAD'], { cwd: repo.path, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (edits.trim()) execFileSync('git', ['apply', '--whitespace=nowarn'], { cwd: dir, input: edits })
    linkPackages(join(repo.path, 'node_modules'), join(dir, 'node_modules'))
    const copy = { ...repo, path: realpathSync(dir) }
    for (const [path, text] of codeEdits(copy, proposal.changes)) writeFileSync(path, text)
    if (proposal.changes.some(change => change.kind !== 'code')) writeFileSync(join(copy.path, systemFile), formatLike(applyChanges(readSystem(repo).system, proposal.changes), readSource(repo).raw))
    app = await startApp(copy, dev, signal, 60000, { PORT: String(await freePort()) })
    instance = await browser(repo)
    const context = await instance.newContext({ viewport, deviceScaleFactor: 1 })
    const modes = run.source.modes.length > 1 ? run.source.modes : modesOf(readSystem(repo).system)
    const file = 'redo-' + capture.id + '.png', at = join(captureDir(dataPath, repo), file)
    await shoot(context, new URL(capture.path, app.url).href, at, capture.mode !== (modes[0] || 'Light'), probeFor(repo, run).probe)
    return { file, pixels: pixelsOf(at) }
  } finally {
    await instance?.close().catch(() => undefined)
    app?.stop()
    unlinkPackages(join(dir, 'node_modules'))
    try { gitSync(repo.path, 'worktree', 'remove', '--force', dir) } catch { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* Windows still holds it; it is in the temp folder */ } try { gitSync(repo.path, 'worktree', 'prune') } catch { /* nothing to prune */ } }
  }
}

/** The draft's code lines as "What changes" shows them: the line above, the line it replaces, its new lines, the line below */
export function draftFiles(repo: Repo, proposal: Proposal): ChangedFile[] {
  return proposal.changes.flatMap(change => {
    if (change.kind !== 'code' || !change.value) return []
    const path = resolve(repo.path, change.id)
    const text = inside(path, repo.path) && existsSync(path) ? readFileSync(path, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/) : []
    const lines: ChangedFile['lines'] = []
    let added = 0, removed = 0, shift = 0
    for (const edit of [...change.value.edits].sort((a, b) => a.line - b.line)) {
      const before = edit.before.split('\n'), after = edit.after.split('\n')
      if (edit.line > 1 && text[edit.line - 2] !== undefined) lines.push({ a: edit.line - 1, b: edit.line - 1 + shift, mark: ' ', text: text[edit.line - 2] })
      before.forEach((line, i) => lines.push({ a: edit.line + i, mark: '-', text: line }))
      after.forEach((line, i) => lines.push({ b: edit.line + shift + i, mark: '+', text: line }))
      const below = edit.line - 1 + before.length
      shift += after.length - before.length
      if (text[below] !== undefined) lines.push({ a: below + 1, b: below + 1 + shift, mark: ' ', text: text[below] })
      added += after.length; removed += before.length
    }
    const first = Math.min(...change.value.edits.map(edit => edit.line))
    return [{ path: change.id, added, removed, lines, note: (change.value.edits.length === 1 ? 'line ' + first : plural(change.value.edits.length, 'edit')) + ' · ' + proposal.title }]
  })
}
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')

/** Why the redo couldn't run, as the conversation and the screen say it: "Claude Code needs you to sign in" */
const reasonOf = (message: string) => message.split('\n')[0].replace(/[.\s]+$/, '').slice(0, 140)

/** The redo didn't happen: the screen stays Rejected with the reason, the reply says so and offers Try again (sc-review-rejected) */
export function failRedo(repo: Repo, id: string, answer: Pick<ChatMessage, 'text' | 'next' | 'error' | 'proposals' | 'bare'>, why: string) {
  const reason = reasonOf(why)
  const capture = importRun(repo)?.captures.find(item => item.id === id)
  update(repo, id, { redo: { at: new Date().toISOString(), failed: reason } })
  answer.text = 'I couldn’t redo ' + (capture?.name ?? 'this screen') + ': ' + reason + '. ' + (/sign in/i.test(reason) ? 'Sign in and try again' : 'Try again') + ', or fix it in your code and capture again.'
  answer.next = [{ icon: 'arrow-counter-clockwise', label: 'Try again', action: 'redo:' + id }]
  answer.error = false
  answer.bare = true
  answer.proposals = []
}

/** After the agent's turn: its draft, captured in a preview copy, puts the screen back In review */
export async function finishRedo(repo: Repo, id: string, answer: ChatMessage, emit: (event: ComposerEvent) => void, signal: AbortSignal) {
  const run = importRun(repo), capture = run?.captures.find(item => item.id === id)
  if (!run || !capture) return failRedo(repo, id, answer, 'This capture is gone. Capture again.')
  const proposal = proposalsOf(repo).find(item => item.id === answer.proposals?.at(-1) && item.status === 'pending')
  if (!proposal) return failRedo(repo, id, answer, 'no change was drafted')
  const note = readReview(repo).screens.find(item => item.path === capture.path && item.mode === capture.mode)?.rejected?.note ?? ''
  const redo: Redo = { at: new Date().toISOString(), proposal: proposal.id, files: draftFiles(repo, proposal),
    why: (note ? note.replace(/\s*$/, '').replace(/([^.!?])$/, '$1.') + ' ' : '') + 'Declar drafted a fix: ' + proposal.rationale.trim() + ' It was captured in a copy of your app; Approve applies it to your app.',
    // The captions say the state each picture shows (sc-review-redo: "Dark · the Surface card blends in"), never a commit title
    // From the answer's last line, or both the mode alone (design answer 14 Dec 13:25)
    before: capture.mode, after: capture.mode }
  const said = captionsOf(answer.text)
  answer.text = said.text
  if (said.before && said.after) Object.assign(redo, { before: capture.mode + ' · ' + said.before, after: capture.mode + ' · ' + said.after })
  emit({ type: 'activity', text: 'Capturing the draft in a preview' })
  try {
    const shot = await previewDraft(repo, run, capture, proposal, signal)
    const dir = captureDir(dataPath, repo)
    const was = capture.file ? readPng(join(dir, capture.file)) : undefined, now = readPng(join(dir, shot.file))
    const box = was && now ? diffBox(was, now) : undefined
    Object.assign(redo, shot, box ? { box } : {})
    answer.preview = 'Captured in a preview · back In review'
    answer.text = redoReply(answer.text, true)
  } catch (error) {
    redo.unpreviewed = reasonOf((error as Error).message)
    answer.preview = 'Couldn’t preview this draft · back In review'
    answer.text = redoReply(answer.text, false)
  }
  update(repo, id, { redo })
}
