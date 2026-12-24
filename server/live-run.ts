// The app's components, live: one closed copy at a time, for the project whose components are being looked at. Nothing starts by
// itself the first time: the person is told that Declar runs a copy of the app and that their agent writes an example for each
// component, and says yes once per project. After that only new or changed components get an example.
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { providerNames } from '../shared/workspace.ts'
import { applyChanges, type System } from '../shared/system.ts'
import { importRun, repoFiles } from './adopt.ts'
import { canBox } from './box.ts'
import { textTurn } from './composer.ts'
import { allDrawn, appOf, exampleInstructions, examplePrompt, keepExamples, keptExamples, failedExample, packagesOf, takeExamples, wantedExamples } from './examples.ts'
import { type Door, frameAt, kindOf, NotLive, openDoor, runCopy, type Copy } from './live.ts'
import { liveDoc } from './live-doc.ts'
import { getSettings, readData, readSystem, writeData, workspace } from './store.ts'

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8)
const eachTurn = 10, atOnce = 5, turnMs = 10 * 60_000, idleMs = 10 * 60_000
type Run = { repo: string; state: 'starting' | 'ready' | 'failed'; why?: string; detail?: string; writing: boolean; /** What went wrong while examples were written: the components that have one still show */ trouble?: string; copy?: Copy; stop: AbortController; asked: number }
let door: Door | undefined, now: Run | undefined

/** The system's components, with the ones an import has found and the person hasn't approved yet: theirs show in the import too */
function componentsNow(repo: Repo): System {
  const { system } = readSystem(repo), found = importRun(repo)?.proposal
  if (!found) return system
  try { const item = workspace(repo).proposals.find(p => p.id === found); return item?.status === 'pending' ? applyChanges(system, item.changes) : system } catch { return system }
}
/** The app the components belong to, in a repo that may hold several: the folder of the nearest package that names a framework */
export function appRoot(repo: Repo, sources: string[]) {
  const roots = repoFiles(repo, ['package.json', '**/package.json'], 1_000_000).map(f => posix.dirname(f)).map(d => d === '.' ? '' : d)
    .filter(root => { const own = packagesOf(repo, root); return ['next', 'vite', 'react-scripts'].some(name => own.has(name)) })
  const holds = (root: string) => sources.filter(s => !root || s.startsWith(root + '/')).length
  return roots.sort((a, b) => holds(b) - holds(a) || b.length - a.length)[0] ?? ''
}
const rootOf = (repo: Repo) => appRoot(repo, Object.values(componentsNow(repo).components).map(c => c.source))

/** Opened once with Declar: its own page names this address as the only one it may frame */
export async function openLive(page: () => string) { door ??= await openDoor(page); return door.origin }
export const liveOrigin = () => door?.origin

export function liveState(repo: Repo) {
  const run = now?.repo === repo.id ? now : undefined, kept = keptExamples(repo), wanted = wantedExamples(repo, componentsNow(repo))
  if (run) run.asked = Date.now()
  return {
    state: run?.state ?? 'off' as const, agreed: agreed(repo), shut: canBox(), agent: providerNames[getSettings().profile.provider],
    ...(run?.why ? { why: run.why } : {}), ...(run?.detail ? { detail: run.detail } : {}), ...(run?.trouble ? { trouble: run.trouble } : {}),
    /** One frame that draws many, each where Declar's page says */ ...(run?.state === 'ready' && door ? { tiles: frameAt(door, { tiles: true }) } : {}),
    writing: !!run?.writing, waiting: wanted.map(w => w.id),
    components: Object.fromEntries([...Object.entries(kept.not).map(([id, n]) => [id, { why: n.why }]), ...Object.entries(kept.made).map(([id, e]) => [id, { v: hashOf(e.code), takes: !!e.takes, ...(e.more?.length ? { more: e.more.map(m => m.title) } : {}), ...(e.width ? { width: e.width } : {}), ...(run?.state === 'ready' && door ? { frame: frameAt(door, { name: id }) } : {}) }])]) as Record<string, { why?: string; /** Changes when its example does */ v?: string; takes?: boolean; more?: string[]; width?: number; frame?: string }>
  }
}

