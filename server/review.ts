// The data layer of "Review your app" (design D103, research/app-review-loop.md section 4), with no UI yet: each screen's approved
// baseline, a rejection with its reason, and how far the repo has moved since the last capture. Approvals live in the repo
// (.declar/review.json: screen, mode, commit, approved image fingerprint, note) so a teammate who clones sees the same states;
// the images stay on this computer, as captures do today. Every call here is a person's act or a read: nothing approves itself.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { replaceFile } from './platform.ts'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Repo } from '../shared/workspace.ts'
import { captureDir } from './capture.ts'
import { dataPath, gitSync } from './store.ts'

export const reviewFile = '.declar/review.json'

const sha = z.string().regex(/^[0-9a-f]{7,64}$/)
const mark = z.object({ commit: sha.optional(), pixels: z.string().regex(/^[0-9a-f]{64}$/), at: z.string(), by: z.string().max(70).optional() })
const screen = z.object({
  path: z.string().min(1).max(2048), mode: z.string().min(1).max(80),
  /** The last capture a person approved: the baseline (Chromatic: "baselines only update when changes are accepted") */
  approved: mark.optional(),
  /** The capture a person rejected, with the reason; it stays rejected while the screen captures the same pixels */
  rejected: mark.extend({ note: z.string().max(2000), spot: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional() }).optional()
})
const reviewSchema = z.object({ version: z.literal(1), screens: z.array(screen) })
export type Review = z.infer<typeof reviewSchema>
export type ScreenReview = z.infer<typeof screen>
export type ReviewState = 'approved' | 'in-review' | 'rejected'
/** A screen's state on Screens: its review state, or New, a page captured that has no baseline yet (D104, sc-review-big) */
export type ScreenState = ReviewState | 'new'

/** A page's name from its path when it has no title: its last part, "Home" for the root */
export const nameOf = (path: string) => {
  const last = path.replace(/^#?\//, '').split(/[/#?]/).filter(Boolean).pop()
  return last ? last.replace(/[-_]+/g, ' ').replace(/^\w/, c => c.toUpperCase()) : 'Home'
}
/** What a capture record carries for the review (server/adopt.ts Capture) */
export type Captured = { path: string; /** The address kept for it outside this computer, when its own holds the person's data: the code's own (/invoices/:id) */ known?: string; mode: string; status: string; file?: string; commit?: string; pixels?: string; marks?: { findings: { label: string }[] }
  /** Declar's redo of a rejection (server/redo.ts): its pending draft puts the screen back In review */ redo?: { proposal?: string; failed?: string; at?: string }; /** Not reviewed on its own (shared/workspace.ts listed) */ beside?: boolean }

/** The repo's HEAD, or undefined in a repo with no commit yet */
export function headCommit(repo: Pick<Repo, 'path'>) {
  try { return gitSync(repo.path, 'rev-parse', 'HEAD') } catch { return undefined }
}

export function readReview(repo: Pick<Repo, 'path'>): Review {
  const path = join(repo.path, reviewFile)
  if (!existsSync(path)) return { version: 1, screens: [] }
  return reviewSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
}

function writeReview(repo: Pick<Repo, 'path'>, review: Review) {
  const path = join(repo.path, reviewFile), temp = path + '.' + randomUUID() + '.tmp'
  mkdirSync(join(repo.path, '.declar'), { recursive: true })
  // Sorted, so the file diffs cleanly in a pull request
  const screens = [...review.screens].sort((a, b) => a.path.localeCompare(b.path) || a.mode.localeCompare(b.mode))
  writeFileSync(temp, JSON.stringify(reviewSchema.parse({ version: 1, screens }), null, 2) + '\n')
  replaceFile(temp, path)
}

/** The address a screen goes by in the repo and in what an agent reads */
export const knownAs = (capture: Pick<Captured, 'path' | 'known'>) => capture.known ?? capture.path
type Named = Pick<Captured, 'path' | 'known' | 'mode'>
const same = (a: Named, b: Named) => knownAs(a) === knownAs(b) && a.mode === b.mode
/** What the review file says of a screen */
export const entryOf = (review: Review, capture: Named) => review.screens.find(item => same(item, capture))

/** A screen's state from its latest capture: Approved while it captures the approved pixels (Percy carries approval forward),
 *  Rejected while it captures the rejected ones, In review when it differs from both. Undefined before any approval (the doc:
 *  captures carry no state until the import is applied). */
export function reviewState(review: Review, capture: Captured): ReviewState | undefined {
  const entry = review.screens.find(item => same(item, capture))
  if (!entry || !capture.pixels) return undefined
  if (entry.rejected && entry.rejected.pixels === capture.pixels) return 'rejected'
  if (entry.approved && entry.approved.pixels === capture.pixels) return 'approved'
  return entry.approved || entry.rejected ? 'in-review' : undefined
}

/** Where a screen's approved image is kept on this computer, so Before survives Capture again overwriting the capture */
export function baselineFile(repo: Pick<Repo, 'id'>, capture: Named) {
  const slug = (knownAs(capture) + '--' + capture.mode).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 160) || 'root'
  return join(captureDir(dataPath, repo as Repo), 'baselines', slug + '.png')
}

