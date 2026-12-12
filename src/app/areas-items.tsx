// Components (Storybook's docs pattern, D024) and Guidelines (a reading page), read from system.components and system.guidelines.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { modesOf, type System } from '../../shared/system.ts'
import { Icon } from './icons.tsx'
import { Empty } from './states.tsx'
import { css, fontOf, plural } from './model.ts'
import { go, href } from './route.ts'
import { Frame, ModePick, More, Table, Toolbar, copy, matches, pendingLine, pendingOf, type AreaProps } from './areas-parts.tsx'
import { PageHead as PageHeadShim, cx } from './shell.tsx'

// ---------- Specimens: a component drawn in the system's own values (never Declar's), in one mode
const roles: Record<string, string[]> = {
  primary: ['action.primary', 'primary.fill', 'primary'], on: ['on.primary', 'action.on', 'primary.foreground'], quiet: ['surface.quiet', 'inset', 'muted'],
  ink: ['ink.primary', 'ink', 'foreground', 'text.primary'], muted: ['ink.muted', 'ink.2', 'muted.foreground', 'text.muted'], panel: ['surface.panel', 'object', 'card', 'surface.canvas'],
  line: ['line.subtle', 'line', 'border'], success: ['feedback.success', 'positive', 'success']
}
const fallback: Record<string, string> = { primary: 'var(--ink)', on: 'var(--page)', quiet: 'var(--inset)', ink: 'var(--ink)', muted: 'var(--ink-3)', panel: 'var(--object)', line: 'var(--line)', success: 'var(--positive)' }
function palette(system: System, mode?: string) {
  const out: Record<string, string> = {}
  for (const [role, keys] of Object.entries(roles)) {
    const key = keys.find(k => system.tokens[k]?.type === 'color')
    out[role] = (key && css(system, key, mode)) || fallback[role]
  }
  return out
}
export function Specimen({ system, kind, mode, name, example }: { system: System; kind?: string; mode?: string; name: string; example?: string }) {
  const c = palette(system, mode)
  const style = { '--sp-primary': c.primary, '--sp-on': c.on, '--sp-ink': c.ink, '--sp-muted': c.muted, '--sp-panel': c.panel, '--sp-line': c.line, '--sp-font': fontOf(system) } as CSSProperties
  const body: Record<string, ReactNode> = {
    button: <span style={{ display: 'flex', gap: 8 }}><span className="sbtn" style={{ background: c.primary, color: c.on }}>Save changes</span><span className="sbtn" style={{ background: c.quiet, color: c.ink }}>Cancel</span></span>,
    input: <label className="sp-in">Workspace name<span>Studio</span></label>,
    badge: <span className="sbadge" style={{ color: c.success, background: c.quiet }}>Ready</span>,
    card: <div className="sp-card"><b>Project settings</b>Manage this workspace.</div>,
    select: <label className="sp-in">Appearance<span>System<b style={{ fontWeight: 400, color: c.muted }}>⌄</b></span></label>,
    toggle: <label className="sp-tg">Show previews<i /></label>
  }
  return <span style={{ ...style, display: 'contents' }}>{kind && body[kind] ? body[kind] : <span className="sample">{example || name}</span>}</span>
}

