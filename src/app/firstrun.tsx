// First run (design flow "First run", tools/more.py first_launch): a welcome that asks nothing, then one conversation with
// four questions (your name, agent, repo, how to start; #199, D057) and the result as area cards. Modeled on Surf's walked onboarding.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { providerNames, providers, type Connections, type Provider, type Repo, type Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { AgentMark, Brand, Icon, Logo, RepoTile, Tile, tileColor } from './icons.tsx'
import { css, fontOf, modesLine, plural, tokensIn } from './model.ts'
import { Mark, cx } from './shell.tsx'

const here = /Mac/.test(navigator.platform) ? 'this Mac' : 'this computer'
// The agents Declar runs (card 12 Dec 21:18), in the design's order (more.AGENTS), with the plan each signs in with
const plans: Record<Provider, string> = { claude: 'your Claude plan', codex: 'your ChatGPT plan', opencode: 'any model provider', grok: 'your xAI account' }
const engines = providers.map(id => ({ id, name: providerNames[id], plan: plans[id] }))
const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')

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
function Words({ text, from = 0 }: { text: string; from?: number }) {
  return <>{text.split(/(\s+)/).map((part, i) => /^\s+$/.test(part) ? part : <span key={i} className="sw" style={{ animationDelay: (from + i / 2) * WORD + 'ms' }}>{part}</span>)}</>
}
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

// Declar's turn: context in ink-2, a closing question on its own line (more._say)
function Say({ text, children }: { text: string; children?: ReactNode }) {
  const match = /^(.*[.;])\s+([^.;]*\?)$/.exec(text)
  const after = wordsIn(text) * WORD + 120
  return <div className="d-turn obturn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-ans">{match ? <><p className="ctx"><Words text={match[1]} /></p><p className="q"><Words text={match[2]} from={wordsIn(match[1])} /></p></> : <p><Words text={text} /></p>}</div>
    {children && <div className="obin" style={{ animationDelay: after + 'ms' }}>{children}</div>}</div>
}
const Pick = ({ label, children }: { label: string; children: ReactNode }) => <div className="pick"><span className="plab">{label}</span>{children}</div>
const Pk = ({ mark, title, line, right, onClick, disabled }: { mark: ReactNode; title: string; line: string; right?: ReactNode; onClick?: () => void; disabled?: boolean }) =>
  <button className="pk" onClick={onClick} disabled={disabled}><span className="ti">{mark}</span><span><b>{title}</b><small>{line}</small></span><span>{right}</span><span className="chev"><Icon name="caret-right" size={14} /></span></button>
const Ok = ({ text }: { text: string }) => <span className="st2"><Icon name="check-circle" size={14} />{text}</span>
const You = ({ text, onClick }: { text: string; onClick: () => void }) => <button className="d-you obyou" onClick={onClick} title="Change this answer">{text}</button>
const REC = <span className="rec">Best fit</span>

type Start = 'code' | 'library' | 'figma' | 'references' | 'starter'
const starts: Record<Exclude<Start, 'starter'>, { title: string; line: string; mark: () => ReactNode }> = {
  code: { title: 'Import from code', line: 'Turn the styles already in the repo into tokens. You review each one.', mark: () => <Tile icon="file-code" color={tileColor.code} /> },
  library: { title: 'Start from the Library', line: 'Duplicate an open system, such as Primer or Polaris', mark: () => <Tile icon="books" color={tileColor.library} /> },
  figma: { title: 'Import from Figma', line: 'Variables, modes and components from a .fig file', mark: () => <Brand name="figma-color" size={18} /> },
  references: { title: 'Start from references', line: 'Screenshots or links; Declar drafts one system to review', mark: () => <Tile icon="images" color={tileColor.references} /> }
}

