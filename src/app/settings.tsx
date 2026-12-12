// Settings is a window with tabs (D060, design, frames sc-settings*): opened from the account menu or ⌘, over
// whatever page is open. The tab list on the left, the tab's rows on the right in the settings row language (sbox2/srow).
// Real data only: GitHub's login, each agent's own sign-in state, Declar's own conversations; no invented numbers.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { providerNames, providers, type Connections, type Profile, type Provider, type ProviderState } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { AgentMark, Brand, Icon, Logo } from './icons.tsx'
import { plural } from './model.ts'
import { cx } from './shell.tsx'
import './settings.css'

export const settingsTabs = [['user-circle', 'Profile'], ['robot', 'Agents'], ['gauge', 'Usage'], ['plugs-connected', 'Outside agents'],
  ['paint-brush', 'Appearance'], ['keyboard', 'Shortcuts'], ['info', 'About']] as const
export type SettingsTab = typeof settingsTabs[number][1]
/** Opens the window from anywhere (a link inside the conversation, the engine banner): the shell listens for it. */
export const openSettings = (tab: SettingsTab = 'Profile') => dispatchEvent(new CustomEvent('declar:settings', { detail: tab }))

// Each agent's line (settings.agents), where it is managed once signed in, and where to get it when it isn't installed
const agentLine: Record<Provider, string> = { claude: 'Runs on your Claude plan', codex: 'Runs on your ChatGPT plan', opencode: 'Any model provider, or local models with Ollama', grok: 'Signs in with your xAI account' }
const manage: Record<Provider, string> = { claude: 'https://claude.ai/settings', codex: 'https://chatgpt.com/codex/settings', opencode: 'https://opencode.ai/docs/providers/', grok: 'https://docs.grok.com/build' }
const install: Record<Provider, string> = { claude: 'https://docs.anthropic.com/en/docs/claude-code/setup', codex: 'https://developers.openai.com/codex/cli', opencode: 'https://opencode.ai/docs/', grok: 'https://docs.grok.com/build' }
const usagePage: Partial<Record<Provider, string>> = { claude: 'https://claude.ai/settings/usage', codex: 'https://chatgpt.com/codex/settings/usage' }

const ok = (text: string) => <span className="sst"><Icon name="check-circle" size={14} />{text}</span>
const warn = (text: string) => <span className="sst"><Icon name="warning" size={14} />{text}</span>
const muted = (text: string) => <span className="muted">{text}</span>
const link = (text: ReactNode, url: string, cls = 'on-window') => <a className={cx('d-btn sbtn2', cls)} href={url} target="_blank" rel="noreferrer">{text}</a>
const row = (mark: ReactNode, name: string, line: string, state: ReactNode, act: ReactNode) =>
  <div className="srow"><span className="lgt">{mark}</span><span className="tx"><b>{name}</b><small>{line}</small></span><span className="sp" />{state}{act}</div>
const plain = (name: string, line: string, right: ReactNode) => <div className="srow"><span className="tx"><b>{name}</b><small>{line}</small></span><span className="sp" />{right}</div>

export function SettingsWindow({ tab, onTab, close, connections, profile, setTheme, refresh, version, outside }: {
  tab: SettingsTab; onTab: (tab: SettingsTab) => void; close: () => void; connections?: Connections; profile: Profile
  setTheme: (theme: Profile['theme']) => void; refresh: () => void; version: string; outside: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('.d-dialog')) close() }
    addEventListener('keydown', key)
    box.current?.focus()
    return () => removeEventListener('keydown', key)
  }, [close])
  const signIn = (tool: Provider | 'github') => void api.signIn(tool).then(refresh)
  const body: Record<SettingsTab, () => ReactNode> = {
    Profile: () => { const github = connections?.github; return <div className="sbox2">{github?.state === 'ready'
      ? row(<Brand name="github" />, github.account || 'GitHub', 'Your name and avatar come from GitHub', ok('Connected'), link('Manage', 'https://github.com/settings/applications'))
      : row(<Brand name="github" />, 'GitHub', 'Your name and avatar come from GitHub', github ? warn('Not connected') : muted('Checking…'),
        <button className="d-btn primary sbtn2" disabled={!github} onClick={() => signIn('github')}>Connect GitHub</button>)}</div> },
    Agents: () => <><div className="sbox2">{providers.map(id => {
      const s: ProviderState | undefined = connections?.[id]
      const state = !s ? muted('Checking…') : s.state === 'ready' ? ok(profile.provider === id ? 'In use' : 'Signed in') : s.state === 'unavailable' ? muted('Not installed') : warn('Not signed in')
      const act = !s ? null : s.state === 'ready' ? link('Manage', manage[id]) : s.state === 'unavailable' ? link('Install', install[id])
        : <button className="d-btn primary sbtn2" onClick={() => signIn(id)}>Sign in</button>
      return <div key={id} style={{ display: 'contents' }}>{row(<AgentMark name={providerNames[id]} />, providerNames[id], agentLine[id], state, act)}</div>
    })}</div><h4>Pick the one in use from the composer. Each agent runs on its own sign-in; Declar never sees your password.</h4></>,
    Usage: () => <Usage connections={connections} signIn={signIn} />,
    'Outside agents': () => outside,
    Appearance: () => {
      const theme = (value: Profile['theme'], label: ReactNode) => <button className={profile.theme === value ? 'on' : ''} onClick={() => setTheme(value)}>{label}</button>
      return <div className="sbox2">{plain('Theme', 'Declar follows your Mac unless you pick one',
        <span className="two">{theme('light', <><Icon name="sun" size={14} />Light</>)}{theme('dark', <><Icon name="moon" size={14} />Dark</>)}{theme('system', 'System')}</span>)}</div>
    },
    Shortcuts: () => <ShortcutColumns />,
    About: () => <><div className="abt"><span className="lm"><Logo size={22} /></span><div><b>Declar</b><small>Version {version}</small></div></div>
      <div className="sbox2">
        {plain('Updates', 'New versions are published on GitHub', link('Check for updates', 'https://github.com/tonygorb/declar/releases'))}
        {plain('License', 'AGPL-3.0, open source', link('View', 'https://github.com/tonygorb/declar/blob/main/LICENSE'))}
        {plain('Source', 'github.com/tonygorb/declar', link(<><Icon name="arrow-square-out" size={14} />Open</>, 'https://github.com/tonygorb/declar'))}
      </div></>
  }
  return <div className="scrim" onPointerDown={event => { if (event.target === event.currentTarget) close() }}>
    <div ref={box} className="swin" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1}>
      <nav className="snav" role="tablist" aria-label="Settings"><h3>Settings</h3>
        {settingsTabs.map(([icon, name]) => <button key={name} role="tab" aria-selected={tab === name} className={cx(tab === name && 'on')} onClick={() => onTab(name)}>
          <Icon name={icon} />{name}</button>)}</nav>
      <div className="spane" role="tabpanel" aria-label={tab}><button className="d-ib x" aria-label="Close" onClick={close}><Icon name="x" /></button>
        <h2>{tab}</h2>{body[tab]()}</div>
    </div>
  </div>
}

