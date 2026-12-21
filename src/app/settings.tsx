// Settings is a page (D064 and its Linear-style addendum; design side()/app(), frames sc-settings*): opened from
// the account menu or ⌘, at #/settings/:tab. Its tabs take the sidebar's place under "Back to app"; the tab's content is centered
// at 720 under its name. The rows sit straight on the page with one 1px line between them, no cards (#177-181). Real data only: the name kept here, GitHub's login, each agent's own sign-in
// state and its own reported limits, Declar's own runs; no invented numbers.
import { keyName, yours } from '../../shared/platform.ts'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { href, settingsSlugs, slugOf, type SettingsSlug } from './route.ts'
import { initialOf, providerNames, providers, type Connections, type Profile, type Provider, type ProviderState } from '../../shared/workspace.ts'
import type { Limits, Run } from '../../server/usage.ts'
import { api } from '../api.ts'
import type { GithubSetup } from '../../server/gh.ts'
import { AgentMark, Brand, Icon, Tile } from './icons.tsx'
import { useSkeleton } from './skeleton.ts'
import { ago } from './pages.tsx'
import { cx, signIn as openSignIn, useEdgeCut, useExit } from './shell.tsx'
import './settings.css'

export const settingsTabs = [['user-circle', 'Profile'], ['robot', 'Agents'], ['gauge', 'Usage'], ['plugs-connected', 'Outside agents'],
  ['paint-brush', 'Appearance'], ['info', 'About']] as const
export type SettingsTab = typeof settingsTabs[number][1]
/** Opens Settings at a tab from anywhere (⌘, the account menu, the engine banner): it is a page with its own address */
export const openSettings = (tab: SettingsTab = 'Profile') => { location.hash = href({ page: 'settings', tab: slugOf(tab) }) }

// ---------- The Settings sidebar (settings.side): Back to app, then the tabs, in the app sidebar's place
export function SettingsSide({ tab, onBack }: { tab: SettingsSlug; onBack: () => void }) {
  return <nav className="d-side" aria-label="Settings">
    <a className="nv back" href="#" onClick={event => { event.preventDefault(); onBack() }}><Icon name="arrow-left" />Back to app</a>
    <span className="lbl st0">Settings</span>
    {settingsTabs.map(([icon, name]) => <a key={name} className={cx('nv', settingsSlugs[tab] === name && 'on')} aria-current={settingsSlugs[tab] === name ? 'page' : undefined}
      href={href({ page: 'settings', tab: slugOf(name) })}><Icon name={icon} />{name}</a>)}
  </nav>
}

// Each agent's line (settings.agents), where it is managed once signed in, and where to get it when it isn't installed
const agentLine: Record<Provider, string> = { claude: 'Runs on your Claude plan', codex: 'Runs on your ChatGPT plan', opencode: 'Any provider, or local models with Ollama', grok: 'Runs on your xAI account' }
const manage: Record<Provider, string> = { claude: 'https://claude.ai/settings', codex: 'https://chatgpt.com/codex/settings', opencode: 'https://opencode.ai/docs/providers/', grok: 'https://docs.grok.com/build' }
const install: Record<Provider, string> = { claude: 'https://docs.anthropic.com/en/docs/claude-code/setup', codex: 'https://developers.openai.com/codex/cli', opencode: 'https://opencode.ai/docs/', grok: 'https://docs.grok.com/build' }
const plan: Partial<Record<Provider, string>> = { claude: 'Your Claude plan', codex: 'Your ChatGPT plan' }

// ---------- The settings row language without cards (settings.py row/plain/sl), shared with Outside agents
export const ok = (text: string) => <span className="st"><Icon name="check-circle" size={14} />{text}</span>
export const warn = (text: string) => <span className="st w"><Icon name="warning" size={14} />{text}</span>
export const muted = (text: string) => <span className="st mu">{text}</span>
export const Rows = ({ children }: { children: ReactNode }) => <div className="sl">{children}</div>
export const Row = ({ mark, name, line, state, act, className }: { mark?: ReactNode; name: ReactNode; line: ReactNode; state?: ReactNode; act?: ReactNode; className?: string }) =>
  <div className={cx('r', className)}>{mark && <span className="mk">{mark}</span>}<span className="tx"><b>{name}</b><small>{line}</small></span><span className="sp" />{state}{act}</div>