// The step lives in the address (#/first/1 to 5), so the browser's Back and Forward move between the questions, and a
// reload keeps the answers it can: the name and the agent are the profile's, a repo has to be picked again.
// Step -1 is the name (design first-name), 0 the agent, 1 the repo, 2 the way in, 3 the result.
export function FirstRun({ connections, provider, onProvider, you, onName, onDone, onOpen, at, go, noAgent, onSkipAgent, onSkipRepo, current, onRecheck }: {
  connections?: Connections; provider: Provider; onProvider: (provider: Provider, model?: string) => void; you: string; onName: (name: string) => void
  /** The repo Declar was started in (its id is empty when that folder isn't a Git repo); it is the Best fit */
  current?: Repo
  /** Reads the agents again: after Install or Sign in, the rows catch up without a reload */
  onRecheck: () => void
  // D068: no step is a gate. The agent can wait for the first message; the repo for the first thing that must be written.
  noAgent?: boolean; onSkipAgent: () => void; onSkipRepo: () => Promise<void>
  onDone: () => Promise<void>; onOpen: (repo: Repo, start: Start) => void; at: number; go: (step: number, replace?: boolean) => void
}) {
  const step = Math.max(-1, Math.min(3, at - 2))
  const setStep = (next: number) => go(next + 2)
  const [agent, setAgent] = useState<Provider | 'none' | undefined>(() => at > 2 ? (noAgent ? 'none' : provider) : undefined)
  const [repos, setRepos] = useState<(Repo & { modified: number })[]>()
  const [repo, setRepo] = useState<Workspace>()
  const [scan, setScan] = useState<Awaited<ReturnType<typeof api.scan>>>()
  const [start, setStart] = useState<Start>()
  const [result, setResult] = useState<Workspace>()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
  // Install and Sign in happen outside Declar (Terminal, the agent's own sign-in): the rows read again when the window
  // comes back, and every few seconds while the question is open
  useEffect(() => {
    if (step !== 0) return
    const timer = setInterval(onRecheck, 4000)
    addEventListener('focus', onRecheck)
    return () => { clearInterval(timer); removeEventListener('focus', onRecheck) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  // Typed models that run through an agent (design First run 1b): Qwen through OpenCode
  const [typed, setTyped] = useState<string>()
  // An answer the page no longer holds (a reload, a jump ahead) sends it back to the question that asks for it
  // (main renders the first run only once Boot answered, so the name here is the saved one, not the empty default)
  useEffect(() => {
    if (step >= 0 && !you.trim()) return go(1, true)
    if (step >= 1 && !agent) setAgent(noAgent ? 'none' : provider)
    if (step >= 2 && !repo && !busy) return go(3, true)
    if (step >= 3 && start !== 'code') return go(4, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const pickAgent = (id: Provider, model?: string) => { setAgent(id); onProvider(id, model); setTyped(undefined); setStep(1); setError('') }
  // A row that isn't ready installs or signs in; it is picked once it reads Ready
  const tryAgent = (id: Provider, model?: string) => connections?.[id]?.state === 'ready' ? pickAgent(id, model) : void api.signIn(id)
  const skipAgent = () => { setAgent('none'); onSkipAgent(); setStep(1); setError('') }
  const skipRepo = async () => { setError(''); setBusy(true); try { await onSkipRepo() } catch (e) { setError((e as Error).message); setBusy(false) } }
  const openRepo = async (path: string) => {
    setError(''); setBusy(true)
    try {
      const opened = await api.open(path)
      setRepo(opened); setScan(await api.scan(opened.repo.id)); setStart(undefined); setResult(undefined); setStep(2)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const choose = async () => { const picked = await api.chooseFolder().catch(() => ({ path: undefined })); if (picked.path) await openRepo(picked.path) }
  const begin = async (way: Start) => {
    if (!repo) return
    setStart(way); setError('')
    if (way !== 'code') { await onDone(); onOpen(repo.repo, way); return }
    setBusy(true); setStep(3)
    try {
      await api.adopt(repo.repo.id)
      setResult(await api.workspace(repo.repo.id))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const send = () => {
    const value = text.trim(); if (!value) return
    setText('')
    if (step === -1) { onName(value.slice(0, 70)); setStep(0); setError('') }
    else if (step === 0) {
      if (/qwen/i.test(value)) { setTyped(value); setError(''); return }
      // A typed agent passes the same check as its row: one that isn't installed or signed in isn't taken
      const id = engines.find(e => new RegExp(e.id === 'claude' ? 'claude' : e.id, 'i').test(value))?.id
      if (id) tryAgent(id); else setError('Declar runs Claude Code, Codex, OpenCode or Grok Build today. Pick one above.')
    }
    // ~ is the home folder: the server expands it
    else if (step === 1) void openRepo(value)
  }

  const ready = engines.filter(e => connections?.[e.id]?.state === 'ready')
  const names = ready.map(e => e.name), listed = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
  const found = ready.length > 1 ? `I found ${listed} on ${here}, ${ready.length === 2 ? 'both' : 'all'} signed in.` : ready.length === 1 ? `I found ${listed} on ${here}, signed in.` : connections ? `I didn’t find a signed-in agent on ${here} yet.` : `Looking for agents on ${here}.`
  const q0 = 'Hi, I’m Declar. I’ll look after your app’s design system with you. What should I call you?'
  const q1 = `Thanks, ${you.trim()}. Next, your agent. ${found} I run the one you pick on your own plan. Which one?`
  const agentName = agent && agent !== 'none' ? engines.find(e => e.id === agent)!.name : ''
  const q2 = (agentName ? `${agentName} it is, on your own sign-in. Next, your app` : 'Next, your app') + ': I keep its system inside its Git repo. Which repo?'
  const name = repo?.repo.name || ''
  const q3 = !repo ? '' : repo.initialized
    ? `${name} already has a system file with ${plural(Object.keys(repo.system.tokens).length, 'token')}. Last one: how do you want to start?`
    : scan?.file ? `${name} has no system file yet, but ${scan.file} holds ${plural(scan.colors, 'color')}${scan.modes.length > 1 ? ' and a ' + scan.modes.slice(1).join(' and ') + ' theme' : ''}. Last one: how do you want to start?`
      : `${name} has no system file yet, and I found no stylesheet variables to import. Last one: how do you want to start?`

  // Declar looks before it speaks: the working line until it knows which agents are here, then the question streams in once
  const thread: ReactNode[] = [<Say key="q0" text={q0} />]
  if (step >= 0) thread.push(<You key="a0" text={you.trim()} onClick={() => setStep(-1)} />)
  if (step >= 0) thread.push(...(!connections ? [<div key="look" className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-status-line"><span className="d-dots"><i /><i /><i /><i /></span>Looking for agents on {here}…</div></div>] : [<Say key="q1" text={q1}>{step === 0 && !typed && <Pick label="Pick your agent">{engines.map(e => {
    const s = connections?.[e.id]
    return <Pk key={e.id} mark={<AgentMark name={e.name} />} title={e.name} onClick={() => tryAgent(e.id)}
      line={e.id === 'opencode' ? (s?.state === 'ready' ? `Found on ${here} · ` : '') + 'Any model provider, or local models with Ollama'
        : s?.state === 'ready' ? `Found on ${here} · signed in with ${e.plan}` : s?.state === 'unavailable' ? `Not installed · ${e.id === 'grok' ? 'signs in with' : 'runs on'} ${e.plan}` : `Not signed in · ${e.id === 'grok' ? 'signs in with' : 'runs on'} ${e.plan}`}
      right={s?.state === 'ready' ? <Ok text="Ready" /> : <span className="d-btn on-window">{s?.state === 'unavailable' ? 'Install' : 'Sign in'}</span>} />
  })}</Pick>}{step === 0 && !typed && <button className="d-btn skip" onClick={skipAgent}>Skip for now, pick one when I need it</button>}</Say>]))
 if (step === 0 && typed) {
    const opencode = connections?.opencode?.state === 'ready'
    thread.push(<You key="t0" text={typed} onClick={() => setTyped(undefined)} />)
    thread.push(<Say key="t1" text="Qwen runs through OpenCode, either on this Mac with Ollama or with your own key from a provider. Which one?"><Pick label="Run Qwen with">
      <Pk mark={<AgentMark name="Ollama" />} title="On this Mac, with Ollama" line="qwen3-coder · free, private, slower on large repos" right={REC} onClick={() => opencode ? pickAgent('opencode', 'ollama/qwen3-coder') : void api.signIn('opencode')} />
      <Pk mark={<AgentMark name="OpenCode" />} title="With a provider key" line="OpenRouter, Alibaba Cloud or any provider OpenCode supports" onClick={() => tryAgent('opencode')} />
    </Pick></Say>)
    thread.push(<Say key="t2" text="Any agent with its own app, such as Qwen Code or Gemini CLI, can also connect to Declar from there. It can read your system and propose changes, and you still approve each one." />)
  }
  if (step >= 1 && agent) {
    thread.push(<You key="a1" text={agentName || 'Skip for now'} onClick={() => setStep(0)} />)
    thread.push(<Say key="q2" text={q2}>{step === 1 && <Pick label={`Repos on ${here}`}>
      {(repos || []).slice(0, 3).map(r => <Pk key={r.id} mark={<RepoTile />} title={r.name} line={home(r.path) + ' · ' + r.branch} right={r.id === best ? REC : undefined} disabled={busy} onClick={() => void openRepo(r.path)} />)}
      <Pk mark={<Tile icon="folder-plus" color={tileColor.repo} />} title="Choose another folder" line="Any folder with a Git repo" disabled={busy} onClick={() => void choose()} />
    </Pick>}{step === 1 && <button className="d-btn skip" disabled={busy} onClick={() => void skipRepo()}>Skip for now, look around first</button>}</Say>)
  }
  if (step >= 2 && repo) {
    thread.push(<You key="a2" text={name} onClick={() => setStep(1)} />)
    thread.push(<Say key="q3" text={step >= 3 ? 'How do you want to start?' : q3}>{step === 2 && <><Pick label="Pick a start">
      {(['code', 'library', 'figma', 'references'] as const).filter(way => way !== 'code' || !!scan?.file).map((way, i) =>
        <Pk key={way} mark={starts[way].mark()} title={starts[way].title} line={starts[way].line.replace('the repo', name)} right={i === 0 && way === 'code' ? REC : undefined} disabled={busy} onClick={() => void begin(way)} />)}
    </Pick>{!repo.initialized && <button className="d-btn skip" onClick={() => void begin('starter')}>Skip for now, start with Declar Starter</button>}</>}</Say>)
  }
  if (step >= 3 && start === 'code') {
    thread.push(<You key="a3" text="Import from code" onClick={() => setStep(2)} />)
    thread.push(<Result key="r" busy={busy} result={result} scan={scan} name={name} onOpen={async () => { await onDone(); onOpen(repo!.repo, 'code') }} />)
  }
  // The thread scrolls like the project conversation: it follows the newest turn while you're at the bottom and keeps your
  // place once you scroll up. A new question takes the focus to its first choice (or the composer, for the name), so Tab
  // starts there and a screen reader hears it (the thread is a polite live log).
  const box = useRef<HTMLDivElement>(null), stuck = useRef(true), composer = useRef<HTMLTextAreaElement>(null)
  const onScroll = () => { const el = box.current; if (el) stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }
  const turns = thread.length + (busy ? 1 : 0) + (error ? 1 : 0)
  useLayoutEffect(() => { stuck.current = true }, [step, turns])
  useLayoutEffect(() => { const el = box.current; if (el && stuck.current) el.scrollTop = el.scrollHeight })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const first = step === -1 ? undefined : [...el.querySelectorAll<HTMLButtonElement>('.obin .pk:not(:disabled)')].at(0)
    ;(first ?? composer.current)?.focus({ preventScroll: true })
  }, [step, typed, repos, connections === undefined])
  const pct = [4, 8, 34, 62, 100][step + 1]
  const placeholder = ['Your name', 'Or name another agent or model', 'Or paste a repo path', 'Or describe the system you want', 'Ask about the result'][step + 1]
  return <div className="ob" style={{ position: 'relative' }}>
    <i className="obp" style={{ width: pct + '%' }} />
    <div className="top"><span className="mark"><Logo size={14} /></span><span className="sp" style={{ flex: 1 }} /></div>
    <div className="th2" ref={box} onScroll={onScroll} role="log" aria-live="polite" aria-label="First run">{thread}{error && <div className="d-turn"><div className="d-note"><Icon name="x-circle" size={14} /><span>{error}</span></div></div>}</div>
    <div className="d-win d-comp cmp2"><div className="ta"><textarea ref={composer} rows={1} value={text} placeholder={placeholder} aria-label={placeholder} maxLength={step === -1 ? 70 : undefined} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} /></div>
      <div className="bar"><button className="d-ib round" aria-label="Attach"><Icon name="plus" size={14} /></button><span className="sp" />
        <button className={cx('d-ib send', !text.trim() && 'is-disabled')} disabled={!text.trim() || step >= 2} aria-label="Send" onClick={send}><Icon name="arrow-up" size={14} /></button></div></div>
    <p className="obft">Click any answer to change it</p>
  </div>
}

// The result reads like the project's Overview: one card per area with its own specimen (more.fr_result), then where it came from.
function Result({ busy, result, scan, name, onOpen }: { busy: boolean; result?: Workspace; scan?: Awaited<ReturnType<typeof api.scan>>; name: string; onOpen: () => void }) {
  if (busy || !result) return <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-status-line"><span className="d-dots"><i /><i /><i /><i /></span>Reading {scan?.file || 'the repo'}…</div></div>
  const pending = result.proposals.find(item => item.status === 'pending')
  // The pending change applied in memory, so the cards show what the system will hold
  const tokens = Object.fromEntries((pending?.changes || []).filter(c => c.kind === 'token' && c.value).map(c => [c.id, c.value])) as Workspace['system']['tokens']
  const modes = (pending?.changes.find(c => c.kind === 'modes')?.value as string[] | null) || result.system.modes
  const system = { ...result.system, modes: modes || undefined, tokens: { ...result.system.tokens, ...tokens } }
  const colors = tokensIn(system, 'color')
  const shown = colors.slice(0, 8).map(([key]) => css(system, key))
  const font = fontOf(system)
  const type = tokensIn(system, 'typography').length
  const comps = Object.keys(system.components).length
  const card = (spec: ReactNode, title: string, sub: string, none = false) => <div className="frk"><div className={cx('t', none && 'none')}>{spec}</div><b>{title}</b><small>{sub}</small></div>
  const steps: [string, string][] = [[`Read ${scan?.file}`, plural(scan?.colors || 0, 'color')], ...(modes && modes.length > 1 ? [[`Found a ${modes.slice(1).join(' and ')} theme`, plural(modes.length, 'mode')] as [string, string]] : []), ['Drafted one change', plural(Object.keys(tokens).length, 'token')]]
  return <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>
    <div className="d-ans"><p>Here is {name}’s system as it is today, drawn from its own values. Nothing is written to the repo until you apply it.</p></div>
    <ul className="d-steps">{steps.map(([t, v]) => <li key={t}><Icon name="check" size={12} /><span>{t}</span><span className="v">{v}</span></li>)}</ul>
    <div className="res"><div className="frg">
      {card(<span className="bndw"><span className="bnd">{shown.map((c, i) => <i key={i} style={{ background: c }} />)}</span>{colors.length > 8 && <em>+{colors.length - 8}</em>}</span>, 'Color', plural(colors.length, 'token') + ' · ' + (modes && modes.length > 1 ? modesLine(system) : 'Light only'), !colors.length)}
      {type ? card(<span style={{ font: `500 40px/1 ${font || 'system-ui'}`, letterSpacing: '-.03em' }}>Aa</span>, 'Typography', plural(type, 'token') + (font ? ' · ' + font.split(',')[0].replace(/["']/g, '') : ''))
        : card(<span className="ghost" style={{ font: '400 40px/1 Times New Roman,serif' }}>Aa</span>, 'Typography', 'Not set · browser default', true)}
      {comps ? card(<span className="cbt"><span className="b1">Save changes</span><span className="b2">Cancel</span></span>, 'Components', plural(comps, 'component'))
        : card(<span className="cbt ghost"><span className="g1" /><span className="g2" /></span>, 'Components', 'None yet', true)}
    </div>
      <div className="frs"><div><Icon name="file-css" /><span>{plural(Object.keys(tokens).length, 'token')} from {scan?.file}</span></div>
        {!type && !comps && <div><Icon name="sparkle" /><span>Declar can draft type and components</span></div>}
        {!!scan?.issues.length && <div className="w"><Icon name="warning" /><span>{plural(scan.issues.length, 'value')} Declar couldn’t read, listed in the change</span></div>}</div></div>
    <div className="obacts"><span className="sp" /><button className="d-btn primary" onClick={onOpen}>Open {name}</button></div>
  </div>
}
