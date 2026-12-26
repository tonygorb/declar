// First run (design flow "First run", tools/more.py first_launch): a welcome that asks nothing, then one conversation with
// four questions (your name, agent, repo, how to start; #199, D057) and the result as area cards. Modeled on Surf's walked onboarding.
import { previewColors, previewRoles } from './preview-roles.ts'
import { here, lastPart, onMac, shortPath, terminal } from '../../shared/platform.ts'
import { Chips, PlusMenu, ShownItems, imageTypes, importAccept, isImage, readImage, useAddFilesKey, type Attached } from './composer-parts.tsx'
import { fileImportApi, uploads, type Summary, type Upload } from './figma.tsx'
import { orPdfs, pdfAccept, figmaLinkLine, isFigmaLink, isPdf, linkReference, pdfReference, refusedLine } from './references.tsx'
import { cloneElement, isValidElement, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { holds, providerNames, providers, waitingFirst, type Connections, type Provider, type Reference, type Repo, type Shown, type Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { AgentMark, Brand, Icon, Logo, RepoTile, Tile, tileColor } from './icons.tsx'
import { css, fontOf, gotReferences, modesLine, plural, px, tokensIn } from './model.ts'
import { Mark, cx } from './shell.tsx'

// The agents Declar runs (card 12 Dec 21:18), in the design's order (more.AGENTS), with the plan each signs in with
const plans: Record<Provider, string> = { claude: 'your Claude plan', codex: 'your ChatGPT plan', opencode: 'any model provider', grok: 'your xAI account' }
const engines = providers.map(id => ({ id, name: providerNames[id], plan: plans[id] }))
const home = shortPath

export function Welcome({ onStart }: { onStart: () => void }) {
  return <div className="ob obw"><div className="top"><span className="sp" style={{ flex: 1 }} /></div>
    <div className="wc"><span className="obmark"><Logo size={30} /></span>
      <h1>Welcome to Declar</h1>
      <p>Your app's design system, kept in its repo. You and your agent change it; you approve every change.</p>
      <button className="d-btn primary big" onClick={onStart}>Get started</button></div>
  </div>
}

// Declar's answer streams in (D012): each word fades up out of a soft blur, 240 ms ease-out, one after another. What you can
// pick fades up once the words are in. Only a new turn animates; prefers-reduced-motion shows it at once (app.css).
const WORD = 22
function Words({ text, from = 0, wait = 0 }: { text: string; from?: number; wait?: number }) {
  return <>{text.split(/(\s+)/).map((part, i) => /^\s+$/.test(part) ? part : <span key={i} className="sw" style={{ animationDelay: wait + (from + i / 2) * WORD + 'ms' }}>{part}</span>)}</>
}
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

// Declar's turn: context in ink-2, a closing question on its own line (more._say)
function Say({ text, children, wait = 0 }: { text: string; children?: ReactNode; /** set by sequenced(): when this turn starts */ wait?: number }) {
  const match = /^(.*[.;])\s+([^.;]*\?)$/.exec(text)
  const after = wait + wordsIn(text) * WORD + 120
  return <div className="d-turn obturn"><div className="d-meta" style={wait ? { animationDelay: wait + 'ms' } : undefined}><Mark /><b>Declar</b></div>
    <div className="d-ans">{match ? <><p className="ctx"><Words text={match[1]} wait={wait} /></p><p className="q"><Words text={match[2]} from={wordsIn(match[1])} wait={wait} /></p></> : <p><Words text={text} wait={wait} /></p>}</div>
    {children && <div className="obin" style={{ animationDelay: after + 'ms' }}>{children}</div>}</div>
}
/** How long a turn takes to arrive: its words, then its picks fading up (240 ms) */
const sayTime = (text: string, picks: boolean) => wordsIn(text) * WORD + 120 + (picks ? 240 : 0)
/** Declar's turns that follow each other with nothing of yours between play in order (15 Dec 21:30): each one starts when
 *  the one before has finished, its picks included, after the 240 ms beat the first run keeps between steps */
function sequenced(turns: ReactNode[]) {
  let end = -1
  return turns.map(turn => {
    if (!isValidElement<{ text: string; children?: ReactNode; wait?: number }>(turn) || turn.type !== Say) { end = -1; return turn }
    const wait = end < 0 ? 0 : end + 240
    end = wait + sayTime(turn.props.text, !!turn.props.children)
    return wait ? cloneElement(turn, { wait }) : turn
  })
}
const Pick = ({ label, children }: { label: string; children: ReactNode }) => <div className="pick"><span className="plab">{label}</span>{children}</div>
const Pk = ({ mark, title, line, right, onClick, disabled }: { mark: ReactNode; title: string; line: ReactNode; right?: ReactNode; onClick?: () => void; disabled?: boolean }) =>
  <button className="pk" onClick={onClick} disabled={disabled}><span className="ti">{mark}</span><span><b>{title}</b><small>{line}</small></span><span>{right}</span><span className="chev"><Icon name="caret-right" size={14} /></span></button>
const Ok = ({ text }: { text: string }) => <span className="st2"><Icon name="check-circle" size={14} />{text}</span>
// Your answers are what you said, not buttons (D108: to change one, say so, and Declar asks again at the end)
const You = ({ text }: { text: string; onClick?: () => void }) => <div className="d-you obyou">{text}</div>
const REC = <span className="rec">Best fit</span>

const pause = (ms: number) => new Promise(done => setTimeout(done, Math.max(0, ms)))
type Start = 'code' | 'blank' | 'library' | 'figma' | 'references'
/** What the person brought to Figma or references in the first run: the import's files, or the references to draft from */
export type Brought = { items: Shown[]; files: Upload[]; read: Summary } | { items: Shown[]; references: Reference[] }
  /** Words typed at the way step: Start blank with them as the brief (card 15 Dec 20:02; sc-first-run-typed) */
  | { brief: string }
// Figma and references ask in the conversation, then open the project at the import's or the draft's own work (sc-first-run-
// figma-ask, -refs-ask; build questions 15 Dec 19:15, 19:25)
const asks = {
  figma: { line: 'Drop your .fig file here, or choose it with +. I read it on ' + here + '; nothing is uploaded.', placeholder: 'Drop your .fig file here' },
  references: { line: 'Show me a few apps or sites whose look you like. Paste links, or drop screenshots' + orPdfs + ' here, then send.', placeholder: 'Paste links or drop screenshots' + orPdfs }
}
const counted = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
/** A folder name from a file's own name: "Fluent 2 Web" is fluent-2-web */
const slug = (name: string) => name.toLowerCase().replace(/\.fig$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
const starts: Record<Start, { title: string; line: string; mark: () => ReactNode }> = {
  code: { title: 'Import from code', line: 'Turn the styles already in the repo into tokens. You review each one.', mark: () => <Tile icon="file-code" color={tileColor.code} /> },
  // Start blank in the app's own folder (build questions 15 Dec 15:30): its second row, after Import from code
  blank: { title: 'Start blank', line: 'Ignore the current styles; describe the look and I draft it as one change', mark: () => <Tile icon="plus" color={tileColor.blank} /> },
  library: { title: 'Start from the Library', line: 'Duplicate an open system, such as Primer or Tailwind CSS', mark: () => <Tile icon="books" color={tileColor.library} /> },
  figma: { title: 'Import from Figma', line: 'Variables, modes and components from a .fig file', mark: () => <Brand name="figma-color" size={18} /> },
  references: { title: 'Start from references', line: (onMac ? 'Links, screenshots or PDFs' : 'Links or screenshots') + '; Declar drafts one system to review', mark: () => <Tile icon="images" color={tileColor.references} /> }
}

// The step lives in the address (#/first/1 to 5), so the browser's Back and Forward move between the questions, and a
// reload keeps the answers it can: the name and the agent are the profile's, a repo has to be picked again.
// Step -1 is the name (design first-name), 0 the agent, 1 the repo, 2 the way in, 3 the result.
// The app answer, kept in this tab so a reload on the way question keeps it (sessionStorage: gone with the tab)
type KeptApp = { path?: string; picked?: string; skipped?: boolean | 'tools' }
const keepApp = (kept: KeptApp) => { try { sessionStorage.setItem('declar.firstrun.app', JSON.stringify(kept)) } catch { /* private mode: a reload asks again */ } }
const keptApp = (): KeptApp | undefined => { try { return JSON.parse(sessionStorage.getItem('declar.firstrun.app') || 'null') ?? undefined } catch { return undefined } }

export function FirstRun({ connections, provider, onProvider, you, onName, onEnd, at, go, noAgent, onSkipAgent, current, noGit, onRecheck, onFiles }: {
  /** D101: + > Add files on first run opens a .fig or tokens file as an import, as Home does */ onFiles?: (files: { file: File; path: string }[]) => void
  connections?: Connections; provider: Provider; onProvider: (provider: Provider, model?: string) => void; you: string; onName: (name: string) => unknown
  /** The repo Declar was started in (its id is empty when that folder isn't a Git repo); it is the Best fit */
  current?: Repo
  /** Declar was started in an app's folder that Git doesn't keep yet: the app question says what to do, as choosing it would */
  noGit?: string
  /** Reads the agents again: after Install or Sign in, the rows catch up without a reload */
  onRecheck: () => void
  // D068: no step is a gate. The agent can wait for the first message; the repo for the first thing that must be written.
  noAgent?: boolean; onSkipAgent: () => void
  /** The first run is over: Home (the app skipped), a way (with no app, it makes a new system in a folder of its own, as on
   *  Home), or the app itself (Skip for now, or Import from code's Open) */
  onEnd: (to: 'home' | 'app' | Start, repo?: Repo, brought?: Brought) => Promise<void>
  at: number; go: (step: number, replace?: boolean) => void
}) {
  const step = Math.max(-1, Math.min(3, at - 2))
  // A reload sends the page back to the question it lost (go(n, true) replaces the entry it was on); answering it again
  // restores that entry in place, so Back doesn't meet the same question twice (stress re-run, 13 Dec)
  const bounced = useRef(0)
  const setStep = (next: number) => { const to = next + 2; if (bounced.current === to) { bounced.current = 0; go(to, true) } else go(to) }
  const back = (to: number) => { bounced.current = at; go(to, true) }
  const [agent, setAgent] = useState<Provider | 'none' | undefined>(() => at > 2 ? (noAgent ? 'none' : provider) : undefined)
  const [repos, setRepos] = useState<(Repo & { modified: number; stack?: string })[]>()
  const [repo, setRepo] = useState<Workspace>()
  const [scan, setScan] = useState<Awaited<ReturnType<typeof api.scan>>>()
  const [start, setStart] = useState<Start>()
  const [result, setResult] = useState<Workspace>()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The app skipped (sc-first-run-skipped): Declar keeps going and offers the ways that need no app
  const [skipped, setSkipped] = useState<boolean | 'tools'>(false)
  // Setting up before Home or the pick (sc-first-run-setup, sc-first-run-handoff): the real steps, each listed once its work is
  // done, under your answer and Declar's line naming where it goes next
  const [pickedPath, setPickedPath] = useState<string>()
  const [toolsInstalling, setToolsInstalling] = useState(false)
  const [failedRow, setFailedRow] = useState<[string, string]>()
  const [setup, setSetup] = useState<[string, string][]>()
  const [handoff, setHandoff] = useState<{ you: string; line: string }>()
  // Figma or references asked; what was sent and Declar's one acknowledgment while the project opens; screenshots held for sending
  const [ask, setAsk] = useState<'figma' | 'references'>()
  const [sent, setSent] = useState<{ items?: Shown[]; text?: string; line?: string; status?: string }>()
  const [held, setHeld] = useState<(Attached & { pdf?: Reference })[]>([])
  // Best fit: the folder Declar was started in, when it is a repo; otherwise the first repo with styles to import
  const [styled, setStyled] = useState<string>()
  useEffect(() => {
    void api.repos().then(async list => {
      const here = current?.id ? [{ ...current, modified: Date.now() }, ...list.filter(r => r.id !== current.id)] : list
      setRepos(here)
      if (current?.id) return
      for (const r of here.slice(0, 3)) { const found = await api.folder(r.path).catch(() => undefined); if (found?.scan.file) { setStyled(r.id); return } }
    }).catch(() => setRepos([]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const best = current?.id || styled
  const shownError = error || (step === 1 && !!agent && !repo && !busy && noGit) || ''
  // Install and Sign in happen outside Declar (Terminal, the agent's own sign-in): the rows read again when the window
  // comes back, and every few seconds while the question is open
  useEffect(() => {
    if (step !== 0) return
    const timer = setInterval(onRecheck, 4000)
    addEventListener('focus', onRecheck)
    return () => { clearInterval(timer); removeEventListener('focus', onRecheck) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  // What was typed at the agent question (design First run 1b; build questions 13 Dec 12:25): a model that runs through OpenCode
  // (its Ollama row only when Ollama lists it here), one of the four agents that isn't ready yet, or a name Declar doesn't know
  type Typed = { text: string; kind: 'model'; label: string; ollama?: string; opencode?: string; providers?: string[] } | { text: string; kind: 'agent'; agent: Provider } | { text: string; kind: 'unknown' }
  const [typed, setTyped] = useState<Typed>()
  // The command to run by hand, for an agent whose terminal Declar couldn't open (Linux without a desktop)
  const [byHand, setByHand] = useState<Partial<Record<Provider, { command: string; copied?: boolean }>>>({})
  // Rows whose Install opened Terminal; "With a provider key" waiting for `opencode auth login` (Declar never holds a key)
  const [installing, setInstalling] = useState<Provider[]>([])
  const [keyFor, setKeyFor] = useState<{ model?: string; copied?: boolean }>()
  useEffect(() => {
    if (!keyFor?.copied) return
    const back = () => pickAgent('opencode', keyFor.model)
    addEventListener('focus', back)
    return () => removeEventListener('focus', back)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyFor])
  // Versions need Git; on a Mac without Apple's command line tools the repo step says so (never "Git") and offers the installer
  const [versions, setVersions] = useState(true)
  useEffect(() => {
    if (step !== 1) return
    const check = () => void api.machine().then(m => setVersions(m.versions)).catch(() => undefined)
    check(); addEventListener('focus', check)
    return () => removeEventListener('focus', check)
  }, [step])
  // An answer the page no longer holds (a reload, a jump ahead) sends it back to the question that asks for it
  // (main renders the first run only once Boot answered, so the name here is the saved one, not the empty default)
  useEffect(() => {
    if (step >= 0 && !you.trim()) return back(1)
    if (step >= 1 && !agent) setAgent(noAgent ? 'none' : provider)
    // A reload on "How do you want to start?" stays there with your app answer (16 Dec 08:02): the tab keeps which app you
    // picked, or that you skipped it, and opens it again
    if (step >= 2 && !repo && !skipped && !busy) {
      const kept = keptApp()
      if (kept?.skipped) { setSkipped(kept.skipped); return }
      if (!kept?.path) return back(3)
      setBusy(true); setPickedPath(kept.picked)
      void api.open(kept.path).then(async opened => { setRepo(opened); setScan(await api.scan(opened.repo.id)) }).catch(() => back(3)).finally(() => setBusy(false))
      return
    }
    if (step >= 3 && start !== 'code') return back(4)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const pickAgent = (id: Provider, model?: string) => { setAgent(id); onProvider(id, model); setTyped(undefined); setKeyFor(undefined); setStep(1); setError('') }
  // A row that isn't ready installs or signs in (in Terminal); it is picked once it reads Ready
  const tryAgent = (id: Provider, model?: string) => {
    const state = connections?.[id]?.state
    if (state === 'ready') return pickAgent(id, model)
    if (state === 'unavailable') setInstalling(list => list.includes(id) ? list : [...list, id])
    // Not on this computer: Terminal runs its official install, then its sign-in (build questions 15 Dec 18:05, A2)
    void api.signIn(id, state === 'unavailable').then(sent => { if (!sent.opened && sent.command) setByHand(all => ({ ...all, [id]: { command: sent.command } })) }, e => setError((e as Error).message))
  }
  const skipAgent = () => { setAgent('none'); onSkipAgent(); setStep(1); setError('') }
  const lookAround = (from: true | 'tools') => { setSkipped(from); keepApp({ skipped: from }); setSetup(undefined); setError(''); setStep(2) }
  // Only real steps, in order, each shown when its work finishes; the list stays 400 ms (f-motion's minimum) before Home.
  // A step that fails says so here and Home does not open (build questions 15 Dec 15:42).
  /** The picked agent is still signed in (none picked: nothing to check) */
  const checked = async () => {
    if (!agent || agent === 'none') return false
    if ((await api.connections())[agent]?.state !== 'ready') throw new Error(`${agentName} isn’t signed in on ${here} any more. Sign in to it, then try again.`)
    return true
  }
  // A step that fails (sc-first-setup-failed): its row says so, one plain sentence and Try again, which reruns only the steps
  // that didn't finish; finished ones stay ticked
  const retry = useRef<() => void>(undefined)
  const madeRef = useRef<{ row: [string, string]; repo: Repo }>(undefined)
  const settle = async (to: 'home' | 'app' | Start, answer: string, line: string, make?: () => Promise<{ row: [string, string]; repo: Repo }>, kept: [string, string][] = []) => {
    if (!kept.length) madeRef.current = undefined
    setError(''); setFailedRow(undefined); setBusy(true); setSetup([...kept]); setHandoff({ you: answer, line })
    const done: [string, string][] = [...kept], has = (title: string) => done.some(([t]) => t === title)
    retry.current = () => void settle(to, answer, line, make, done)
    // Each step ticks at its real speed but no faster than one per 600 ms; the finished list holds 1.5 s, about the time to
    // read it, then Home cross-fades in (build questions 15 Dec 16:20). Reduced motion keeps the timing, without movement.
    let last = Date.now()
    const tick = async (row: [string, string]) => { await pause(600 - (Date.now() - last)); last = Date.now(); done.push(row); setSetup([...done]) }
    try {
      if (!has('Saved your name')) { await onName(you.trim()); await tick(['Saved your name', you.trim()]) }
      if (!has('Checked ' + agentName)) {
        const ok = await checked().catch((e: Error) => { setFailedRow(['Checked ' + agentName, 'Signed out']); throw e })
        if (ok) await tick(['Checked ' + agentName, 'Signed in'])
      }
      // The way's own work, when it makes something (Start blank: the system's folder), as a real step
      const made = madeRef.current ?? (make && await make())
      if (made && !madeRef.current) { madeRef.current = made; await tick(made.row) }
      if (!has('Saved your settings')) { await api.onboarded(); await tick(['Saved your settings', 'On ' + here + ' only']) }
      await pause(1500)
      await onEnd(to, made?.repo ?? repo?.repo)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  // Every start ends the same way (sc-first-run-handoff, build questions 15 Dec 16:30): the setup steps, then where the pick leads
  const destination = (way: Start | 'app') => way === 'library' ? 'the Library' : way === 'app' || repo ? name : starts[way].title
  const handTo = (way: Start | 'app', answer: string) => way === 'figma' || way === 'references' ? (setAsk(way), setError('')) : way === 'blank' ? void startBlank() : void settle(way, answer, 'Setting up ' + (way === 'library' && repo ? name : 'Declar') + ', then I’ll open ' + destination(way) + '.' + (way === 'library' ? (repo ? ' What you duplicate goes into ' + name + '.' : ' What you duplicate gets a folder of its own.') : ''))
  // Start blank ends on the empty system, never a dialog (build questions 15 Dec 17:45, 17:50): with no app Declar makes its folder
  // itself, ~/Projects/my-system (my-system-2 if taken), with no question; in an app, the empty system goes in the app's folder
  const later = agent === 'none' ? ' I’ll ask which agent to use when you first send me a message.' : ''
  const startBlank = async () => {
    if (repo) return settle('blank', starts.blank.title, `Setting up an empty system in ${name}.${later}`, async () => {
      const opened = repo.initialized ? repo : await api.init(repo.repo.id, 'blank', repo.repo.name)
      return { row: ['Made an empty system in ' + name, home(opened.repo.path)], repo: opened.repo }
    })
    setError(''); setBusy(true)
    const place = await api.blankPlace().catch(e => { setError((e as Error).message); setBusy(false) })
    if (!place) return
    return settle('blank', starts.blank.title, `Setting up ${place.name}.${later || ' Your app can connect to it later.'}`, async () => {
      const made = await api.createBlank(place.path)
      return { row: ['Made ' + made.repo.name, home(made.repo.path)], repo: made.repo }
    })
  }
  // What was sent shows in your message with its kind's mark; Declar says once where it is going, the setup runs underneath
  // with no steps of its own, and the acknowledgment stays at least 400 ms (f-motion) before the project opens
  const bring = async (way: 'figma' | 'references' | 'blank', said: { items?: Shown[]; text?: string }, prepare: () => Promise<{ line: string; where: string; folder: () => Promise<Repo>; brought: Brought }>) => {
    setError(''); setBusy(true); setSent(said)
    try {
      const { line, where, folder, brought } = await prepare()
      setSent({ ...said, line, status: 'Opening ' + where })
      const shown = Date.now()
      await onName(you.trim()); await checked()
      const target = await folder()
      await api.onboarded()
      await pause(400 - (Date.now() - shown))
      await onEnd(way, target, brought)
    } catch (e) { setError((e as Error).message); setSent(current => current?.line ? current : undefined); setBusy(false) }
  }
  const sendReferences = async () => {
    // Links may come joined by words ("linear.app and stripe.com", journey sims round 4, Jo): the links count, a word between
    // them doesn't; with no link at all it isn't a web address
    const words = text.split(/[\s,;]+/).filter(Boolean)
    const links = words.map(linkReference).filter(Boolean)
    if (words.length && !links.length) return setError('That is not a web address. Paste a link like example.com, or drop an image.')
    if (links.some(isFigmaLink)) return setError(figmaLinkLine)
    const references = [...links as Reference[], ...held.flatMap(item => item.pdf ? [item.pdf] : item.image ? [(({ data: _, ...measured }) => measured)(item.image)] : [])].slice(0, 8)
    if (!references.length) return
    setText(''); setHeld([])
    const items: Shown[] = references.map(r => r.kind === 'link' ? { kind: 'link', name: r.url.replace(/^https?:\/\//, '').replace(/\/$/, '') } : { kind: r.kind, name: r.name })
    const got = gotReferences(references.length, counted[references.length])
    await bring('references', { items }, async () => {
      if (repo) return { line: `${got.line} Opening ${name} to draft from ${got.them}.`, where: name, folder: async () => repo.repo, brought: { items, references } }
      const place = await api.blankPlace()
      return { line: `${got.line} Opening ${place.name}, a new folder for this system, to draft from ${got.them}.`, where: place.name, folder: () => api.createFolder(place.path), brought: { items, references } }
    })
  }
  const sendFigma = (found: { file: File; path: string }[]) => void bring('figma', { items: found.map(({ file }) => ({ kind: 'figma', name: file.name })) }, async () => {
    const files = await uploads(found)
    const read = await fileImportApi.read(files)
    const items: Shown[] = found.map(({ file }) => ({ kind: 'figma', name: file.name }))
    if (repo) return { line: `Got it. Opening ${name} to read the file into it.`, where: name, folder: async () => repo.repo, brought: { items, files, read } }
    const place = await api.blankPlace(slug(read.name) || undefined)
    return { line: `Got it. Opening ${place.name}, a new folder for this system, to read the file.`, where: place.name, folder: () => api.createFolder(place.path), brought: { items, files, read } }
  })
  // Typed at the way step: Start blank, with the words as the brief drafted as one change (sc-first-run-typed, -app-typed)
  const describe = (brief: string) => void bring('blank', { text: brief }, async () => {
    if (repo) return { line: `Got it. Opening ${name} to draft that look as one change.`, where: name, brought: { brief },
      folder: async () => (repo.initialized ? repo : await api.init(repo.repo.id, 'blank', repo.repo.name)).repo }
    const place = await api.blankPlace()
    return { line: `Got it. Opening ${place.name}, a new folder for this system, to draft that look as one change.`, where: place.name, brought: { brief },
      folder: async () => (await api.createBlank(place.path)).repo }
  })
  // Files from + or a drop: the .fig for Figma, screenshots held in the composer for references, else the import as on Home
  const take = (found: { file: File; path: string }[]) => {
    // At the way step, the file picks the way (D109): a .fig is Figma, pictures and PDFs are references, held to send
    if (ways) {
      if (found.some(({ file }) => /\.fig$/i.test(file.name))) { setAsk('figma'); return sendFigma(found.filter(({ file }) => /\.fig$/i.test(file.name)).slice(0, 1)) }
      if (found.some(({ file }) => isImage(file) || isPdf(file))) { setAsk('references'); return hold(found) }
    }
    if (ask === 'figma' && !sent) return sendFigma(found.slice(0, 1))
    if (ask === 'references' && !sent) return hold(found)
    onFiles?.(found)
  }
  const hold = (found: { file: File; path: string }[]) => {
    {
      setError('')
      const refused = found.map(({ file }) => refusedLine(file)).find(Boolean)
      if (refused) setError(refused)
      void Promise.all(found.filter(({ file }) => isImage(file) || isPdf(file)).map(async ({ file }) => isPdf(file) ? { key: 'file:' + crypto.randomUUID(), name: file.name, pdf: await pdfReference(file) } : await readImage(file)))
        .then(read => setHeld(current => [...current, ...read].slice(0, 8))).catch(e => setError((e as Error).message))
    }
  }
  // The person's agent already drafted this app's first system (sc-first-run-app-draft): there is no way to pick, so Declar says
  // the draft is waiting, sets up and opens the app on it. Starting another way would leave that draft out of date
  const waiting = repo && waitingFirst(repo)
  useEffect(() => {
    if (step !== 2 || !repo || !waiting || !agent || setup || ask || sent) return
    void settle('app', '', `${waiting.author} already drafted a first system for ${name}, and it’s waiting for your review. Setting up Declar, then I’ll open ${name}.`)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, repo, agent])
  const back2 = () => { setSetup(undefined); setHandoff(undefined); setError(''); setBusy(false) }
  const openRepo = async (path: string, picked = false) => {
    setError(''); setBusy(true); setPickedPath(picked ? home(path) : undefined)
    try {
      const opened = await api.open(path)
      keepApp({ path, picked: picked ? home(path) : undefined })
      // Another app starts the start question over: a Figma or references step left open no longer reopens (round 6, Ana)
      setRepo(opened); setScan(await api.scan(opened.repo.id)); setStart(undefined); setResult(undefined); if (!sent) { setAsk(undefined); setHeld([]) } setStep(2)
    // The first run never says "Git" (rev 1002): a folder that isn't a repo asks for the app's project folder, as its row does
    } catch (e) { const message = (e as Error).message; setError(/Git repository/.test(message) ? `${lastPart(path)} isn’t an app’s project folder. Choose the folder that holds your app’s code.` : message) } finally { setBusy(false) }
  }
  // The Mac's folder window asks for the app's folder (build questions 15 Dec 18:05, B2); the answer is the path you picked
  const choose = async () => { try { const picked = await api.chooseFolder('app'); if (picked.path) await openRepo(picked.path, true) } catch (e) { setError((e as Error).message) } }
  const begin = async (way: Start) => {
    if (!repo) return
    setStart(way); setError('')
    if (way !== 'code') { handTo(way, starts[way].title); return }
    setBusy(true); setStep(3)
    try {
      await api.adopt(repo.repo.id)
      setResult(await api.workspace(repo.repo.id))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  // Where words change the start (D108): the Figma step, which takes only a file, and Import from code's result before it opens
  // On the result, whose box asks about it, only words that name another start do: any other words wait for that ask's answer
  const words = { code: 'code', blank: 'blank', library: 'library', figma: 'figma', references: 'reference' } as const
  const named = (said: string) => (Object.keys(words) as (keyof typeof words)[]).find(w => said.toLowerCase().includes(words[w]) && (w !== 'code' || (!!repo && !!scan?.file)))
  // Import from code's result: what you ask about it goes with you into the project, where Declar answers (test rounds 8 and 9:
  // the box took the words, then sent nothing)
  const asking = !busy && !ask && step >= 3 && start === 'code' && !!repo && !!result
  const changing = !busy && ((ask === 'figma' && !sent) || (step >= 3 && start === 'code' && !!repo && !!named(text)))
  const send = () => {
    if (ask === 'references' && !sent) return void sendReferences()
    // D108: to change an answer, say so. Words at the Figma step (it takes only a file) change the start: one that names
    // another start begins it, any other asks again; the composer was off there and Back reopened the same step (round 6, Ana)
    // The same on Import from code's result, before it opens: "go back to Figma" was refused there too (round 6, Ana's rerun)
    if (changing && text.trim()) {
      const way = named(text); setText(''); setAsk(undefined); setHeld([]); setError(''); setStep(2)
      if (way) void (repo ? begin(way) : handTo(way, starts[way].title))
      return
    }
    if (asking && text.trim()) { const brief = text.trim(); setText(''); return void onEnd('code', repo!.repo, { brief }).catch(e => { setText(brief); setError((e as Error).message) }) }
    // "Use the styles already in my app's code" is Import from code, not a look to draft (test round 9, Theo)
    if (ways && repo && scan?.file && /\b(import|use|read|bring( in)?|keep|start (from|with))\b.*\b(code|styles?|css|stylesheet)\b/i.test(text) && /\b(my|the|this|existing|already|current)\b/i.test(text)) { setText(''); return void begin('code') }
    if (ways && text.trim()) { const brief = text.trim(); setText(''); return describe(brief) }
    const value = text.trim(); if (!value) return
    setText('')
    // A name that can't be saved (the service stopped) says so in the turn's error line, never as an uncaught error
    if (step === -1) { setError(''); void Promise.resolve(onName(value.slice(0, 70))).catch(e => setError((e as Error).message)); setStep(0) }
    else if (step === 0) {
      setError(''); setKeyFor(undefined)
      // A typed agent passes the same check as its row: one that isn't ready gets its Install (or Sign in) row
      const id = engines.find(e => new RegExp(e.id === 'claude' ? 'claude' : e.id, 'i').test(value))?.id
      if (id) { if (connections?.[id]?.state === 'ready') pickAgent(id); else setTyped({ text: value, kind: 'agent', agent: id }); return }
      const label = value.charAt(0).toUpperCase() + value.slice(1)
      void api.models(value).then(found => setTyped(found.opencode.length || found.ollama.length
        ? { text: value, kind: 'model', label, ollama: found.ollama[0] && 'ollama/' + found.ollama[0], opencode: found.opencode[0], providers: found.providers }
        : { text: value, kind: 'unknown' })).catch(() => setTyped({ text: value, kind: 'unknown' }))
    }
    // ~ is the home folder: the server expands it
    // The name on a card above opens that app (test round 9, Theo: "e2e-app" was refused under a card called e2e-app)
    else if (step === 1) void openRepo((repos ?? []).find(r => r.name.toLowerCase() === value.toLowerCase())?.path ?? value)
  }

  const ready = engines.filter(e => connections?.[e.id]?.state === 'ready')
  const names = ready.map(e => e.name), listed = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
  const found = ready.length > 1 ? `I found ${listed} on ${here}, ${ready.length === 2 ? 'both' : 'all'} signed in.` : ready.length === 1 ? `I found ${listed} on ${here}, signed in.` : connections ? `I didn’t find a signed-in agent on ${here} yet.` : `Looking for agents on ${here}.`
  const q0 = 'Hi, I’m Declar. I’ll look after your app’s design system with you. What should I call you?'
  const q1 = `Thanks, ${you.trim()}. Next, your agent. ${found} I run the one you pick on your own plan. Which one?`
  const agentName = agent && agent !== 'none' ? engines.find(e => e.id === agent)!.name : ''
  // rev 1002 (sc-first-run-repo): the app and its folder, never "Git" in the first run (D056)
  const q2 = (agentName ? `${agentName} it is, on your own sign-in. Next, your app` : 'Next, your app') + ': I keep its system in the app’s own folder, next to its code. Which app?'
  const name = repo?.repo.name || ''
  const q3 = !repo ? '' : repo.initialized
    ? `${name} already has a system file with ${plural(Object.keys(repo.system.tokens).length, 'token')}. Last one: how do you want to start?`
    : scan?.file ? `${name} has no system file yet, but ${holds({ ...scan, file: scan.file })}.${scan.unset ? ' Its styles also read ' + plural(scan.unset.length, 'variable') + ' that are set somewhere else, so Import from code would bring in only a part.' : ''} Last one: how do you want to start?`
      : scan?.tailwind ? `${name} has no system file yet, and I can’t read its colors yet: ${scan.tailwind}. Last one: how do you want to start?`
      : `${name} has no system file yet, and I found no colors, sizes or fonts I can import. Last one: how do you want to start?`

  // Declar looks before it speaks: the working line until it knows which agents are here, then the question streams in once
  const thread: ReactNode[] = [<Say key="q0" text={q0} />]
  if (step >= 0) thread.push(<You key="a0" text={you.trim()} onClick={() => setStep(-1)} />)
  // An agent's row: Ready, or its Install / Sign in. After Install the row itself says what happens next, and the agents are
  // read again when the window comes back (build questions 13 Dec 12:25)
  const agentRow = (e: typeof engines[number]) => {
    const s = connections?.[e.id], waiting = s?.state !== 'ready' && installing.includes(e.id)
    const run = s?.state === 'ready' ? undefined : byHand[e.id]
    return <Pk key={e.id} mark={<AgentMark name={e.name} />} title={e.name} onClick={() => { if (!run) return tryAgent(e.id); void navigator.clipboard?.writeText(run.command); setByHand(all => ({ ...all, [e.id]: { ...run, copied: true } })) }}
      line={run ? <>Run this in {terminal}, then come back: {run.command}</> : waiting ? <><span className="d-dots"><i /><i /><i /><i /></span> Installing in {terminal} · come back when it’s done</>
        : e.id === 'opencode' ? (s?.state === 'ready' ? `Found on ${here} · ` : '') + 'Any model provider, or local models with Ollama'
        : s?.state === 'ready' ? `${installing.includes(e.id) ? 'Installed' : 'Found on ' + here} · signed in with ${e.plan}` : s?.state === 'unavailable' ? `Not installed · ${e.id === 'grok' ? 'signs in with' : 'runs on'} ${e.plan}` : `Not signed in · ${e.id === 'grok' ? 'signs in with' : 'runs on'} ${e.plan}`}
      right={s?.state === 'ready' ? <Ok text="Ready" /> : <span className="d-btn on-window">{run ? run.copied ? 'Copied' : 'Copy' : s?.state === 'unavailable' ? 'Install' : 'Sign in'}</span>} />
  }
  if (step >= 0) thread.push(...(!connections ? [<div key="look" className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-status-line" role="status" aria-live="polite"><span className="shine">Looking for agents on {here}…</span></div></div>] : [<Say key="q1" text={q1}>{step === 0 && !typed && <Pick label="Pick your agent">{engines.map(agentRow)}</Pick>}
    {step === 0 && !typed && <button className="d-btn skip" onClick={skipAgent}>Skip for now, pick one when I need it</button>}</Say>]))
  if (step === 0 && typed) {
    const opencode = connections?.opencode?.state === 'ready'
    thread.push(<You key="t0" text={typed.text} onClick={() => { setTyped(undefined); setKeyFor(undefined) }} />)
    if (typed.kind === 'agent') {
      const e = engines.find(item => item.id === typed.agent)!
      thread.push(<Say key="t1" text={connections?.[e.id]?.state === 'unavailable' ? `${e.name} isn’t on ${here} yet. Install it and sign in once; I’ll pick it up here.` : `${e.name} is on ${here} but not signed in. Sign in once; I’ll pick it up here.`}>
        <Pick label="Pick your agent">{agentRow(e)}</Pick></Say>)
    } else if (typed.kind === 'unknown') {
      thread.push(<Say key="t1" text={`I don’t know ${typed.text}. Pick Claude Code, Codex, OpenCode or Grok Build, or connect your own agent to Declar later from Settings.`}>
        <Pick label="Pick your agent">{engines.map(agentRow)}</Pick></Say>)
    } else {
      const local = typed.ollama, model = local?.split('/').slice(1).join('/')
      // With one row there is nothing to choose: no question (build questions, onboarding copy follow-ups, 13 Dec)
      thread.push(<Say key="t1" text={local ? `${typed.label} runs through OpenCode, either on ${here} with Ollama or with your own key from a provider. Which one?` : `${typed.label} isn’t on ${here}, so it runs through OpenCode with your own key from a provider.`}><Pick label={`Run ${typed.label} with`}>
        {local && <Pk mark={<AgentMark name="Ollama" />} title={'On ' + here + ', with Ollama'} line={model + ' · free, private, slower on large repos'} right={REC} onClick={() => opencode ? pickAgent('opencode', local) : tryAgent('opencode')} />}
        <Pk mark={<AgentMark name="OpenCode" />} title="With a provider key" line={typed.providers?.length ? typed.providers.join(', ') + ' or any provider OpenCode supports' : 'Any provider OpenCode supports'} onClick={() => opencode ? setKeyFor({ model: typed.opencode }) : tryAgent('opencode')} />
      </Pick></Say>)
      if (keyFor) {
        thread.push(<You key="k0" text="With a provider key" onClick={() => setKeyFor(undefined)} />)
        thread.push(<Say key="k1" text={'OpenCode keeps your key, not me. Run opencode auth login in ' + terminal + ', pick your provider, then come back.'}><Pick label={'In ' + terminal}>
          <Pk mark={<Tile icon="terminal-window" color={tileColor.code} />} title="opencode auth login" line={keyFor.copied ? <><span className="d-dots"><i /><i /><i /><i /></span> In {terminal} · come back when it’s done</> : 'Copy it, run it in ' + terminal + ', then come back'}
            right={<span className="d-btn on-window">{keyFor.copied ? 'Copied' : 'Copy'}</span>} onClick={() => { void navigator.clipboard?.writeText('opencode auth login'); setKeyFor({ ...keyFor, copied: true }) }} />
        </Pick></Say>)
      }
      thread.push(<Say key="t2" text={`Any agent with its own app, such as Qwen Code or Gemini CLI, can also connect to Declar from there. It can read your system and propose changes, and you still approve each one.`} />)
    }
  }
  if (step >= 1 && agent) {
    thread.push(<You key="a1" text={agentName || 'Skip for now'} onClick={() => setStep(0)} />)
    // No developer tools (sc-first-app-tools-needed, then sc-first-app-tools; build questions 15 Dec 18:05, B4): one row; Install runs Apple's installer and the row
    // says so with the dots; the tools are checked again when the window comes back, then the app question
    // Once installed (sc-first-app-tools-done) the row reads "Installed by Apple's installer · Ready" and Declar asks for the app
    // in a turn of its own
    const tools = (step === 1 && !versions) || (toolsInstalling && versions), toolsDone = toolsInstalling && versions
    const apps = step === 1 && versions && <><Pick label={`Apps on ${here}`}>
      {(repos || []).slice(0, 3).map(r => <Pk key={r.id} mark={<RepoTile />} title={r.name} line={home(r.path) + (r.stack ? ' · ' + r.stack : '')} right={r.id === best ? REC : undefined} disabled={busy} onClick={() => void openRepo(r.path)} />)}
      <Pk mark={<Tile icon="folder-plus" color={tileColor.repo} />} title="Choose another folder" line="Your app’s project folder" disabled={busy} onClick={() => void choose()} />
    </Pick><button className="d-btn skip" disabled={busy} onClick={() => lookAround(true)}>I don’t have an app yet</button></>
    thread.push(<Say key="q2" text={tools ? (agentName ? `${agentName} it is, on your own sign-in. Next, your app` : 'Next, your app') + (onMac ? '. Declar needs Apple’s command line tools to keep versions of it.' : '. Declar needs Git to keep versions of it.') : q2}>{tools ? <Pick label={onMac ? 'Apple’s command line tools' : 'Git'}>
      <Pk mark={<Icon name="terminal-window" />} title={onMac ? 'Command line tools' : 'Git'}
        line={toolsDone ? 'Installed by Apple’s installer' : toolsInstalling ? 'Installing with Apple’s installer · this can take a few minutes' : onMac ? 'Not installed · Apple’s free installer, a few minutes' : 'Not installed · free, from git-scm.com'}
        right={toolsDone ? <Ok text="Ready" /> : toolsInstalling ? <span className="cst2"><span className="d-dots"><i /><i /><i /><i /></span></span> : <span className="d-btn on-window">Install</span>}
        onClick={toolsDone ? undefined : () => { if (onMac) { setToolsInstalling(true); void api.installTools() } else window.open('https://git-scm.com/downloads', '_blank', 'noreferrer') }} />
    </Pick> : apps}{tools && !toolsDone && step === 1 && <button className="d-btn skip" disabled={busy} onClick={() => lookAround('tools')}>Skip for now, look around first</button>}</Say>)
    if (toolsDone) thread.push(<Say key="q2b" text="Thanks. Next, your app: I keep its system in the app’s own folder, next to its code. Which app?">{apps}</Say>)
  }
  const steps = handoff && setup && <>
    {handoff.you && <You key="a3s" text={handoff.you} onClick={back2} />}
    <Say key="q4s" text={handoff.line}>{setup.length > 0 && <ul className="d-steps">{setup.map(([t, v]) => <li key={t} className="arrive"><Icon name="check" size={12} /><span>{t}</span><span className="v">{v}</span></li>)}{failedRow && <li className="no arrive"><Icon name="x" size={12} /><span>{failedRow[0]}</span><span className="v">{failedRow[1]}</span></li>}</ul>}</Say></>
  const asked = ask && <>
    <You key="ak" text={starts[ask].title} onClick={() => { if (!busy) { setAsk(undefined); setSent(undefined); setHeld([]); setError('') } }} />
    <Say key="aq" text={asks[ask].line} />
</>
  const said = sent && <>
    <div key="as" className="d-you obyou">{sent.items ? <ShownItems items={sent.items} /> : sent.text}</div>
    {sent.line && <Say key="aa" text={sent.line}><div className="d-status-line" role="status"><span className="d-dots"><i /><i /><i /><i /></span><span className="tx">{sent.status}</span></div></Say>}</>
  if (step >= 2 && !repo && skipped) {
    thread.push(<You key="a2" text={skipped === 'tools' ? 'Look around first' : 'I don’t have an app yet'} onClick={() => { setSkipped(false); back2(); setStep(1) }} />)
    thread.push(<Say key="q3s" text={setup || ask || sent ? 'How do you want to start?' : 'No problem, your app can come later. I can still start its design system now, in a new folder of its own, and connect it to your app when you’re ready. How do you want to start?'}>
      {!setup && !ask && !sent && <><Pick label="Pick a start">
        {(['blank', 'library', 'figma', 'references'] as const).map((way, i) => <Pk key={way} mark={starts[way].mark()} title={starts[way].title} line={way === 'blank' ? 'Describe the look you want; I draft it as one change' : starts[way].line}
          right={i === 0 ? REC : undefined} disabled={busy} onClick={() => handTo(way, starts[way].title)} />)}
      </Pick><button className="d-btn skip" disabled={busy} onClick={() => void settle('home', 'Skip for now, open Home', 'Setting up Declar for you.')}>Skip for now, open Home</button></>}</Say>)
    if (steps) thread.push(steps)
    if (asked) thread.push(asked)
    if (said) thread.push(said)
  }
  if (step >= 2 && repo) {
    thread.push(<You key="a2" text={pickedPath || name} onClick={() => { back2(); setStep(1) }} />)
    if (!waiting) thread.push(<Say key="q3" text={step >= 3 || setup || ask || sent ? 'How do you want to start?' : q3}>{step === 2 && !setup && !ask && !sent && <><Pick label="Pick a start">
      {(['code', 'blank', 'library', 'figma', 'references'] as const).filter(way => way !== 'code' || !!scan?.file).map((way, i) =>
        <Pk key={way} mark={starts[way].mark()} title={starts[way].title} line={starts[way].line.replace('the repo', name)} right={i === 0 && way === 'code' ? REC : undefined} disabled={busy} onClick={() => void begin(way)} />)}
    </Pick></>}</Say>)
    if (steps && step === 2) thread.push(steps)
    if (asked && step === 2) thread.push(asked)
    if (said && step === 2) thread.push(said)
  }
  if (step >= 3 && start === 'code') {
    thread.push(<You key="a3" text="Import from code" onClick={() => setStep(2)} />)
    thread.push(<Result key="r" busy={busy} result={result} scan={scan} name={name} onOpen={() => void onEnd('code', repo!.repo).catch(e => setError((e as Error).message))} />)
  }
  // The thread scrolls like the project conversation: it follows the newest turn while you're at the bottom and keeps your
  // place once you scroll up. A new question takes the focus to its first choice (or the composer, for the name), so Tab
  // starts there and a screen reader hears it (the thread is a polite live log).
  const box = useRef<HTMLDivElement>(null), stuck = useRef(true), composer = useRef<HTMLTextAreaElement>(null)
  const onScroll = () => { const el = box.current; if (el) stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }
  const turns = thread.length + (busy ? 1 : 0) + (error ? 1 : 0)
  useLayoutEffect(() => { stuck.current = true }, [step, turns])
  // Once the thread overflows it keeps overflowing (QA 15 Dec: it never flips between overflowing and not). When a turn gets
  // shorter (the choices fold into your pick), the room it gave up stays as space under the newest turn until new lines fill it,
  // so nothing above moves and the scroll bar doesn't come and go. A window of another height starts over.
  const floor = useRef({ peak: 0, height: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const f = floor.current
    if (el.clientHeight !== f.height) { f.height = el.clientHeight; f.peak = 0 }
    const content = el.scrollHeight - (parseFloat(el.style.getPropertyValue('--floor')) || 0)
    if (content > el.clientHeight) f.peak = Math.max(f.peak, content)
    el.style.setProperty('--floor', Math.max(0, f.peak - content) + 'px')
  })
  // A newest turn taller than the window (a phone's agent or start list) shows from its question down, as an agent app
  // anchors a long reply at its top; the person scrolls on for the rest (D120, simulated phone run, 20 Dec)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !stuck.current) return
    const last = [...el.querySelectorAll<HTMLElement>('.obturn')].at(-1)
    const top = last ? last.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8 : 0
    el.scrollTop = last && el.scrollHeight - top > el.clientHeight ? Math.max(top, 0) : el.scrollHeight
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const first = step === -1 ? undefined : [...el.querySelectorAll<HTMLButtonElement>('.obin .pk:not(:disabled)')].at(0)
    const target = first ?? composer.current
    if (!target) return
    // Moved here by the app, not by the person: no ring until they move focus themselves (sc-first-launch draws none)
    target.dataset.moved = ''
    target.addEventListener('blur', () => { delete target.dataset.moved }, { once: true })
    target.focus({ preventScroll: true })
  }, [step, typed, repos, connections === undefined, ask])
  const picker = useRef<HTMLInputElement>(null)
  const pick = useCallback(() => picker.current?.click(), [])
  // D109: + (and ⌘U) has nothing to add before the way step
  const plusOff = setup || sent || busy || (step < 2 && !ask) ? 'Nothing to add at this step' : undefined
  useAddFilesKey(pick, !plusOff && (!!onFiles || !!ask))
  const pct = [4, 8, 34, 62, 100][step + 1]
  // The ways are open: words typed here are a brief for Start blank
  const ways = step === 2 && !setup && !ask && !sent && !busy && (repo ? !waiting : !!skipped)
  // Enter sends only when Send would: at a step that takes no words, what's typed stays in the box instead of vanishing (test round 6, Dana)
  const sendOff = ask === 'references' && !sent ? !text.trim() && !held.length : !text.trim() || (step >= 2 && !ways && !changing && !asking)
  const placeholder = setup || sent ? 'Ask Declar anything' : ask ? asks[ask].placeholder : ['Your name', 'Or name another agent or model', 'Or paste a folder path', 'Or describe the system you want', 'Ask about the result'][step + 1]
  return <div className="ob" style={{ position: 'relative' }} onDragOver={event => { if ((ask && !sent) || ways) event.preventDefault() }}
    onDrop={event => { if (!((ask && !sent) || ways)) return; event.preventDefault(); const list = [...event.dataTransfer.files]; if (list.length) take(list.map(file => ({ file, path: file.name }))) }}>
    <i className="obp" style={{ width: pct + '%' }} />
    <div className="top"><span className="mark"><Logo size={14} /></span><span className="sp" style={{ flex: 1 }} /></div>
    <div className="th2" ref={box} onScroll={onScroll} role="log" aria-live="polite" aria-label="First run">{sequenced(thread)}{shownError && (setup && handoff && !busy ? <div className="d-banner" role="alert"><Icon name="x-circle" size={14} /><span>{shownError}</span><span className="sp" /><button className="d-btn on-window" onClick={() => retry.current?.()}>Try again</button></div>
      : <div className="d-turn"><div className="d-note"><Icon name="x-circle" size={14} /><span>{shownError}</span></div></div>)}</div>
    <div className="d-win d-comp cmp2">{ask === 'references' && !sent && <Chips items={held} onRemove={key => setHeld(held.filter(item => item.key !== key))} onClear={() => setHeld([])} />}<div className="ta"><textarea ref={composer} rows={1} value={text} placeholder={placeholder} aria-label={placeholder} maxLength={step === -1 ? 70 : undefined} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!sendOff) send() } }} /></div>
      <div className="bar"><PlusMenu onFiles={pick} disabled={!onFiles && !ask} off={plusOff} />
        <input ref={picker} type="file" multiple hidden accept={ask === 'references' ? imageTypes.join(',') + pdfAccept : ask === 'figma' ? '.fig' : ways ? importAccept + ',' + imageTypes.join(',') + pdfAccept : importAccept} onChange={event => { const list = [...(event.target.files || [])]; event.target.value = ''; if (list.length) take(list.map(file => ({ file, path: file.name }))) }} /><span className="sp" />
        <button className={cx('d-ib send', !text.trim() && !(ask === 'references' && held.length) && 'is-disabled')} disabled={sendOff} aria-label="Send" onClick={send}><Icon name="arrow-up" size={14} /></button></div></div>
    {/* The name stops at 70 characters; only once it's reached does the line say so (build questions 13 Dec 12:25) */}
    {step === -1 && text.length >= 70 && <p className="obft">Up to 70 characters</p>}
  </div>
}

// The result reads like the project's Overview: one card per area with its own specimen (more.fr_result), then where it came from.
function Result({ busy, result, scan, name, onOpen }: { busy: boolean; result?: Workspace; scan?: Awaited<ReturnType<typeof api.scan>>; name: string; onOpen: () => void }) {
  // Its steps tick one per 600 ms, as the first run's setup does; the result and Open follow the last (build questions 15 Dec 16:30)
  const [ticked, setTicked] = useState(0)
  useEffect(() => { if (!result || busy) return; setTicked(0); const timer = setInterval(() => setTicked(n => n + 1), 600); return () => clearInterval(timer) }, [result, busy])
  if (busy || !result) return <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-status-line" role="status" aria-live="polite"><span className="shine">Reading {scan?.file || 'the repo'}…</span></div></div>
  const pending = result.proposals.find(item => item.status === 'pending')
  // The pending change applied in memory, so the cards show what the system will hold
  const tokens = Object.fromEntries((pending?.changes || []).filter(c => c.kind === 'token' && c.value).map(c => [c.id, c.value])) as Workspace['system']['tokens']
  const modes = (pending?.changes.find(c => c.kind === 'modes')?.value as string[] | null) || result.system.modes
  // Its components too: Import from code finds a shadcn app's components.json, and the card said None yet beside 7 new ones (test round 6, Theo)
  const components = Object.fromEntries((pending?.changes || []).filter(c => c.kind === 'component' && c.value).map(c => [c.id, c.value])) as Workspace['system']['components']
  const system = { ...result.system, modes: modes || undefined, tokens: { ...result.system.tokens, ...tokens }, components: { ...result.system.components, ...components } }
  // One card per area that has tokens, never one for an empty area; each counts its area's tokens and the summary line is
  // their sum, so the two always agree (build questions 13 Dec 12:25: the result reads like the project Overview)
  const colors = tokensIn(system, 'color')
  const shown = colors.slice(0, 8).map(([key]) => css(system, key))
  const font = fontOf(system)
  const space = tokensIn(system, 'spacing').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined && v > 0).sort((a, b) => a - b).slice(0, 6)
  const radii = tokensIn(system, 'radius').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined).sort((a, b) => a - b).filter((v, i, all) => all.indexOf(v) === i).slice(0, 3)
  const shadows = tokensIn(system, 'elevation').map(([key]) => css(system, key)).filter(Boolean).slice(0, 3)
  const comps = Object.keys(system.components).length
  // The sample button in the app's own main color: it was always blue under "drawn from its own values" (test round 9, five testers)
  const button = previewColors(system, previewRoles(system), undefined, false)
  const card = (key: string, spec: ReactNode, title: string, sub: string, none?: boolean) => <div className="frk" key={key}><div className={cx('t', none && 'none')}>{spec}</div><b>{title}</b><small>{sub}</small></div>
  // sc-first-run-done, -many, -light, -little: the colors read (every value, each theme's too), the other themes, and the colors
  // grouped into tokens with their aliases, all counted from the system the change makes
  const isAlias = (value: unknown) => typeof value === 'string' && /^\{.+\}$/.test(value.trim())
  const aliases = colors.filter(([, token]) => isAlias(token.value)).length, plain = colors.length - aliases
  const others = (modes ?? []).slice(1)
  const inOthers = (token: { modes?: Record<string, unknown> }) => Object.keys(token.modes ?? {}).filter(mode => others.includes(mode)).length
  const read = colors.reduce((total, [, token]) => total + 1 + inOthers(token), 0)
  const themed = Object.values(system.tokens).reduce((total, token) => total + inOthers(token), 0)
  const fontTokens = tokensIn(system, 'typography').length
  const areaCards: { key: string; count: number; title: string; spec: ReactNode; sub?: string; unit?: string; line?: string; none?: boolean }[] = [
    { key: 'color', count: colors.length, title: 'Color', line: plural(plain, 'token') + (aliases ? ' and ' + plural(aliases, 'alias', 'aliases') : '') + ' · ' + (others.length ? modesLine(system) : 'Light only'),
      spec: <span className="bndw"><span className="bnd">{shown.map((c, i) => <i key={i} style={{ background: c }} />)}</span>{colors.length > 8 && <em>+{colors.length - 8}</em>}</span> },
    // Nothing set reads as the browser's default, faded (sc-first-run-done-little); an app's stylesheet with no type tokens says
    // only that, since its code may set a font (next/font) the stylesheet doesn't name (test round 6, R6-12; round 7, Pia)
    fontTokens ? { key: 'typography', count: fontTokens, title: 'Typography', sub: font ? font.split(',')[0].replace(/["']/g, '') : undefined,
      spec: <span style={{ font: `500 40px/1 ${font || 'system-ui'}`, letterSpacing: '-.03em' }}>Aa</span> }
      : { key: 'typography', count: 1, title: 'Typography', line: scan?.file ? 'No type tokens yet' : 'Not set · browser default', none: true, spec: <span className="ghost" style={{ font: '400 40px/1 Times New Roman,serif' }}>Aa</span> },
    { key: 'spacing', count: tokensIn(system, 'spacing').length, title: 'Spacing', spec: <span className="ovb">{space.map((v, i) => <span key={i}><i style={{ width: Math.min(v * 2, 72) }} /><em>{v}</em></span>)}</span> },
    { key: 'radius', count: tokensIn(system, 'radius').length, title: 'Radius', spec: <span className="ovr">{radii.map((v, i) => <span key={i}><i style={{ borderRadius: v }} /><em>{v}</em></span>)}</span> },
    { key: 'elevation', count: tokensIn(system, 'elevation').length, title: 'Elevation', spec: <span style={{ display: 'flex', gap: 16 }}>{shadows.map((v, i) => <i key={i} style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--page)', boxShadow: v }} />)}</span> },
    { key: 'motion', count: tokensIn(system, 'motion').length, title: 'Motion', spec: <span className="ove"><Icon name="wave-sine" size={22} /></span> },
    // An import that finds none shows the faded None yet
    comps ? { key: 'components', count: comps, title: 'Components', unit: 'component', spec: <span className="cbt"><span className="b1" style={{ background: button.primary, color: button.on }}>Save changes</span><span className="b2">Cancel</span></span> }
      : { key: 'components', count: 1, title: 'Components', unit: 'component', line: 'None yet', none: true, spec: <span className="cbt ghost"><span className="g1" /><span className="g2" /></span> }
  ].filter(area => area.count)
  const sum = Object.keys(system.tokens).length
  const type = !!fontTokens
  const steps: [string, string][] = [[`Read ${scan?.file}`, plural(read, 'color')],
    others.length ? [`Found a ${others.join(' and ')} theme`, plural(themed, 'value')] : ['Found no Dark theme', 'Light only'],
    ['Grouped and named them', plural(plain, 'color') + (aliases ? ', ' + plural(aliases, 'alias', 'aliases') : '')]]
  const findings = scan?.findings
  return <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-ans"><p>Here is {name}’s system as it is today, drawn from its own values. Nothing is written to the repo until you apply it.</p></div>
    <ul className="d-steps">{steps.slice(0, ticked).map(([t, v]) => <li key={t} className="arrive"><Icon name="check" size={12} /><span>{t}</span><span className="v">{v}</span></li>)}</ul>
    {ticked >= steps.length && <><div className="res"><div className="frg">
      {areaCards.map(area => card(area.key, area.spec, area.title, area.line ?? plural(area.count, area.unit || 'token') + (area.sub ? ' · ' + area.sub : ''), area.none))}
    </div>
      <div className="frs"><div><Icon name={/tailwind\.config\.\w+$/.test(scan?.file ?? '') ? 'file-code' : 'file-css'} /><span>{plural(sum, 'token')} from {scan?.file}</span></div>
        {!type && !comps ? <div><Icon name="sparkle" /><span>Declar can draft type and components</span></div>
          : findings !== undefined && <div className={cx(findings > 0 && 'w')}><Icon name={findings ? 'warning' : 'check-circle'} /><span>{findings ? plural(findings, 'finding') + ' to look at in the project' : 'No findings'}</span></div>}
        {/* The values themselves, here: the change never listed them (journey sims round 1 S8, round 2) */}
        {!!scan?.issues.length && <div className="w"><Icon name="warning" /><details><summary>{plural(scan.issues.length, 'value')} Declar couldn’t read</summary>
          <small>{[...new Set(scan.issues.map(issue => issue.split(' ')[0]))].join(', ')}</small></details></div>}</div></div>
    <div className="obacts"><span className="sp" /><button className="d-btn primary" onClick={onOpen}>Open {name}</button></div></>}
  </div>
}