const link = (text: ReactNode, url: string, cls = '') => <a className={cx('d-btn', cls)} href={url} target="_blank" rel="noreferrer">{text}</a>

/** A Settings page's content: centered at 720, headed by the tab's name, or by what opened in place under a way back (settings.window) */
export function SettingsPane({ title, back, children }: { title: string; back?: { label: string; to: string }; children: ReactNode }) {
  return <div className="spg"><div className="spane">{back && <a className="gup2" href={back.to}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />{back.label}</a>}<h1>{title}</h1>{children}</div></div>
}

export function SettingsPage({ tab, connections, profile, saveProfile, setTheme, refresh, version, outside, onOpenChange }: {
  tab: SettingsTab; connections?: Connections; profile: Profile; saveProfile: (next: Profile) => void
  setTheme: (theme: Profile['theme']) => void; refresh: () => void; version: string; outside: ReactNode; onOpenChange: (project: string, proposal: string) => void
}) {
  const signIn = (tool: Provider | 'github') => void openSignIn(tool).then(refresh)
  const body: Record<SettingsTab, () => ReactNode> = {
    Profile: () => <ProfileTab profile={profile} saveProfile={saveProfile} github={connections?.github} refresh={refresh} />,
    Agents: () => <><Rows>{providers.map(id => {
      const s: ProviderState | undefined = connections?.[id]
      const state = !s ? muted('Checking…') : s.state === 'ready' ? ok(profile.provider === id ? 'In use' : 'Signed in') : s.state === 'unavailable' ? muted('Not installed') : warn('Not signed in')
      const act = !s ? null : s.state === 'ready' ? link('Manage', manage[id]) : s.state === 'unavailable' ? link('Install', install[id])
        : <button className="d-btn primary" onClick={() => signIn(id)}>Sign in</button>
      return <Row key={id} mark={<AgentMark name={providerNames[id]} />} name={providerNames[id]} line={agentLine[id]} state={state} act={act} />
    })}</Rows><p className="note">Pick the one in use from the composer. Each agent signs in on its own; Declar never sees a password.</p></>,
    Usage: () => <Usage connections={connections} onOpenChange={onOpenChange} />,
    'Outside agents': () => outside,
    Appearance: () => {
      // Theme: three preview cards, the picked one outlined in ink (sc-settings-appearance, -appearance-dark; 16 Dec 22:30)
      const theme = (value: Profile['theme'], label: string) => <button className={cx(profile.theme === value && 'on')} aria-pressed={profile.theme === value} onClick={() => setTheme(value)}>
        <span className="thv">{value !== 'dark' && <ThemePreview dark={false} />}{value !== 'light' && <ThemePreview dark />}</span>{label}</button>
      return <Rows><Row name="Theme" line={'Declar follows ' + yours + ' unless you pick one'} />
        <div className="thm">{theme('light', 'Light')}{theme('dark', 'Dark')}{theme('system', 'System')}</div></Rows>
    },
    About: () => <><div className="who"><span className="av app"><img src="./app-icon.svg" alt="" /></span><div><b>Declar</b><small className="ver">Version {version}<span className="d-tag">Beta</span></small></div></div>
      <Rows>
        <Row name="Updates" line="New versions are published on GitHub" act={link('Check for updates', 'https://github.com/tonygorb/declar/releases')} />
        <Row name="License" line="AGPL-3.0, open source" act={link('View', 'https://github.com/tonygorb/declar/blob/main/LICENSE')} />
        <Row name="Source" line="github.com/tonygorb/declar" act={link(<><Icon name="arrow-square-out" size={14} />Open</>, 'https://github.com/tonygorb/declar')} />
      </Rows></>
  }
  return <SettingsPane title={tab}>{body[tab]()}</SettingsPane>
}

