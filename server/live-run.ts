// The app's components, live: one closed copy at a time, for the project whose components are being looked at. Nothing starts by
// itself the first time: the person is told that Declar runs a copy of the app and that their agent writes an example for each
// component, and says yes once per project. After that only new or changed components get an example.
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Repo } from '../shared/workspace.ts'
import { providerNames } from '../shared/workspace.ts'
import { applyChanges, writeCss, type System } from '../shared/system.ts'
import { importRun, repoFiles } from './adopt.ts'
import { canBox } from './box.ts'
import { managerOf } from './capture.ts'
import { withoutSecrets } from '../shared/left-out.ts'
import { textTurn } from './composer.ts'
import { allDrawn, appOf, exampleInstructions, examplePrompt, keepExamples, keptExamples, failedExample, packagesOf, takeExamples, versionsOf, wantedExamples } from './examples.ts'
import { type Door, frameAt, kindOf, NotLive, openDoor, runCopy, type Copy, type Stuck } from './live.ts'
import { liveDoc } from './live-doc.ts'
import { getSettings, readData, readSystem, writeData, workspace } from './store.ts'

const eachTurn = 10, atOnce = 5, turnMs = 10 * 60_000, idleMs = 10 * 60_000
type Run = { repo: string; state: 'starting' | 'ready' | 'failed'; why?: string; stuck?: Stuck; detail?: string; writing: boolean; /** What went wrong while examples were written: the components that have one still show */ trouble?: string; copy?: Copy; stop: AbortController; asked: number }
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

const installLine = (repo: Repo) => { let pkg = {}; try { pkg = JSON.parse(readFileSync(join(repo.path, 'package.json'), 'utf8')) } catch { /* npm then */ } return managerOf(repo, pkg) + ' install' }
/** What the person's own agent is asked when the copy doesn't start. It never asks for a sign-in to be switched off */
export function startRequest(stuck: Stuck | undefined, detail?: string) {
  const said = detail ? withoutSecrets(detail).trim().slice(-800) : ''
  return (stuck === 'signin'
    ? 'Declar shows this app’s components in a copy of the app that runs without its keys and without anyone signed in. In that copy every address is sent to another page first, like a sign-in, so it can’t open its own page at /declar-live.\n\nFind what sends /declar-live away, such as middleware, and make it leave that one address alone in development only. Don’t turn off or weaken the sign-in for any page of the app.'
    : 'Declar shows this app’s components in a copy of the app that runs without its keys (.env files aren’t copied). The copy didn’t start.' + (said ? ' It said:\n' + said : '') + '\n\nFind the cause and fix it in the code, so the dev server starts and opens a page without those keys. Keep what the app does. Don’t hide the error, and don’t turn off or weaken the sign-in or any other check.\nIf the cause is a setting this computer doesn’t have, like a key or a database address, don’t make one up. Tell me its name and where to add it.')
    + '\nWhen you’re done, start the dev server once, check that it opens, and tell me what was wrong.'
}
/** Why one can't be shown, in the few words its tile has room for (design, 24 Dec 11:45Z), and whether a fix could help */
export function shortly(why: string): { say: string; fix: boolean } {
  if (/^nothing to draw/i.test(why)) return { say: 'It has nothing to draw', fix: false }
  if (/^(The example|The agent|It drew nothing)/.test(why)) return { say: 'I couldn’t write an example for it', fix: true }
  if (notLoaded.test(why)) return { say: 'It stopped with an error', fix: true }
  if (/must be used within|\bprovider\b|\bcontext\b|\bstore\b/i.test(why)) return { say: 'It needs something only your app sets up', fix: true }
  if (/\b(data|database|server|fetch\w*|api|quer(y|ies)|session)\b/i.test(why)) return { say: 'It needs data from your app’s server', fix: true }
  return /error|undefined|null|not a function|not found|Can.t|Cannot|kept the page busy|can’t be built|Its code didn’t load|Invalid/i.test(why) ? { say: 'It stopped with an error', fix: true } : { say: 'I couldn’t write an example for it', fix: true }
}