// ---------- Components
export function Components(p: AreaProps) {
  const { workspace } = p
  const { system } = workspace
  const modes = modesOf(system)
  const [mode, setMode] = useState(modes[0] ?? '')
  const [q, setQ] = useState('')
  const pending = pendingOf(workspace)
  const all = Object.entries(system.components)
  const shown = all.filter(([id, item]) => matches(q, id, item.name, item.description))
  const line = [plural(all.length, 'component'), modes.length > 1 ? 'shown in ' + mode : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  return <Frame p={p}>{p.bar}
    <PageHeadShim title="Components" line={line} acts={<ModePick modes={modes} mode={mode} setMode={setMode} />}
      tools={all.length ? <Toolbar placeholder="Search components" q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={() => p.ui.setEditing('component:new')} add="Add component" /> : undefined} />
    <div className="body">{shown.length
      ? <div className="ctiles">{shown.map(([id, item]) => <a className="ctile" key={id} href={href({ ...p.route, view: id, entry: undefined })}>
        <div className="stage"><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} example={item.example} /></div>
        <div className="ft"><b>{item.name}</b>{pending.components.has(id) && <span className="d-status">Pending</span>}<small>{item.source}</small></div></a>)}</div>
      : q ? <Empty icon="magnifying-glass" text={'No components match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : <Empty icon="cube" text="No components yet." action="Add component" onAction={() => p.ui.setEditing('component:new')} />}</div></Frame>
}

export function ComponentPage(p: AreaProps & { id: string }) {
  const { workspace, id } = p
  const { system } = workspace
  const item = system.components[id]
  const modes = modesOf(system)
  const [mode, setMode] = useState(modes[0] ?? '')
  const pending = pendingOf(workspace)
  const up = { text: 'Components', to: href({ ...p.route, view: undefined, entry: undefined }) }
  if (!item) return <Frame p={p}>{p.bar}<PageHeadShim title="Not found" line="This component is not in the system." up={up} /><div className="body" /></Frame>
  const edit = () => p.ui.setEditing('component:' + id)
  const body = <>
    {item.description && <section className="sec"><div className="prose"><p>{item.description}</p></div></section>}
    <section className="sec"><div className="sh"><h2>Preview</h2></div>
      <div className="canvas"><div className="bar"><span className="t">{item.name}</span><span className="sp" style={{ flex: 1 }} />
        {modes.length > 1 && <span className="minitab">{modes.map(m => <button key={m} className={cx(m === mode && 'on')} onClick={() => setMode(m)}>{m}</button>)}</span>}
        {item.example && <button className="d-btn" onClick={() => copy(item.example)}><Icon name="copy" size={14} />Copy code</button>}</div>
        <div className="stage"><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} example={item.example} /></div>
        {item.example && <div className="code">{item.example}</div>}</div></section>
  </>
  const line = [item.source, pending.components.has(id) ? 'Pending change' : ''].filter(Boolean).join(' · ')
  return <Frame p={p}>{p.bar}
    <PageHeadShim title={item.name} up={up} line={<>{line}{item.story && <>{line ? ' · ' : ''}<a href={item.story} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Storybook</a></>}</>}
      acts={<><button className="d-btn" onClick={edit}><Icon name="pencil-simple" size={14} />Edit</button></>} />
    <div className="body">{body}</div></Frame>
}

// ---------- Guidelines
const plain = (body: string) => body.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()
export function Guidelines(p: AreaProps) {
  const { workspace, route } = p
  const { system } = workspace
  const [q, setQ] = useState('')
  const pending = pendingOf(workspace)
  const all = Object.entries(system.guidelines)
  const rows = useMemo(() => all.filter(([id, item]) => matches(q, id, item.name, item.body)).map(([id, item]) => ({ key: id, cells: [
    <span className="k" key="k">{item.name}{pending.guidelines.has(id) && <span className="d-status" style={{ marginLeft: 8 }}>Pending</span>}</span>,
    <span className="m" key="m">{plain(item.body)}</span>] })), [all, q, pending.guidelines])
  return <Frame p={p}>{p.bar}
    <PageHeadShim title="Guidelines" line={[plural(all.length, 'guideline'), pendingLine(pending.list.length)].filter(Boolean).join(' · ')}
      tools={all.length ? <Toolbar placeholder="Search guidelines" q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={() => p.ui.setEditing('guideline:new')} add="Add guideline" /> : undefined} />
    <div className="body"><div className="glist2"><Table cols={p.compact ? 'minmax(0,1fr)' : '200px minmax(0,1fr)'} labels={[]} empty={q ? <Empty icon="magnifying-glass" text={'No guidelines match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : <Empty icon="book-open" text="No guidelines yet." action="Add guideline" onAction={() => p.ui.setEditing('guideline:new')} />}
      groups={rows.length ? [{ name: '', rows }] : []} selected="" onSelect={id => go({ ...route, view: id, entry: undefined })} /></div></div></Frame>
}

export function GuidelinePage(p: AreaProps & { id: string }) {
  const { workspace, id } = p
  const item = workspace.system.guidelines[id]
  const pending = pendingOf(workspace)
  const up = { text: 'Guidelines', to: href({ ...p.route, view: undefined, entry: undefined }) }
  if (!item) return <Frame p={p}>{p.bar}<PageHeadShim title="Not found" line="This guideline is not in the system." up={up} /><div className="body" /></Frame>
  return <Frame p={p}>{p.bar}
    <PageHeadShim title={item.name} up={up} line={pending.guidelines.has(id) ? 'Pending change' : undefined}
      acts={<button className="d-btn" onClick={() => p.ui.setEditing('guideline:' + id)}><Icon name="pencil-simple" size={14} />Edit</button>} />
    <div className="body"><div className="prose"><Markdown>{item.body}</Markdown></div></div></Frame>
}