// ---------- Profile (sc-settings, sc-settings-profile; D063): a name and photo kept on this computer; GitHub is optional
/** A small picture of Declar in a theme: a sidebar and a card, in that theme's own grays (as the design draws it) */
function ThemePreview({ dark }: { dark: boolean }) {
  const [page, side, strong, soft] = dark ? ['#121212', '#1d1d1d', '#3a3a3a', '#2a2a2a'] : ['#ffffff', '#f2f2f2', '#d6d6d6', '#e4e4e4']
  return <span className="thp" style={{ background: page }}>
    <span className="thb" style={{ background: side }}><i style={{ background: strong, width: '60%' }} /><i style={{ background: soft }} /><i style={{ background: soft, width: '70%' }} /></span>
    <span className="thc"><i style={{ background: strong, width: '44%', height: 5 }} /><span className="thw" style={{ background: side }}><i style={{ background: soft }} /><i style={{ background: soft, width: '56%' }} /></span></span></span>
}
/** A photo the person picks, cut to a 128px square in the browser, so only a small image is kept. */
async function squarePhoto(file: File) {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height), size = 128
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size)
  return canvas.toDataURL('image/jpeg', 0.86)
}
function ProfileTab({ profile, saveProfile, github, refresh }: { profile: Profile; saveProfile: (next: Profile) => void; github?: ProviderState; refresh: () => void }) {
  const [name, setName] = useState(profile.name)
  const [error, setError] = useState('')
  // A photo Declar can't read says so in place of the caption under the name (sc-settings-photo-error); GitHub's errors stay below
  const [photoError, setPhotoError] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => setName(profile.name), [profile.name])
  const connected = github?.state === 'ready'
  const photo = profile.photo || (connected ? github?.avatar : undefined)
  const commit = () => { const next = name.trim(); if (next !== profile.name) saveProfile({ ...profile, name: next }) }
  const pick = async (picked?: File) => {
    if (!picked) return
    setError('')
    setPhotoError('')
    try { saveProfile({ ...profile, photo: await squarePhoto(picked) }) } catch { setPhotoError('Declar couldn’t read that image. Try a PNG or JPEG.') }
  }
  // Disconnect stops Declar using GitHub (Publish waits); gh stays signed in for everything else. Connect turns it back on,
  // or opens GitHub's own sign-in when gh isn't signed in.
  const setGithub = async (on: boolean) => {
    setBusy(true); setError('')
    try {
      const next = await api.github(!on)
      if (on && next.github.state !== 'ready') await openSignIn('github')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false); refresh() }
  }
  // gh missing (sc-settings-no-gh): Install gh, as Publish does (D115): GitHub's own release in Declar's folder, then the
  // sign-in, then Connected (sc-settings-gh-installing). The sign-in row is Publish's own (sc-publish-blocked-signin).
  const [setup, setSetup] = useState<GithubSetup>()
  const waiting = setup?.step === 'installing' || setup?.step === 'signing-in'
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void api.githubSetup().then(next => {
      if (next.step === 'done') { setSetup(undefined); refresh() }
      else if (next.step === 'failed') { setSetup(undefined); setError(next.error ?? 'GitHub isn’t connected yet.'); refresh() }
      else setSetup(next)
    }, () => undefined), 1000)
    return () => clearInterval(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])
  const install = async () => {
    setError('')
    try { await api.github(false); setSetup(await api.githubSetup('install')) } catch (e) { setError((e as Error).message) }
  }
  const signing = setup?.step === 'signing-in' && !!setup.code
  const ghRow = setup?.step === 'installing'
    ? <Row mark={<Brand name="github" size={18} />} name="GitHub" line="GitHub’s own release, kept in Declar’s folder. Then you sign in once." state={muted('Installing gh…')} />
    : signing ? <Row mark={<Brand name="github" size={18} />} name="Finish signing in on GitHub" line={'Code ' + setup!.code + ' is copied. Paste it on the page that opened; this goes on by itself.'}
      act={<button className="d-btn" onClick={() => void api.githubSetup('reopen')}><Icon name="arrow-square-out" size={14} />Open GitHub again</button>} />
    : github?.state === 'unavailable' ? <Row mark={<Brand name="github" size={18} />} name="GitHub" line="Publish needs GitHub’s own tool, gh, which isn’t on this computer" state={muted('Not installed')}
      act={<button className="d-btn" disabled={waiting} onClick={() => void install()}>Install gh</button>} />
    : undefined
  return <>
    <div className="who"><span className={cx('av', !photo && profile.name && 'on')}>{photo ? <img src={photo} alt="" referrerPolicy="no-referrer" /> : profile.name ? initialOf(profile.name) : <Icon name="user" size={28} />}</span>
      <div><b className={cx(!profile.name && 'dim')}>{profile.name || 'No name yet'}</b>{photoError ? <small style={{ color: 'var(--danger)' }}>{photoError}</small> : <small>{connected && github?.account ? '@' + github.account + ' on GitHub' : 'Shown next to the changes you make'}</small>}</div>
      <span className="sp" /><button className="d-btn" onClick={() => file.current?.click()}>{photo ? 'Change photo' : 'Add photo'}</button>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => { void pick(event.target.files?.[0]); event.target.value = '' }} /></div>
    <Rows><Row name="Name" line={connected ? 'Shown next to your changes, kept on this computer' : 'Kept on this computer'}
      act={<input className="d-field nm" value={name} placeholder="Your name" aria-label="Name" maxLength={70} onChange={event => setName(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />} /></Rows>
    <h4>{connected ? 'GitHub' : 'GitHub · optional'}</h4>
    <Rows>{ghRow ?? (connected
      ? <Row mark={<Brand name="github" size={18} />} name={'Signed in as ' + (github?.account ?? '')} line="Publish opens pull requests from this account" state={ok('Connected')}
        act={<button className="d-btn" disabled={busy} onClick={() => void setGithub(false)}>Disconnect</button>} />
      : <Row mark={<Brand name="github" size={18} />} name="GitHub" line="Only Publish needs it, to open pull requests" state={muted(github ? 'Not connected' : 'Checking…')}
        act={<button className="d-btn" disabled={busy || !github} onClick={() => void setGithub(true)}>Connect</button>} />)}</Rows>
    <p className="note">{connected ? 'Disconnect and your changes stay in your folder; Publish waits until you connect again.' : 'Without GitHub, applied changes stay in your folder. Commit them yourself, or Export the system.'}</p>
    {error && <p className="d-err">{error}</p>}
  </>
}

// ---------- Usage (sc-settings-usage, -runs, -run; D063): Runs first, then one tab per agent that is set up on this computer
const took = (seconds: number) => seconds < 60 ? seconds + 's' : seconds < 3600 ? Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's' : Math.floor(seconds / 3600) + 'h ' + Math.round((seconds % 3600) / 60) + 'm'
function when(iso: string) {
  const at = new Date(iso), minutes = Math.round((Date.now() - at.getTime()) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + ' min ago'
  const today = new Date(); today.setHours(0, 0, 0, 0)
  if (at >= today) return Math.round(minutes / 60) === 1 ? '1 hour ago' : Math.round(minutes / 60) + ' hours ago'
  if (at.getTime() >= today.getTime() - 86_400_000) return 'Yesterday'
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
// A phone shows the last 20 weeks, so each day stays a dot a thumb can read (D120); wider screens show 40
const weeksShown = () => typeof matchMedia === 'function' && matchMedia('(max-width: 599px)').matches ? 20 : 40
function Heat({ runs, summary, weeks }: { runs: Run[]; summary: string; weeks: number }) {
  const { cols, labels } = useMemo(() => {
    const day = (d: Date) => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate()
    const count = new Map<string, number>()
    for (const run of runs) { const key = day(new Date(run.at)); count.set(key, (count.get(key) ?? 0) + 1) }
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const first = new Date(today); first.setDate(today.getDate() - today.getDay() - (weeks - 1) * 7)
    const cols: string[][] = [], labels: { at: number; text: string }[] = []
    let month = -1
    for (let w = 0; w < weeks; w++) {
      const start = new Date(first); start.setDate(first.getDate() + w * 7)
      if (start.getMonth() !== month && start.getDate() <= 7) { labels.push({ at: w / weeks * 100, text: start.toLocaleDateString('en-US', { month: 'short' }) }); month = start.getMonth() }
      cols.push(Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start); d.setDate(start.getDate() + i)
        if (d > today) return 'fut'
        const n = count.get(day(d)) ?? 0
        return n === 0 ? 'l0' : n === 1 ? 'l1' : n < 4 ? 'l2' : 'l3'
      }))
    }
    return { cols, labels }
  }, [runs, weeks])
  return <div className="heat"><div className="hm">{labels.map(l => <small key={l.at} style={{ left: l.at.toFixed(2) + '%' }}>{l.text}</small>)}</div>
    <div className="hg">{cols.map((col, i) => <span key={i}>{col.map((level, j) => <i key={j} className={level} />)}</span>)}</div>
    {/* The summary sits in the legend row, on the left (22:22), as GitHub's contribution graph footer */}
    <div className="hl"><small>{summary}</small><span className="sp" /><small>Less</small><i className="l0" /><i className="l1" /><i className="l2" /><i className="l3" /><small>More</small></div></div>
}