/** Check's findings on a screen's approved capture, as labels; none known for a baseline approved before they were kept */
export function baselineFindings(repo: Pick<Repo, 'id'>, capture: Named): string[] | undefined {
  try { return z.object({ findings: z.array(z.string()) }).parse(JSON.parse(readFileSync(baselineFile(repo, capture).replace(/\.png$/, '.json'), 'utf8'))).findings } catch { return undefined }
}

function done(capture: Captured): asserts capture is Captured & { pixels: string; file: string } {
  if (capture.status !== 'done' || !capture.file || !capture.pixels) throw new Error('That screen has no capture to review. Capture it first.')
}

/** The approved capture shows a page behind the person's sign-in, or can't be told; one from before Declar could sign in doesn't */
export function baselineMember(repo: Pick<Repo, 'id'>, capture: Named) {
  try { return JSON.parse(readFileSync(baselineFile(repo, capture).replace(/\.png$/, '.json'), 'utf8')).member === true } catch { return true }
}

/** A person approves a capture: it becomes the baseline, and a rejection of it, if any, is cleared */
export function approveScreen(repo: Pick<Repo, 'id' | 'path'>, capture: Captured, by?: string) {
  done(capture)
  const file = baselineFile(repo, capture)
  mkdirSync(join(file, '..'), { recursive: true })
  copyFileSync(join(captureDir(dataPath, repo as Repo), capture.file), file)
  // Check's findings on the approved capture, so a later capture can say which went away and which are new (sc-review-compare)
  writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify({ findings: (capture.marks?.findings ?? []).map(f => f.label), member: !!(capture as { member?: boolean }).member }) + '\n')
  const review = readReview(repo)
  const approved = { ...(capture.commit ? { commit: capture.commit } : {}), pixels: capture.pixels, at: new Date().toISOString(), ...(by ? { by } : {}) }
  const others = review.screens.filter(item => !same(item, capture))
  writeReview(repo, { version: 1, screens: [...others, { path: knownAs(capture), mode: capture.mode, approved }] })
  return approved
}

/** A person rejects a capture with a reason (and optionally the spot it is about, as a fraction of the screen). The baseline
 *  stays as it was. */
export function rejectScreen(repo: Pick<Repo, 'path'>, capture: Captured, note: string, spot?: { x: number; y: number }, by?: string) {
  done(capture)
  if (!note.trim()) throw new Error('Say why, so Declar can fix it.')
  const review = readReview(repo)
  const entry = review.screens.find(item => same(item, capture))
  const rejected = { ...(capture.commit ? { commit: capture.commit } : {}), pixels: capture.pixels, at: new Date().toISOString(), note: note.trim(), ...(spot ? { spot } : {}), ...(by ? { by } : {}) }
  const others = review.screens.filter(item => !same(item, capture))
  writeReview(repo, { version: 1, screens: [...others, { path: knownAs(capture), mode: capture.mode, ...(entry?.approved ? { approved: entry.approved } : {}), rejected }] })
  return rejected
}

/** The commits since the last capture, newest first: "Your app changed since the last capture · 1 commit · 8e7908b Make the
 *  hero art follow Dark". Undefined when HEAD is the captured commit, or nothing was captured with a commit. A capture whose
 *  commit is no longer an ancestor of HEAD (history rewritten) counts every commit since their common point. */
export function sinceCapture(repo: Pick<Repo, 'path'>, captures: Captured[], limit = 20) {
  const last = captures.filter(item => item.status === 'done' && item.commit).map(item => item.commit!)
  const head = headCommit(repo)
  if (!last.length || !head) return undefined
  // Every capture of one run shares its commit; a later single retry can be newer. The newest one that HEAD contains wins.
  const contained = [...new Set(last)].filter(commit => { try { gitSync(repo.path, 'merge-base', '--is-ancestor', commit, head); return true } catch { return false } })
  const ahead = (commit: string) => Number(gitSync(repo.path, 'rev-list', '--count', commit + '..' + head))
  const base = contained.sort((a, b) => ahead(a) - ahead(b))[0] ?? last[0]
  if (base === head) return undefined
  let from = base
  try { gitSync(repo.path, 'merge-base', '--is-ancestor', base, head) } catch { try { from = gitSync(repo.path, 'merge-base', base, head) } catch { return undefined } }
  const count = Number(gitSync(repo.path, 'rev-list', '--count', from + '..' + head))
  const log = gitSync(repo.path, 'log', '--format=%H%x09%s', '-n', String(limit), from + '..' + head)
  const commits = log ? log.split('\n').map(line => { const [hash, ...subject] = line.split('\t'); return { commit: hash, short: hash.slice(0, 7), subject: subject.join('\t') } }) : []
  return { from: base, head, count, commits }
}