// Usage (sc-settings-usage): each agent's plan limits stay on its own page (Check opens it), and Declar's own runs this week
function Usage({ connections, signIn }: { connections?: Connections; signIn: (tool: Provider) => void }) {
  const [runs, setRuns] = useState<{ title: string; provider: Provider }[]>()
  useEffect(() => { void api.runsWeek().then(setRuns, () => setRuns([])) }, [])
  const limit = (id: 'claude' | 'codex', line: string, signedOut: string) => {
    const s = connections?.[id]
    return row(<AgentMark name={providerNames[id]} />, providerNames[id], s?.state === 'ready' ? line : signedOut,
      s?.state === 'ready' ? muted('Not checked yet') : muted(s?.state === 'unavailable' ? 'Not installed' : s ? 'Not signed in' : 'Checking…'),
      s?.state === 'ready' ? link('Check', usagePage[id]!) : s?.state === 'signed-out' ? <button className="d-btn on-window sbtn2" onClick={() => signIn(id)}>Sign in</button> : null)
  }
  const used = [...new Set((runs ?? []).map(run => run.provider))].map(id => providerNames[id])
  const on = used.length === 1 ? (runs!.length > 1 ? 'all on ' : 'on ') + used[0] : used.length ? 'on ' + used.slice(0, -1).join(', ') + ' and ' + used.at(-1) : ''
  return <><h4 style={{ marginTop: 0 }}>Plan limits</h4>
    <div className="sbox2">{limit('claude', 'Session and weekly limits, from Claude Code', 'Sign in to see your Claude plan’s limits')}{limit('codex', 'Session and weekly limits, from Codex', 'Sign in to see your ChatGPT plan’s limits')}</div>
    <h4>Declar</h4>
    <div className="sbox2">{plain('Runs this week', !runs ? 'Counting…' : runs.length ? runs.slice(0, 4).map(run => run.title).join(', ') + (runs.length > 4 ? ' and ' + plural(runs.length - 4, 'more') : '') : 'No conversations in the last seven days',
      <span className="sst">{runs?.length ? runs.length + ' · ' + on : runs ? '0' : ''}</span>)}</div></>
}

/** The shortcut groups (more.shortcut_cols), shared by Settings › Shortcuts. ⌘/ opens this tab. */
export function ShortcutColumns() {
  const k = (text: string, ...keys: string[]) => <div className="kr" key={text}><span>{text}</span><span className="k">{keys.map((key, i) => <i key={i}>{key}</i>)}</span></div>
  const g = (title: string, rows: ReactNode[]) => <section><h4>{title}</h4><div className="kb">{rows}</div></section>
  return <div className="kc">
    <div>{g('Anywhere', [k('Search', '⌘', 'K'), k('New conversation', '⌘', 'N'), k('Show or hide the conversation', '⌘', 'J'), k('Settings', '⌘', ','), k('Keyboard shortcuts', '⌘', '/')])}
      {g('Conversation', [k('Send', '↵'), k('New line', '⇧', '↵'), k('Stop Declar', 'Esc'), k('Attach a file', '⌘', 'U')])}</div>
    <div>{g('Tokens', [k('Move between rows', '↑', '↓'), k('Add to the conversation', '↵'), k('Edit', 'E'), k('Copy the value', '⌘', 'C')])}
      {g('Changes', [k('Apply', '⌘', '↵'), k('Reject', '⌘', '⌫'), k('Publish', '⌘', '⇧', 'P')])}</div>
  </div>
}