function Usage({ connections, onOpenChange }: { connections?: Connections; onOpenChange: (project: string, proposal: string) => void }) {
  const [view, setView] = useState<'Runs' | Provider>('Runs')
  const [runs, setRuns] = useState<Run[]>()
  const [open, setOpen] = useState<Run>()
  const [tabsRef, tabsCut] = useEdgeCut<HTMLDivElement>(providers.length)
  const [weeks] = useState(weeksShown)
  useEffect(() => { void api.runs().then(setRuns, () => setRuns([])) }, [])
  const held = useSkeleton(!runs)
  // An agent you have set up is one that is installed on this computer
  const agents = providers.filter(id => connections?.[id] && connections[id].state !== 'unavailable')
  if (open) {
    const status = (s: string) => s[0].toUpperCase() + s.slice(1)
    return <>
      <button className="gup2" onClick={() => setOpen(undefined)}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Runs</button>
      <div className="rh"><b>{open.title}</b><small><AgentMark name={providerNames[open.provider]} size={14} />{[providerNames[open.provider], open.project.title, open.kind, took(open.seconds), when(open.at)].join(' · ')}</small></div>
      {open.asked && <><h4>Asked</h4><p className="qt">{open.asked}</p></>}
      {open.steps.length > 0 && <><h4>Steps</h4><div className="utab">{open.steps.map((step, i) =>
        <div key={i} className={cx('ut st3', step.bad && 'bad')}><span><Icon name={step.bad ? 'warning' : 'check'} size={14} />{step.label}</span><span className="nm">{step.detail}</span></div>)}</div></>}
      {open.made.length > 0 && <><h4>Made</h4><Rows>{open.made.map(made => <Row key={made.id} mark={<Tile icon="git-diff" color="#52525B" size={16} />} name={made.title} line={made.line}
        state={<span className="st"><span className="d-status">{status(made.status)}</span></span>} act={<button className="d-btn" onClick={() => onOpenChange(open.project.id, made.id)}>Open</button>} />)}</Rows></>}
      <p className="note">No commands run, no files written.</p>
    </>
  }
  const tabs = <div className="utabs" ref={tabsRef} data-cut={tabsCut} role="tablist" aria-label="Usage">
    <button role="tab" aria-selected={view === 'Runs'} className={cx(view === 'Runs' && 'on')} onClick={() => setView('Runs')}><Icon name="list-bullets" size={14} />Runs</button>
    {agents.map(id => <button key={id} role="tab" aria-selected={view === id} className={cx(view === id && 'on')} onClick={() => setView(id)}><AgentMark name={providerNames[id]} size={14} />{providerNames[id]}</button>)}</div>
  if (view !== 'Runs') return <>{tabs}<AgentLimits key={view} provider={view} /></>
  const since = Date.now() - weeks * 7 * 86_400_000
  const recent = (runs ?? []).filter(run => Date.parse(run.at) >= since)
  return <>{tabs}
    <Heat runs={recent} weeks={weeks} summary={!runs ? ' ' : (recent.length === 1 ? '1 run' : recent.length + ' runs') + ' in the last ' + weeks + ' weeks' + (recent.length ? ' · ' + took(recent.reduce((n, run) => n + run.seconds, 0)) + ' in all' : '')} />
    {!runs && <div aria-busy="true" aria-label="Reading the runs">{held && <div className="skel"><i /><i /><i /></div>}</div>}
    {runs && held && <div className="skel"><i /><i /><i /></div>}
    {runs && !held && (runs.length ? <div className="utab"><div className="ut hd"><span>Run</span><span>Agent</span><span className="nm">Took</span><span className="nm">When</span><span /></div>
      {runs.map(run => <button key={run.id} className="ut" onClick={() => setOpen(run)}><span><b>{run.title}</b><small>{run.project.title} · {run.kind}</small></span>
        <span className="ag2"><AgentMark name={providerNames[run.provider]} size={14} />{providerNames[run.provider]}</span>
        <span className="nm">{took(run.seconds)}</span><span className="nm">{when(run.at)}</span><span className="cv"><Icon name="caret-right" size={14} /></span></button>)}</div>
      : <p className="note">Each time Declar runs your agent, the run shows here: what you asked, what it did and how long it took.</p>)}
  </>
}