/** The first baseline (D103): an applied import's captures are Approved, as Chromatic's first build. Screens that already
 *  have a review entry keep it. */
export function approveAll(repo: Pick<Repo, 'id' | 'path'>, captures: (Captured & { id?: string })[], by?: string) {
  const known = readReview(repo).screens
  for (const capture of captures) if (!capture.beside && capture.status === 'done' && capture.file && capture.pixels && !known.some(item => same(item, capture))) approveScreen(repo, capture, by)
}

/** Approve all (D104, sc-review-big; Chromatic accepts a whole build in one click): every screen In review or New keeps its new
 *  capture as the baseline, and the Not found ones leave the review. Rejected screens stay as they are: their note waits. */
export function approveWaiting(repo: Pick<Repo, 'id' | 'path'>, captures: (Captured & { id: string })[], by?: string) {
  const { states, gone } = reviewOf(repo, captures)
  for (const capture of captures) if (states[capture.id] === 'in-review' || states[capture.id] === 'new') approveScreen(repo, capture, by)
  if (gone.length) { const review = readReview(repo); writeReview(repo, { version: 1, screens: review.screens.filter(item => !gone.some(g => g.path === item.path && g.mode === item.mode)) }) }
}

/** Approve and apply on a redo whose preview couldn't run (design answer 14 Dec 09:20, 1): the draft is applied and the screen
 *  captured in the app, so the rejection no longer stands; the next capture is In review against the approved baseline */
export function clearRejected(repo: Pick<Repo, 'path'>, capture: Named) {
  const review = readReview(repo)
  writeReview(repo, { version: 1, screens: review.screens.map(item => same(item, capture) ? { path: item.path, mode: item.mode, ...(item.approved ? { approved: item.approved } : {}) } : item) })
}

/** What Screens reads: each capture's state, and the commits since the last capture (sc-review-behind). A rejected screen whose
 *  redo drafted a change still pending is back In review (sc-review-redo); one whose redo couldn't run stays Rejected with its
 *  reason (sc-review-rejected). notes: each rejected screen's note, spot and time, pinned on After. */
export function reviewOf(repo: Pick<Repo, 'path'>, captures: (Captured & { id: string })[], pending: string[] = []) {
  let review: Review
  try { review = readReview(repo) } catch { return { states: {} as Record<string, ScreenState>, notes: {}, since: undefined, gone: [], known: false } }
  const states: Record<string, ScreenState> = {}
  const notes: Record<string, { note: string; at: string; spot?: { x: number; y: number } }> = {}
  for (const capture of captures) {
    if (capture.beside) continue
    const state = reviewState(review, capture)
    // D104 (Chromatic: a new story has no baseline yet): a page captured in a project that reviews, with no baseline, is New
    if (!state) { if (review.screens.length && capture.status === 'done' && capture.pixels && !review.screens.some(item => same(item, capture))) states[capture.id] = 'new'; continue }
    const redone = state === 'rejected' && !!capture.redo?.proposal && !capture.redo.failed && pending.includes(capture.redo.proposal)
    states[capture.id] = redone ? 'in-review' : state
    const rejected = state === 'rejected' && review.screens.find(item => same(item, capture))?.rejected
    if (rejected) notes[capture.id] = { note: rejected.note, at: rejected.at, ...(rejected.spot ? { spot: rejected.spot } : {}) }
  }
  let since: ReturnType<typeof sinceCapture>
  try { since = sinceCapture(repo, captures, 5) } catch { since = undefined }
  // D104 (Chromatic: a removed story): an approved page the last capture didn't reach is Not found, shown with its baseline.
  // Only once every page is captured, so a capture that is still finding pages doesn't count the rest as gone.
  const first = captures[0]?.mode
  const gone = captures.some(c => c.status === 'waiting' || c.status === 'capturing') ? [] : review.screens
    .filter(item => item.approved && !captures.some(capture => same(item, capture)))
    .map(item => ({ path: item.path, mode: item.mode, name: nameOf(item.path) + (first && item.mode !== first ? ', ' + item.mode : '') }))
  // The project has review states at all: Screens keeps its review filters while a capture runs (usability review-7654ad5)
  return { states, notes, since, gone, known: review.screens.length > 0 }
}
