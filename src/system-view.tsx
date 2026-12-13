import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Boxes, Check, CircleDot, Component, GitPullRequest, Layers3, Palette, Plus, Search, SlidersHorizontal, Sparkles, Upload } from 'lucide-react'
import Markdown from 'react-markdown'
import { references } from '../shared/starter.ts'
import { cssValue, hexColor, resolveToken, searchSystem, tokenValue, type Change, type Draft, type EntryKind, type Proposal, type System, type Token } from '../shared/system.ts'
import type { Workspace } from '../shared/workspace.ts'
import { Badge, Button, Card, External, Modal, Revision, Select, Status, TextInput, Toggle } from './ui.tsx'

export type View = 'overview' | 'tokens' | 'components' | 'guidelines' | 'changes' | 'library' | 'settings'
export const kindForView = { tokens: 'token', components: 'component', guidelines: 'guideline' } as const
export const views = { overview: 'Overview', tokens: 'Tokens', components: 'Components', guidelines: 'Guidelines', changes: 'Changes', library: 'Library', settings: 'Settings' }
export const entryKey = (kind: EntryKind, id: string) => kind + ':' + id
const kindLabel = { token: 'Token', component: 'Component', guideline: 'Guideline' }

export function Heading({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</header>
}

function SpecimenStage({ system, pick }: { system: System; pick: (key: string) => void }) {
  const specimens = Object.entries(system.components).filter(([, item]) => item.specimen)
  const [selected, setSelected] = useState('')
  const [onInk, setOnInk] = useState(false)
  const current = specimens.find(([id]) => id === selected) ?? specimens[0]
  if (!current) return null
  const [id, component] = current
  const tokens = ['action.primary', 'surface.canvas', 'ink.primary'].filter(key => Object.hasOwn(system.tokens, key))
  const variables = Object.fromEntries(Object.entries(system.tokens).map(([key, token]) => ['--' + key.replaceAll('.', '-'), cssValue(token)])) as CSSProperties

  return <section className="preview-deck" aria-label="Component preview">
    <div className="preview-toolbar">
      <div className="preview-tabs" role="group" aria-label="Preview component">
        {specimens.map(([key, item]) => <button type="button" key={key} aria-pressed={key === id} onClick={() => setSelected(key)}>{item.name}</button>)}
      </div>
      <select className="preview-select" aria-label="Preview component" value={id} onChange={e => setSelected(e.target.value)}>
        {specimens.map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
      </select>
      <button type="button" className="preview-surface" aria-label="Preview on dark surface" aria-pressed={onInk} onClick={() => setOnInk(!onInk)}>
        <span className="surface-sample" />{onInk ? 'Dark surface' : 'Light surface'}
      </button>
    </div>
    <div className={'preview-field' + (onInk ? ' on-ink' : '')} style={variables}>
      <div className="preview-display"><Specimen key={id} type={component.specimen!} /></div>
    </div>
    <footer className="preview-caption">
      <div className="preview-tokens" aria-label="Preview tokens">
        {tokens.map(key => <button type="button" key={key} title={key} onClick={() => pick(entryKey('token', key))}>
          <span style={{ background: cssValue(resolveToken(system.tokens, key)) }} /><code>{key}</code>
        </button>)}
      </div>
      <Button tone="quiet" onClick={() => pick(entryKey('component', id))}>Inspect {component.name.toLowerCase()} <ArrowUpRight size={14} /></Button>
    </footer>
  </section>
}

export function Overview({ workspace, openView, pick, publish, doExport }: {
  workspace: Workspace; openView: (view: View) => void; pick: (key: string) => void; publish: () => void; doExport: () => void
}) {
  const { system, proposals } = workspace
  const tokens = Object.entries(system.tokens)
  const colors = tokens.filter(([, token]) => token.type === 'color')
  const featuredColors = colors.filter(([id]) => id.startsWith('action.') || id.startsWith('surface.') || id.startsWith('ink.')).slice(0, 9)
  const swatches = featuredColors.length > 2 ? featuredColors : colors.slice(0, 9)
  const hasSpecimens = Object.values(system.components).some(item => item.specimen)
  return <div className="system-overview">
    <Heading title={system.name} actions={<><Button onClick={doExport}><ArrowDownToLine size={15} /> Export</Button><Button onClick={publish}><GitPullRequest size={15} /> Publish</Button></>}>
      {system.description || 'Add tokens, components, and guidelines to get started.'}
    </Heading>
    <div className="overview-meta"><span className="status-dot" /> Approved system <Revision value={workspace.revision} /></div>
    <div className="overview-canvas">
      <section className="specimen-section">
        <div className="section-heading"><h2>Live specimens</h2><Button tone="quiet" onClick={() => openView('components')}>Components <ArrowRight size={14} /></Button></div>
        {hasSpecimens ? <SpecimenStage system={system} pick={pick} /> : <div className="empty-state"><Component size={23} /><h2>No live specimens</h2><p>Open Components to add an entry or link a component source.</p></div>}
      </section>
      <section className="foundation-section">
        <div className="section-heading"><h2>Foundations</h2><Button tone="quiet" onClick={() => openView('tokens')}>{tokens.length} tokens <ArrowRight size={14} /></Button></div>
        {swatches.length > 0 && <div className="palette-strip" aria-label="Approved colors">
          {swatches.map(([id]) => <button type="button" key={id} aria-label={id} title={id} style={{ background: cssValue(resolveToken(system.tokens, id)) }} onClick={() => pick(entryKey('token', id))} />)}
        </div>}
        <div className="foundation-list">
          {([{ type: 'color', label: 'Color' }, { type: 'fontFamily', label: 'Typography' }, { type: 'dimension', label: 'Dimensions' }] as const).map(({ type, label }) => {
            const entries = tokens.filter(([, token]) => token.type === type)
            const featured = entries.find(([id]) => id === 'action.primary' || id === 'font.ui' || id === 'radius.control') ?? entries[0]
            return <button type="button" className="foundation-row" key={type} onClick={() => featured ? pick(entryKey('token', featured[0])) : openView('tokens')}>
              <span><strong>{label}</strong><small>{entries.length} {entries.length === 1 ? 'token' : 'tokens'}</small></span>
              {featured && <code>{tokenValue(resolveToken(system.tokens, featured[0]))}</code>}<ArrowUpRight size={14} />
            </button>
          })}
        </div>
      </section>
    </div>
    <div className="overview-ledger">
      <button type="button" className="system-index-row" onClick={() => openView('guidelines')}>
        <BookOpen size={18} /><span><strong>Guidelines</strong><small>Rules and usage examples</small></span><data value={Object.keys(system.guidelines).length}>{Object.keys(system.guidelines).length}</data><ArrowRight size={15} />
      </button>
      {proposals[0] ? <button type="button" className="system-index-row" onClick={() => pick('proposal:' + proposals[0].id)}>
        <GitPullRequest size={18} /><span><strong>{proposals[0].title}</strong><small>Latest proposal · {proposals[0].author}</small></span><Badge tone={proposals[0].status === 'pending' ? 'accent' : proposals[0].status === 'applied' ? 'success' : 'neutral'}>{proposals[0].status === 'pending' ? 'For review' : proposals[0].status === 'applied' ? 'Applied' : 'Rejected'}</Badge><ArrowRight size={15} />
      </button> :
        <button type="button" className="system-index-row" onClick={() => openView('changes')}>
          <Check size={18} /><span><strong>Changes</strong><small>No proposals yet</small></span><data value={0}>0</data><ArrowRight size={15} />
          </button>}
    </div>
  </div>
}

function MiniSpecimen({ name }: { name: string }) {
  if (name === 'button') return <span className="mini-button">Save changes</span>
  if (name === 'input') return <span className="mini-input">Workspace name<span>Studio</span></span>
  if (name === 'badge') return <span className="mini-badge"><i /> Ready</span>
  if (name === 'toggle') return <span className="mini-toggle"><i /></span>
  if (name === 'select') return <span className="mini-input"><span>System <SlidersHorizontal size={12} /></span></span>
  return <span className="mini-card"><Boxes size={20} /></span>
}

export function Specimen({ type }: { type: string }) {
  const [input, setInput] = useState('Studio')
  const [choice, setChoice] = useState('system')
  const [clicked, setClicked] = useState(false)
  switch (type) {
    case 'button': return <div className="specimen-actions"><Button tone="primary" onClick={() => setClicked(true)}>{clicked ? 'Saved' : 'Save changes'}</Button><Button onClick={() => setClicked(false)}>Cancel</Button></div>
    case 'input': return <TextInput label="Workspace name" value={input} onChange={setInput} />
    case 'badge': return <Badge tone="success">Ready</Badge>
    case 'card': return <Card title="Project settings" />
    case 'toggle': return <Toggle label="Show previews" />
    case 'select': return <Select label="Appearance" value={choice} onChange={setChoice} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
    default: return null
  }
}

export function Entries({ system, kind, select, add, doImport }: { system: System; kind: EntryKind; select: (key: string) => void; add: () => void; doImport: () => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const matches = searchSystem(system, query, kind).filter(entry => kind !== 'token' || filter === 'all' || ('type' in entry.value && entry.value.type === filter))
  const title = kind === 'token' ? 'Tokens' : kind === 'component' ? 'Components' : 'Guidelines'
  return <>
    <Heading title={title} actions={<>{kind === 'token' && <Button onClick={doImport}><Upload size={15} /> Import</Button>}<Button tone="primary" onClick={add}><Plus size={16} /> Add {kind}</Button></>}>
      {kind === 'token' ? 'The color, type, and spacing values that keep products consistent.' : kind === 'component' ? 'Find the right component and see how to use it.' : 'Capture the decisions your team and agents should follow.'}
    </Heading>
    <div className="filter-bar"><label className="search-input"><Search size={16} /><input aria-label={'Search ' + title.toLowerCase()} value={query} onChange={e => setQuery(e.target.value)} placeholder={'Search ' + title.toLowerCase()} /></label>
      {kind === 'token' && <select aria-label="Token type" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All types</option><option value="color">Color</option><option value="dimension">Dimension</option><option value="fontFamily">Font family</option></select>}
    </div>
    {!matches.length ? <div className="empty-state"><Layers3 size={26} /><h2>{query || filter !== 'all' ? 'No matches' : 'No ' + title.toLowerCase() + ' yet'}</h2><p>{query || filter !== 'all' ? 'Try another search or filter.' : 'Add an entry to make it available to people and agents.'}</p></div> :
      kind === 'component' ? <div className="component-grid">{matches.map(item => <button key={item.id} className="component-tile" onClick={() => select(entryKey(kind, item.id))}><div className="tile-specimen"><MiniSpecimen name={'specimen' in item.value ? item.value.specimen || item.id : item.id} /></div><div className="tile-label"><span>{item.name}</span><ArrowUpRight size={14} /></div></button>)}</div> :
      <div aria-label={title} className="entry-list">{matches.map(item => <button className="entry-row" key={item.id} onClick={() => select(entryKey(kind, item.id))}>
        {'type' in item.value ? <span className="entry-icon" style={item.value.type === 'color' ? { background: cssValue(resolveToken(system.tokens, item.id)) } : undefined}>{item.value.type !== 'color' && <CircleDot size={15} />}</span> : <span className="entry-icon"><BookOpen size={15} /></span>}
        <span className={'entry-name ' + (kind === 'token' ? 'mono' : '')}>{item.name}</span>
        {'type' in item.value && <code>{tokenValue(item.value)}</code>}<ArrowRight size={15} />
      </button>)}</div>}
  </>
}

export function Detail({ system, keyName, back, edit, attach, pick }: { system: System; keyName: string; back: () => void; edit: (change: Change) => void; attach: (key: string) => void; pick: (key: string) => void }) {
  const [kind, id] = keyName.split(':') as [EntryKind, string]
  const item = searchSystem(system, '', kind).find(item => item.id === id)
  if (!item) return <div className="empty-state"><h2>Entry unavailable</h2><p>This entry has been removed or renamed.</p><Button onClick={back}>Go back</Button></div>
  const value = item.value
  const target = 'type' in value && typeof value.value === 'string' && /^\{[a-zA-Z0-9_.-]+\}$/.test(value.value) ? value.value.slice(1, -1) : ''
  return <>
    <Button tone="quiet" className="back-link" onClick={back}><ArrowLeft size={15} /> {kindLabel[kind]} list</Button>
    <Heading title={item.name} actions={<><Button onClick={() => attach(keyName)}><Sparkles size={15} /> Ask about this</Button><Button tone="primary" onClick={() => edit({ kind, id, value } as Change)}>Edit {kind}</Button></>}>
      {'description' in value ? value.description : undefined}
    </Heading>
    {kind === 'component' && 'source' in value && <>
      {value.specimen && <div className="detail-specimen"><Specimen key={id} type={value.specimen} /></div>}
      <div className="detail-info"><h2>Usage</h2>{value.source && <p>Source <code>{value.source}</code></p>}{value.story && <External href={value.story}>Open Storybook</External>}{value.example && <pre>{value.example}</pre>}</div>
    </>}
    {kind === 'token' && 'type' in value && <>
      <div className="detail-specimen">{value.type === 'color' ? <div className="large-swatch" style={{ background: cssValue(resolveToken(system.tokens, id)) }} /> : <span className="large-value">{tokenValue(resolveToken(system.tokens, id))}</span>}</div>
      <div className="detail-info"><h2>Value</h2><pre>{tokenValue(value)}</pre>{target && <Button onClick={() => pick(entryKey('token', target))}>Open alias target <code>{target}</code><ArrowUpRight size={14} /></Button>}<p>CSS variable <code>--{id.replaceAll('.', '-')}</code></p></div>
    </>}
    {kind === 'guideline' && 'body' in value && <div className="document prose"><Markdown>{value.body}</Markdown></div>}
  </>
}

export function Editor({ existing, kind, close, save, busy, error }: { existing?: Change; kind: EntryKind; close: () => void; save: (draft: Draft) => void; busy: boolean; error: string }) {
  const original = existing && existing.kind !== 'group' && existing.kind !== 'unread' && existing.kind !== 'setting' ? existing.value : undefined
  const [key, setKey] = useState(existing?.id || '')
  const [name, setName] = useState(original && 'name' in original ? original.name ?? '' : '')
  const [desc, setDesc] = useState(original && 'description' in original ? original.description : '')
  const [source, setSource] = useState(original && 'source' in original ? original.source : '')
  const [story, setStory] = useState(original && 'story' in original ? original.story : '')
  const [example, setExample] = useState(original && 'example' in original ? original.example : '')
  const [body, setBody] = useState(original && 'body' in original ? original.body : '')
  const [type, setType] = useState<Token['type']>(original && 'type' in original ? original.type : 'color')
  const [value, setValue] = useState(original && 'type' in original ? tokenValue(original) : '')
  const [why, setWhy] = useState('')
  const [localError, setLocalError] = useState('')
  const [remove, setRemove] = useState(false)
  function submit(e: FormEvent) {
    e.preventDefault()
    setLocalError('')
    try {
      const id = key.trim() || name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      if (!id) throw new Error('Enter a name or identifier.')
      let change: Change
      if (remove) change = { kind, id, value: null }
      else if (kind === 'component') change = { kind, id, value: { name, description: desc, source, story, example, ...(original && 'specimen' in original ? { specimen: original.specimen } : {}) } }
      else if (kind === 'guideline') change = { kind, id, value: { name, body } }
      else {
        const raw = value.trim()
        let normalized: unknown = raw
        if (!raw.startsWith('{')) {
          if (type === 'color') normalized = hexColor(raw)
          if (type === 'dimension') {
            const match = raw.match(/^(-?(?:\d+\.?\d*|\.\d+))(px|rem)$/)
            if (!match) throw new Error('Enter a dimension in px or rem.')
            normalized = { value: Number(match[1]), unit: match[2] }
          }
          if (type === 'fontFamily' && raw.includes(',')) normalized = raw.split(',').map(font => font.trim()).filter(Boolean)
        }
        change = { kind, id, value: { type, value: normalized, description: desc } } as Change
      }
      save({ title: (remove ? 'Remove ' : existing ? 'Edit ' : 'Add ') + (name || id), rationale: why.trim() || 'Update the ' + kind + ' in the design system.', changes: [change] })
    } catch (issue) { setLocalError((issue as Error).message) }
  }
  return <Modal title={(existing ? 'Edit ' : 'Add ') + kind} description="Save a proposal to review before applying it." close={close}>
    <form className="dialog-form" onSubmit={submit}>
      {!remove && <>
        {kind !== 'token' && <TextInput label="Name" value={name} onChange={setName} placeholder="Display name" />}
        {!existing && <TextInput label={kind === 'token' ? 'Token name' : 'Identifier (optional)'} value={key} onChange={setKey} placeholder={kind === 'token' ? 'action.primary' : 'Generated from the name'} />}
        {kind === 'token' && <><Select label="Type" value={type} onChange={next => setType(next as Token['type'])} options={[{ value: 'color', label: 'Color' }, { value: 'dimension', label: 'Dimension' }, { value: 'fontFamily', label: 'Font family' }]} /><TextInput label="Value" value={value} onChange={setValue} placeholder={type === 'color' ? '#304ee2 or {action.primary}' : type === 'dimension' ? '16px' : 'Geist, sans-serif'} /></>}
        {kind !== 'guideline' && <TextInput label="Description" value={desc} onChange={setDesc} />}
        {kind === 'component' && <><TextInput label="Source or import path" value={source} onChange={setSource} placeholder="src/components/Button.tsx" /><TextInput label="Storybook URL" value={story} onChange={setStory} /><label className="field"><span>Example</span><textarea value={example} onChange={e => setExample(e.target.value)} /></label></>}
        {kind === 'guideline' && <label className="field"><span>Guideline (Markdown)</span><textarea rows={5} value={body} onChange={e => setBody(e.target.value)} /></label>}
      </>}
      {remove && <p>Draft the removal of <strong>{existing?.id}</strong>.</p>}
      <TextInput label="Rationale (optional)" value={why} onChange={setWhy} />
      {(localError || error) && <Status error>{localError || error}</Status>}
      <div className="modal-actions">{existing && <Button tone="quiet" className="push-left" onClick={() => setRemove(!remove)}>{remove ? 'Keep entry' : 'Propose removal'}</Button>}<Button onClick={close}>Cancel</Button><Button type="submit" tone="primary" disabled={busy}>{busy ? 'Saving…' : 'Save proposal'}</Button></div>
    </form>
  </Modal>
}

export function Changes({ proposals, pick }: { proposals: Proposal[]; pick: (key: string) => void }) {
  const [filter, setFilter] = useState('all')
  const visible = proposals.filter(item => filter === 'all' || item.status === filter)
  return <>
    <Heading title="Changes">Review proposals from humans and agents before they become part of your system.</Heading>
    <div className="segmented" aria-label="Filter proposals">{['all', 'pending', 'applied', 'rejected'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'pending' ? 'For review' : value[0].toUpperCase() + value.slice(1)}</button>)}</div>
    {visible.length ? <div className="proposal-list">{visible.map(item => <button key={item.id} onClick={() => pick('proposal:' + item.id)}>
      <span className="proposal-icon"><GitPullRequest size={18} /></span><span className="proposal-list-text"><strong>{item.title}</strong><small>{item.author} · {item.changes.length} {item.changes.length === 1 ? 'change' : 'changes'}</small></span>
      <Badge tone={item.status === 'applied' ? 'success' : item.status === 'pending' ? 'accent' : 'neutral'}>{item.status === 'pending' ? 'For review' : item.status === 'applied' ? 'Applied' : 'Rejected'}</Badge><ArrowRight size={16} />
    </button>)}</div> : <div className="empty-state"><GitPullRequest size={26} /><h2>{filter === 'all' ? 'No proposals yet' : 'No proposals in this view'}</h2><p>Edit an entry or ask an agent to draft a change.</p></div>}
  </>
}

export function Library({ openExample, workspaceId }: { openExample: () => void; workspaceId: string }) {
  return <><Heading title="Library">Start from Declar’s system or explore how other teams make design decisions.</Heading>
    <div className="library-starter"><div><h2>Declar Starter</h2><p>Semantic tokens, six working component specimens, and guidance that powers Declar itself.</p><Button tone="primary" onClick={openExample}>Open example <ArrowRight size={15} /></Button><div className="sample-link"><External href={'./sample.html?workspace=' + encodeURIComponent(workspaceId)}>Open sample app</External></div></div><div className="library-preview"><Specimen type="button" /></div></div>
    <div className="section-heading library-heading"><h2>Reference systems</h2></div>
    <div className="reference-grid">{references.map(item => <article className="reference" key={item.name}><span className="reference-initial" style={{ background: item.color }}>{item.initial}</span><h3>{item.name}</h3><small>{item.team}</small><p>{item.description}</p><External href={item.url}>Official documentation</External></article>)}</div>
  </>
}