function AgentLimits({ provider }: { provider: Provider }) {
  const [limits, setLimits] = useState<Limits>()
  const [loading, setLoading] = useState(true)
  const load = () => { setLoading(true); void api.limits(provider).then(setLimits, e => setLimits({ provider, meters: [], error: (e as Error).message })).finally(() => setLoading(false)) }
  useEffect(load, [provider])
  const name = providerNames[provider]
  const held = useSkeleton(loading && !limits?.meters.length)
  const source = plan[provider] ? plan[provider] + ' · from ' + name + '’s own limits' : name
  const updated = limits?.updated ? ' · updated ' + ago(limits.updated) : ''
  const reset = (meter: Limits['meters'][number]) => meter.reset ?? (meter.resetsAt ? 'Resets ' + resetText(meter.resetsAt) : '')
  return <>
    <div className="uh"><small>{loading ? source : source + updated}</small><span className="sp" />
      {/* A busy control (D081): the spinner takes the icon's place, the label stays, the button is off until it's done */}
      {plan[provider] && <button className="d-btn quiet" disabled={loading} aria-busy={loading || undefined} onClick={load}>{loading ? <span className="spn" /> : <Icon name="arrows-clockwise" size={14} />}Refresh</button>}</div>
    {!held && limits && limits.meters.length > 0 && <Rows>{limits.meters.map(meter => <div key={meter.label} className="r mt"><span className="tx"><b>{meter.label}</b><small>{reset(meter)}</small></span><span className="sp" />
      <span className="bar"><i style={{ width: Math.min(100, meter.pct) + '%' }} /></span><span className="pc">{Math.round(meter.pct)}% used</span></div>)}</Rows>}
    {/* Loading (sc-states-2): the tab keeps its shape and the rows fill in, no words of its own */}
    {loading && !limits?.meters.length && <div aria-busy="true" aria-label={'Reading ' + name + '’s limits'}>{held && <div className="skel"><i /><i /></div>}</div>}
    {!loading && held && <div className="skel"><i /><i /></div>}
    {!loading && !held && limits && !limits.meters.length && <p className="note">{limits.error ?? name + ' doesn’t report plan limits to Declar.'}</p>}
  </>
}
function resetText(iso: string) {
  const at = new Date(iso), today = new Date()
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return at.toDateString() === today.toDateString() ? time : at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + time
}