/** What a component's page shows beside it */
export const liveDetail = (repo: Repo, id: string) => liveDoc(repo, componentsNow(repo), id)
/** `yes` is the person's own answer to the question before the first run */
type Yes = { yes?: string; /** Said knowing that this computer can't close the copy off */ open?: true }
const agreed = (repo: Repo) => { const said = readData<Yes>(repo, 'live.json', {}); return !!said.yes && (canBox() || !!said.open) }
export function startLive(repo: Repo, yes = false, open = false) {
  if (!door) throw new Error('Declar is still starting. Try again.')
  if (yes) writeData(repo, 'live.json', { yes: new Date().toISOString(), ...(open ? { open } : {}) })
  if (!agreed(repo)) throw new Error('Declar runs a copy of your app to show its components. Say yes to that first.')
  if (now?.repo === repo.id && now.state !== 'failed') { if (!now.writing) void write(repo, now); return liveState(repo) }
  stopLive()
  const run: Run = { repo: repo.id, state: 'starting', writing: false, stop: new AbortController(), asked: Date.now() }
  now = run
  void begin(repo, run)
  return liveState(repo)
}
async function begin(repo: Repo, run: Run) {
  try {
    // An app that can't run costs the person no agent usage
    kindOf(repo, rootOf(repo))
    void write(repo, run)
    const copy = await runCopy(repo, rootOf(repo), () => allDrawn(keptExamples(repo).made), door!, run.stop.signal, !!readData<Yes>(repo, 'live.json', {}).open, (id, why) => { failedExample(repo, id, why); void write(repo, run) })
    if (run.stop.signal.aborted) return copy.stop()
    run.copy = copy
    run.state = 'ready'
    watch(run)
  } catch (error) {
    if (run.stop.signal.aborted) return
    run.state = 'failed'
    run.why = error instanceof NotLive ? error.message : 'the copy of your app didn’t start'
    run.detail = (error as { detail?: string }).detail ?? (error instanceof NotLive ? undefined : (error as Error).message)
    run.stop.abort()
  }
}
/** Examples for the components that have none, or that changed since: the agent is asked for nothing else */
async function write(repo: Repo, run: Run, round = 0) {
  if (run.writing && !round) return
  run.writing = true
  try {
    const root = rootOf(repo), wanted = wantedExamples(repo, componentsNow(repo)), app = appOf(repo, root), turns: (typeof wanted)[] = []
    for (let i = 0; i < wanted.length; i += eachTurn) turns.push(wanted.slice(i, i + eachTurn))
    run.trouble = undefined
    const next = async () => {
      for (let turn; !run.stop.signal.aborted && (turn = turns.shift());) try {
        const some = turn, made = takeExamples(repo, root, some, await textTurn(repo, getSettings().profile.provider, examplePrompt(some, app), exampleInstructions, [], turnMs, run.stop.signal))
        if (run.stop.signal.aborted) return
        // One place at a time in the file, and an example that failed before makes room for the one that works
        keepExamples(repo, had => { const drop = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([id]) => !some.some(w => w.id === id))); return { made: { ...drop(had.made), ...made.made }, not: { ...drop(had.not), ...made.not } } })
      } catch (error) { run.trouble = (error as Error).message }
    }
    await Promise.all(Array.from({ length: Math.min(atOnce, turns.length) }, next))
    // What failed, for the agent or for Declar, gets its second try with the reason
    if (!round && !run.trouble && !run.stop.signal.aborted && wantedExamples(repo, componentsNow(repo)).length) await write(repo, run, 1)
  } catch (error) { run.trouble = (error as Error).message } finally {
    // The new examples are built before anyone waits for them
    if (!round && run.state === 'ready' && !run.stop.signal.aborted) try { await door?.before?.() } catch { /* the page asks again */ }
    run.writing = false
  }
}
/** What Declar's page heard from a frame: the component stopped with an error, or drew nothing */
export function failedLive(repo: Repo, id: string, why: string) {
  if (now?.repo !== repo.id || now.state !== 'ready') return liveState(repo)
  failedExample(repo, id, why)
  void write(repo, now)
  return liveState(repo)
}
/** A copy nobody looks at is closed: no page asked how it is, and no frame was drawn */
function watch(run: Run) {
  const timer = setInterval(() => {
    if (now !== run) return clearInterval(timer)
    if (Date.now() - Math.max(run.asked, door?.seen ?? 0) > idleMs) { clearInterval(timer); stopLive() }
  }, 30_000)
  timer.unref()
}
export function stopLive(repo?: { id: string }) {
  if (!now || repo && now.repo !== repo.id) return
  now.stop.abort(); now.copy?.stop(); now = undefined
}
export function closeLive() { stopLive(); door?.close(); door = undefined }