export function liveState(repo: Repo) {
  const run = now?.repo === repo.id ? now : undefined, kept = keptExamples(repo), wanted = wantedExamples(repo, componentsNow(repo)), versions = versionsOf(allDrawn(kept.made)), holds = run?.state === 'ready' && door ? run.copy?.holds() ?? {} : {}
  if (run) run.asked = Date.now()
  return {
    state: run?.state ?? 'off' as const, agreed: agreed(repo), shut: canBox(), agent: providerNames[getSettings().profile.provider],
    why: run?.why, stuck: run?.why ? run.stuck : undefined, detail: run?.detail, trouble: run?.trouble,
    install: run?.why && run.stuck === 'packages' ? installLine(repo) : undefined,
    /** For the person's own agent, where a change in the app could help */
    request: run?.why && (run.stuck === 'start' || run.stuck === 'signin') ? startRequest(run.stuck, run.detail) : undefined,
    /** One frame that draws many, each where Declar's page says */ ...(run?.state === 'ready' && door ? { tiles: frameAt(door, { tiles: true }) } : {}),
    writing: !!run?.writing, waiting: wanted.map(w => w.id),
    components: Object.fromEntries([
      // The agent couldn't be asked: its tile says so too, never nothing
      ...(run?.state === 'ready' && !run.writing && run.trouble ? wanted.map(w => [w.id, { why: run.trouble, cant: shortly('The agent') }]) : []),
      ...Object.entries(kept.not).filter(([, n]) => n.last || !run?.trouble || run.writing).map(([id, n]) => [id, { why: n.why, ...(n.last ? { cant: { ...shortly(n.why), ...(n.asked ? { tried: true as const } : {}) } } : {}) }]), ...Object.entries(kept.made).map(([id, e]) => [id, { v: versions[id], takes: !!e.takes, ...(e.more?.length ? { more: e.more.map(m => m.title) } : {}), ...(e.width ? { width: e.width } : {}), ...(door && holds[id] === versions[id] ? { frame: frameAt(door, { name: id }) } : {}) }])]) as Record<string, { why?: string; /** Both tries failed: what its tile says */ cant?: { say: string; fix: boolean; /** One more try was asked for, and failed too: what is left is the app's code */ tried?: true }; /** Changes when its example does */ v?: string; takes?: boolean; more?: string[]; width?: number; frame?: string }>
  }
}

/** What a component's page shows beside it */
export const liveDetail = (repo: Repo, id: string) => liveDoc(repo, componentsNow(repo), id)
/** `yes` is the person's own answer to the question before the first run */
type Yes = { yes?: string; /** Said knowing that this computer can't close the copy off */ open?: true }
const agreed = (repo: Repo) => { const said = readData<Yes>(repo, 'live.json', {}); return !!said.yes && (canBox() || !!said.open) }
/** The agent that would write the examples, when one yes can start the app and the copy for its components (sc-adopt-permission):
 *  never where the copy can't run or isn't closed off, which asks for its own yes on Components */
export function asksLive(repo: Repo) {
  if (!canBox() || agreed(repo)) return
  try { kindOf(repo, rootOf(repo)); return wantedExamples(repo, componentsNow(repo)).length ? providerNames[getSettings().profile.provider] : undefined } catch { return }
}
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
    const copy = await runCopy(repo, rootOf(repo), () => allDrawn(keptExamples(repo).made), door!, run.stop.signal, !!readData<Yes>(repo, 'live.json', {}).open, (id, why) => { failedExample(repo, id, why); void write(repo, run) }, () => writeCss(componentsNow(repo)))
    if (run.stop.signal.aborted) return copy.stop()
    run.copy = copy
    run.state = 'ready'
    watch(run)
    // Examples that came while the app started
    if (run.writing) void copy.fresh(); else void write(repo, run)
  } catch (error) {
    if (run.stop.signal.aborted) return
    run.state = 'failed'
    run.stuck = error instanceof NotLive ? error.stuck : 'start'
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
        // Those that are done show while the rest are written
        void run.copy?.fresh()
      } catch (error) { run.trouble = (error as Error).message }
    }
    await Promise.all(Array.from({ length: Math.min(atOnce, turns.length) }, next))
    // What failed, for the agent or for Declar, gets its second try with the reason
    if (!round && !run.trouble && !run.stop.signal.aborted && wantedExamples(repo, componentsNow(repo)).length) await write(repo, run, 1)
  } catch (error) { run.trouble = (error as Error).message } finally {
    // The new examples are built before anyone waits for them
    if (!round) { await run.copy?.fresh(); run.writing = false }
  }
  // One that failed as it was built, or in the page meanwhile, still has its second try. Each has only the one, so this ends
  if (!round && run.state === 'ready' && !run.trouble && !run.stop.signal.aborted && wantedExamples(repo, componentsNow(repo)).length) await write(repo, run)
}
/** What Declar's page heard from a frame: the component stopped with an error, or drew nothing */
export async function failedLive(repo: Repo, id: string, why: string, /** The example it drew: a page that was older says nothing about the one there is now */ v?: string) {
  if (now?.repo !== repo.id || now.state !== 'ready' || v && v !== versionsOf(allDrawn(keptExamples(repo).made))[id]) return liveState(repo)
  // A file that didn't load isn't the example's fault: a busy computer is enough. The page has opened it again by now, and the copy
  // says whether a file is really broken. When none is, the agent isn't asked
  const run = now
  if (notLoaded.test(why) && run.copy?.unloaded) {
    const broken = await run.copy.unloaded(id).catch(() => undefined)
    if (now !== run || !broken) return liveState(repo)
    why = broken
  }
  failedExample(repo, id, why)
  void write(repo, run)
  return liveState(repo)
}
const notLoaded = /dynamically imported module|importing a module script|Its code didn’t load/i
/** "Ask Declar to fix": the agent writes the example once more, with what went wrong. Only a person asks for this, once for each */
export function againLive(repo: Repo, ids: string[]) {
  if (now?.repo !== repo.id || now.state !== 'ready') return liveState(repo)
  keepExamples(repo, had => ({ ...had, not: Object.fromEntries(Object.entries(had.not).map(([id, n]) => { if (!ids.includes(id) || !n.last || n.asked) return [id, n]; const { last: _, ...rest } = n; return [id, { ...rest, asked: true as const }] })) }))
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