// ---------- Keyboard shortcuts (sc-shortcuts): its own dialog again (#180), from the account menu or ⌘/
export function ShortcutsDialog({ close }: { close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  // Focus goes to the dialog once, on open, not on every redraw of the page behind (as Dialog, QA 17 Dec 12:59)
  const closing = useRef(close)
  closing.current = close
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') closing.current() }
    addEventListener('keydown', key); box.current?.focus()
    return () => removeEventListener('keydown', key)
  }, [])
  const scrim = useRef<HTMLDivElement>(null)
  useExit(scrim)
  const k = (text: string, ...keys: string[]) => <div className="kr" key={text}><span>{text}</span><span className="k">{keys.map((key, i) => <i key={i}>{keyName(key)}</i>)}</span></div>
  const g = (title: string, rows: ReactNode[]) => <section><h4>{title}</h4><div className="kb">{rows}</div></section>
  return <div ref={scrim} className="scrim" onPointerDown={event => { if (event.target === event.currentTarget) close() }}>
    <div ref={box} className="d-dialog kdlg" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1}>
      <div className="kh"><h3>Keyboard shortcuts</h3><span className="sp" /><button className="d-ib" aria-label="Close" onClick={close}><Icon name="x" /></button></div>
      <div className="kc">
        <div>{g('Anywhere', [k('Search', '⌘', 'K'), k('New conversation', '⌘', 'N'), k('Show or hide the conversation', '⌘', 'J'), k('Settings', '⌘', ','), k('Keyboard shortcuts', '⌘', '/')])}
          {g('Conversation', [k('Send', '↵'), k('New line', '⇧', '↵'), k('Stop Declar', 'Esc'), k('Attach a file', '⌘', 'U')])}</div>
        <div>{g('Tokens', [k('Move between rows', '↑', '↓'), k('Add to the conversation', '↵'), k('Edit', 'E'), k('Copy the value', '⌘', 'C')])}
          {g('Changes', [k('Apply', '⌘', '↵'), k('Reject', '⌘', '⌫'), k('Publish', '⌘', '⇧', 'P')])}</div>
      </div>
    </div>
  </div>
}
