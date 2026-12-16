// Editing in the app (design: sc-entry, sc-add-token, sc-add-mode): the docked panel (Figma's Edit variable, D042), and the Add token
// and Add mode dialogs. Saving never writes the repo: it drafts a pending change, the same proposal an agent's edit is, which the
// person then applies in Changes.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { addModeDraft, addTokenDraft, componentDraft, editTokenDraft, guidelineDraft, isEditable, parseValue, shadowParts, typographyParts, valueToText, type ComponentFields, type FontRole, type FontSource } from '../../shared/edits.ts'
import { list } from '../../shared/changes.ts'
import { contrastPairs, ratioText } from '../../shared/contrast.ts'
import { applyChanges, cssName, modesOf, resolveToken, type Draft, type System, type Token } from '../../shared/system.ts'
import { valueText, type TokenType } from '../../shared/tokens.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { FontField, ownFont } from './fonts.tsx'
import { BezierEditor, BorderLines, curveOf, curves, MotionCard, motionOf, neighbors, RadiusTiles, ShadowCard, shadowOf, sizes, SpacingBars, systemDuration, Tile } from './previews.tsx'
import { isCorner } from './specimens.tsx'
import { Icon } from './icons.tsx'
import { emptyIcon } from './pages.tsx'
import { Spotlight, type Shown } from './spotlight.tsx'
import { areaOf, css, plural, tokensIn } from './model.ts'
import type { Area } from './route.ts'
import { Dialog, Popover, Select, cx } from './shell.tsx'

const kinds: Record<string, string> = { color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion' }

// A color's swatch from what was typed: a hex, or a reference followed to its value
function swatchOf(system: System, text: string, mode?: string) {
  try {
    const value = parseValue('color', text)
    return typeof value === 'string' ? css(system, value.slice(1, -1), mode) : valueText('color', value, () => '', true)
  } catch { return undefined }
}

// Save as change opens the change it made, as every other drafted change does (behavior/system: Save as change opens Change
// detail; usability components-7871a2a, 4)
async function save(workspace: Workspace, draft: Draft | undefined, saved: (change?: string) => Promise<void>, fail: (text: string) => void, busy: (on: boolean) => void) {
  if (!draft) return
  busy(true)
  try { const change = await api.draft(workspace.repo.id, draft); await saved(change.id) } catch (error) { fail((error as Error).message); busy(false) }
}

// ---------- The panel
export function Editor({ workspace, entry, close, saved, onReview, onAsk, onSpot }: { workspace: Workspace; entry: string; close: () => void; saved: (change?: string) => Promise<void>; onReview: (id: string) => void
  /** On a phone a token opens read-only, with this as its one action (sc-phone-token) */ onAsk?: (entry: string) => void
  /** Ask Declar about a screen opened from a token's Used on: the token and the screen's picture go into the composer */ onSpot?: (entry: string, picture: File) => void }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [close])
  const [kind, id] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)]
  if (kind === 'token' && workspace.system.tokens[id] && onAsk) return <TokenSheet workspace={workspace} id={id} close={close} onAsk={() => { onAsk(entry); close() }} onSpot={onSpot} />
  if (kind === 'token' && workspace.system.tokens[id]) return <TokenEditor workspace={workspace} id={id} close={close} saved={saved} onReview={onReview} onSpot={onSpot} />
  if (kind === 'token' && workspace.system.unread?.[id] && !workspace.system.tokens[id]) return <KeptEditor workspace={workspace} id={id} close={close} saved={saved} />
  if (kind === 'component') return <ComponentEditor workspace={workspace} id={id} close={close} saved={saved} />
  if (kind === 'guideline') return <GuidelineEditor workspace={workspace} id={id} close={close} saved={saved} />
  return null
}

function Shell({ title, small, close, menu, children, foot }: { title: string; small?: string; close: () => void; menu?: ReactNode; children: ReactNode; foot: ReactNode }) {
  return <div className="d-editor tp" role="complementary" aria-label={'Edit ' + title}>
    <div className="top"><b title={title}>{title}</b>{small && <small>{small}</small>}{menu}<button className="d-ib" aria-label="Close" onClick={close}><Icon name="x" /></button></div>
    <div className="body">{children}</div>
    <div className="foot">{foot}</div>
  </div>
}

function TokenEditor({ workspace, id, close, saved, onReview, onSpot }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void>; onReview: (id: string) => void; onSpot?: (entry: string, picture: File) => void }) {
  const { system } = workspace
  const token = system.tokens[id]
  const modes = modesOf(system)
  const columns = modes.length ? modes : ['']
  const editable = isEditable(token.type)
  const [description, setDescription] = useState(token.description)
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(columns.map(mode => [mode, valueToText(token, mode || undefined)])))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const [focused, setFocused] = useState('')  // the value being typed: a reference reads as its chip until then
  const result = useMemo(() => {
    try { return { draft: editTokenDraft(system, id, { description, values }), error: '' } } catch (e) { return { draft: undefined, error: (e as Error).message } }
  }, [system, id, description, values])
  const next = useMemo(() => { try { return result.draft ? applyChanges(system, result.draft.changes) : system } catch { return system } }, [system, result.draft])
  const pairs = useMemo(() => contrastPairs(next).filter(pair => pair.fg === id), [next, id])
  const pending = workspace.proposals.filter(item => item.status === 'pending' && item.changes.some(change => change.kind === 'token' && change.id === id))
  const area = areaOf(id, token)
  const label = (mode: string) => mode || 'Value'
  const usage = useUsage(workspace.repo.id, id)
  return <Shell title={id} small={area ? kinds[area] : token.type} close={close}
    menu={<span style={{ position: 'relative', display: 'inline-flex' }}><button className="d-ib" aria-label="More" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="dots-three" /></button>
      {menu && <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 6 }}><Popover className="d-menu" style={{ width: 200 }} close={() => setMenu(false)}>
        <button className="it" onClick={() => { setMenu(false); void navigator.clipboard?.writeText(id) }}><Icon name="copy" /><span>Copy name</span></button></Popover></div>}</span>}
    foot={<>{(error || result.error) && <span className="perr">{error || result.error}</span>}
      <button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!result.draft || busy} onClick={() => void save(workspace, result.draft, saved, setError, setBusy)}>Save as change</button></>}>
    <div className="lbl">Name</div><div className="d-field ro" title="A name is how code refers to the token, so it stays">{id}</div>
    <div className="lbl">Description</div>
    <label className="d-field"><input value={description} onChange={event => { setDescription(event.target.value); setError('') }} placeholder="What this token is for" aria-label="Description" /></label>
    <div className="lbl">Value</div>
    {editable
      ? <div className="d-props c1">{columns.map(mode => {
        const swatch = token.type === 'color' ? swatchOf(system, values[mode] ?? '', mode || undefined) : undefined
        const ref = /^\{([^{}]+)\}$/.exec((values[mode] ?? '').trim())?.[1]
        const chip = ref && focused !== mode
        return <label className="d-prop" key={mode}>{modes.length > 0 && <small>{mode}</small>}{!chip && token.type === 'color' && <span className="d-sw" style={swatch ? { background: swatch } : undefined} />}
          {chip && <span className="d-alias">{token.type === 'color' ? <span className="d-sw" style={swatch ? { background: swatch } : undefined} /> : <Icon name="link-simple" size={12} />}{ref}</span>}
          <input value={values[mode] ?? ''} placeholder={mode && mode !== modes[0] ? 'Same as ' + modes[0] : ''} aria-label={label(mode)} spellCheck={false}
            style={chip ? { position: 'absolute', inset: 0, opacity: 0, width: '100%' } : undefined} onFocus={() => setFocused(mode)} onBlur={() => setFocused('')}
            onChange={event => { setValues({ ...values, [mode]: event.target.value }); setError('') }} /></label>
      })}</div>
      : <div className="d-props c1">{columns.map(mode => <div className="d-prop wide" key={mode}>{modes.length > 0 && <small>{mode}</small>}<span className="ro" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{valueToText(token, mode || undefined)}</span></div>)}
        <small className="ro" style={{ font: 'var(--type-label)' }}>Declar edits this kind of value through the conversation. Ask it for the change.</small></div>}
    {pending.length > 0 && <div className="d-banner" style={{ margin: '8px 0 0' }}><Icon name="git-diff" size={14} /><span>Pending: {pendingText(system, pending[0], id) || pending[0].title}</span><span className="sp" style={{ flex: 1 }} />
      <button className="d-btn on-window" onClick={() => onReview(pending[0].id)}>Review</button></div>}
    {pairs.length > 0 && <><div className="lbl">Contrast · {pairs[0].kind !== 'text' ? 'a ' + pairs[0].kind + ' needs 3' : 'text needs ' + pairs[0].need}</div>
      <div className="ctr2 cols" style={{ '--n': columns.length } as React.CSSProperties}>
        <span className="h" />{columns.map(mode => <span className="h n" key={mode}>{mode}</span>)}
        {pairs.map(pair => <PairRow key={pair.bg} pair={pair} columns={columns} />)}</div></>}
    <UsedOn usage={usage} workspace={workspace} id={id} onSpot={onSpot} />
    <div className="lbl">Code</div><div className="d-props c1"><div className="d-prop"><small>CSS</small>var({cssName(id)})</div></div>
  </Shell>
}
type Crop = { x: number; y: number; w: number; h: number }
type TokenUsage = { screens: { screen: string; path: string; count: number; file?: string; boxes?: { crop: Crop; el: string; prop: string }[] }[] }
/** Where the app uses a token, from the latest capture (sc-color-usage): the screens in order, each with its count */
export function useUsage(repo: string, id: string) {
  const [usage, setUsage] = useState<TokenUsage | null>(null)
  useEffect(() => {
    let live = true; setUsage(null)
    void fetch('/api/workspace/' + repo + '/usage?token=' + encodeURIComponent(id)).then(r => r.ok ? r.json() : null).then(u => { if (live) setUsage(u) }).catch(() => undefined)
    return () => { live = false }
  }, [repo, id])
  return usage
}
/** None, no section. A screen whose capture marked the token's places opens in the spotlight viewer (design 14 Dec 11:19): every
 *  element that reads it is a spotlight, hover lights one with its element and property. Ask Declar about this puts the token and
 *  the screen in the composer, as on a component page */
function UsedOn({ usage, workspace, id, onSpot }: { usage: TokenUsage | null; workspace: Workspace; id: string; onSpot?: (entry: string, picture: File) => void }) {
  const [shown, setShown] = useState<Shown>()
  if (!usage || !usage.screens.length) return null
  const { system } = workspace, token = system.tokens[id], mode = modesOf(system)[0]
  const swatch = token?.type === 'color' ? swatchOf(system, valueToText(token, mode), mode) : undefined
  const area = areaOf(id, token)
  // A capture from before places were marked opens as the plain screen; the next Capture adds its spotlights
  const open = (s: TokenUsage['screens'][number]) => s.file ? () => setShown({
    src: '/api/workspace/' + workspace.repo.id + '/capture?file=' + encodeURIComponent(s.file!), screen: s.screen,
    what: id + ', ' + (s.boxes && s.boxes.length < s.count ? s.boxes.length + ' of ' + plural(s.count, 'place') + ' shown' : plural(s.count, 'place')),
    spots: (s.boxes ?? []).map(b => ({ crop: b.crop, name: b.el, detail: b.prop })) }) : undefined
  const ask = async (on: Shown) => {
    const blob = await (await fetch(on.src)).blob()
    onSpot?.('token:' + id, new File([blob], on.screen, { type: 'image/png' }))
    setShown(undefined)
  }
  return <><div className="lbl">Used on {plural(usage.screens.length, 'screen')} · {plural(usage.screens.reduce((n, s) => n + s.count, 0), 'place')}</div>
    <div className="d-props c1">{usage.screens.map(s => { const go = open(s); const row = <>{s.screen}<span className="u">{plural(s.count, 'place')}</span></>
      return go ? <button type="button" className="d-prop go" key={s.path} aria-label={'Open ' + s.screen} onClick={go}>{row}</button> : <div className="d-prop" key={s.path}>{row}</div> })}</div>
    {shown && <Spotlight shown={shown} close={() => setShown(undefined)} mark={swatch ? <span className="sw" style={{ background: swatch }} /> : <Icon name={emptyIcon[area ?? ''] ?? 'palette'} size={12} />}
      ask={onSpot && <button className="ask" onClick={() => void ask(shown)}><Icon name="sparkle" size={14} />Ask Declar about this</button>} />}</>
}
/**
 * A token on a phone (sc-phone-token): the panel's content read-only, as a bottom sheet (the Publish sheet). Phones read and
 * review; editing stays on larger windows. Its one action, "Ask Declar about this", puts the token in the composer and opens
 * the conversation.
 */
function TokenSheet({ workspace, id, close, onAsk, onSpot }: { workspace: Workspace; id: string; close: () => void; onAsk: () => void; onSpot?: (entry: string, picture: File) => void }) {
  const { system } = workspace
  const token = system.tokens[id]
  const modes = modesOf(system)
  const columns = modes.length ? modes : ['']
  const usage = useUsage(workspace.repo.id, id)
  const area = areaOf(id, token)
  return <><div className="scrim" onPointerDown={close} />
    <div className="d-dialog d-editor tp" role="dialog" aria-label={id}>
      <div className="top"><b title={id}>{id}</b><small>{area ? kinds[area] : token.type}</small><button className="d-ib" aria-label="Close" onClick={close}><Icon name="x" /></button></div>
      <div className="body">
        {token.description && <><div className="lbl">Description</div><div className="d-field">{token.description}</div></>}
        <div className="lbl">Value</div>
        <div className="d-props c1">{columns.map(mode => {
          const text = valueToText(token, mode || undefined), swatch = token.type === 'color' ? swatchOf(system, text, mode || undefined) : undefined
          return <div className="d-prop" key={mode}>{modes.length > 0 && <small>{mode}</small>}<span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>{swatch && <span className="d-sw" style={{ background: swatch }} />}<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</span></span></div>
        })}</div>
        <UsedOn usage={usage} workspace={workspace} id={id} onSpot={onSpot && ((entry, picture) => { onSpot(entry, picture); close() })} />
        <div className="lbl">Code</div><div className="d-props c1"><div className="d-prop"><small>CSS</small>var({cssName(id)})</div></div>
      </div>
      <div className="acts" style={{ gridTemplateColumns: '1fr' }}><button className="d-btn primary" onClick={onAsk}><Icon name="sparkle" size={14} />Ask Declar about this</button></div>
    </div></>
}
// A value kept as written (D072): the usual panel, each value a plain text field. Text stays text; a value the source wrote as
// JSON (an object, a list, a number) is read back as JSON.
function KeptEditor({ workspace, id, close, saved }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void> }) {
  const kept = workspace.system.unread![id]
  const modes = modesOf(workspace.system)
  const columns = modes.length ? modes : ['']
  const text = (value: unknown) => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)
  const at = (mode: string) => mode && mode !== modes[0] ? kept.modes?.[mode] : kept.value
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(columns.map(mode => [mode, text(at(mode))])))
  const [description, setDescription] = useState(typeof kept.description === 'string' ? kept.description : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = useMemo((): Draft | undefined => {
    const back = (mode: string) => {
      const was = at(mode), typed = values[mode] ?? ''
      if (typed === text(was)) return was
      if (typeof was === 'string' || was === undefined) return typed
      try { return JSON.parse(typed) as unknown } catch { return typed }
    }
    const others = Object.fromEntries(columns.slice(1).filter(mode => (values[mode] ?? '') !== '').map(mode => [mode, back(mode)]))
    const next = { ...kept, value: back(columns[0]), ...(Object.keys(others).length ? { modes: others } : { modes: undefined }), ...(description || kept.description !== undefined ? { description } : {}) }
    if (!Object.keys(others).length) delete next.modes
    if (JSON.stringify(next) === JSON.stringify(kept)) return undefined
    return { title: 'Edit ' + id, rationale: 'Edited ' + id + ', kept as written.', changes: [{ kind: 'unread', id, value: next }] }
  }, [values, description])
  return <Shell title={id} small={typeof kept.type === 'string' ? kept.type : 'Kept as written'} close={close}
    foot={<>{error && <span className="perr">{error}</span>}
      <button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!draft || busy} onClick={() => void save(workspace, draft, saved, setError, setBusy)}>Save as change</button></>}>
    <div className="lbl">Name</div><div className="d-field ro" title="A name is how code refers to the token, so it stays">{id}</div>
    <div className="lbl">Description</div>
    <label className="d-field"><input value={description} onChange={event => { setDescription(event.target.value); setError('') }} placeholder="What this token is for" aria-label="Description" /></label>
    <div className="lbl">Value</div>
    <div className="d-props c1">{columns.map(mode => <label className="d-prop" key={mode}>{modes.length > 0 && <small>{mode}</small>}
      <input value={values[mode] ?? ''} placeholder={mode && mode !== modes[0] ? 'Same as ' + modes[0] : ''} aria-label={mode || 'Value'} spellCheck={false}
        onChange={event => { setValues({ ...values, [mode]: event.target.value }); setError('') }} /></label>)}</div>
    <small className="ro" style={{ font: 'var(--type-label)' }}>Kept as written · {kept.reason}</small>
    <div className="lbl">Code</div><div className="d-props c1"><div className="d-prop"><small>CSS</small>var({cssName(id)})</div></div>
  </Shell>
}

// What a pending change does to this token, in the design's words: "Dark to action.text, 7.1 to 9.2" (the modes it changes, what they point to, and
// how the token then reads on the surfaces). A change that doesn't redraw this color is described by its title.
function pendingText(system: System, proposal: Workspace['proposals'][number], id: string) {
  const change = proposal.changes.find(item => item.kind === 'token' && item.id === id)
  if (!change || change.kind !== 'token' || !change.value) return ''
  try {
    const next = applyChanges(system, [change])
    const now = system.tokens[id], after = next.tokens[id]
    const modes = modesOf(system).length ? modesOf(system) : ['']
    const changed = modes.filter(mode => valueToText(now, mode || undefined) !== valueToText(after, mode || undefined))
    if (!changed.length) return ''
    const targets = [...new Set(changed.map(mode => valueToText(after, mode || undefined).replace(/^\{(.*)\}$/, '$1')))]
    const ratios = contrastPairs(next).filter(pair => pair.fg === id).flatMap(pair => changed.map(mode => pair.modes[mode]?.ratio)).filter((n): n is number => typeof n === 'number')
    const range = ratios.length ? (ratioText(Math.min(...ratios)) === ratioText(Math.max(...ratios)) ? ratioText(Math.min(...ratios)) : ratioText(Math.min(...ratios)) + ' to ' + ratioText(Math.max(...ratios))) : ''
    return changed.map(mode => mode || 'Value').join(' and ') + ' to ' + targets.join(' and ') + (range ? ', ' + range : '')
  } catch { return '' }
}
function PairRow({ pair, columns }: { pair: ReturnType<typeof contrastPairs>[number]; columns: string[] }) {
  return <>
    <span title={pair.bg}>On {pair.bg.includes('.') ? pair.bg.slice(pair.bg.indexOf('.') + 1) : pair.bg}</span>
    {columns.map(mode => { const m = pair.modes[mode]; return <span className={cx('n', m && !m.pass && 'bad')} key={mode}>{m && !m.pass && <Icon name="x-circle" size={12} />}{m ? ratioText(m.ratio) : '—'}</span> })}
  </>
}

function ComponentEditor({ workspace, id, close, saved }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void> }) {
  const { system } = workspace
  const isNew = id === 'new'
  const before = isNew ? undefined : system.components[id]
  const [fields, setFields] = useState<ComponentFields>({ name: before?.name ?? '', description: before?.description ?? '', source: before?.source ?? '', example: before?.example ?? '', story: before?.story ?? '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const result = useMemo(() => {
    try { return { draft: componentDraft(system, isNew ? undefined : id, fields), error: '' } } catch (e) { return { draft: undefined, error: fields.name || !isNew ? (e as Error).message : '' } }
  }, [system, id, isNew, fields])
  const set = (field: keyof ComponentFields) => (event: { target: { value: string } }) => { setFields({ ...fields, [field]: event.target.value }); setError('') }
  return <Shell title={isNew ? 'New component' : before?.name ?? id} small="Component" close={close}
    foot={<>{(error || result.error) && <span className="perr">{error || result.error}</span>}<button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!result.draft || busy} onClick={() => void save(workspace, result.draft, saved, setError, setBusy)}>Save as change</button></>}>
    <div className="lbl">Name</div><label className="d-field"><input value={fields.name} onChange={set('name')} aria-label="Name" /></label>
    <div className="lbl">Description</div><label className="d-field area"><textarea value={fields.description} onChange={set('description')} aria-label="Description" /></label>
    <div className="lbl">Source file</div><label className="d-field"><input value={fields.source} onChange={set('source')} placeholder="src/ui.tsx" aria-label="Source file" /></label>
    <div className="lbl">Code example</div><label className="d-field area"><textarea value={fields.example} onChange={set('example')} aria-label="Code example" /></label>
    <div className="lbl">Storybook link</div><label className="d-field"><input value={fields.story} onChange={set('story')} placeholder="https://" aria-label="Storybook link" spellCheck={false} /></label>
  </Shell>
}

function GuidelineEditor({ workspace, id, close, saved }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void> }) {
  const { system } = workspace
  const isNew = id === 'new'
  const before = isNew ? undefined : system.guidelines[id]
  const [fields, setFields] = useState({ name: before?.name ?? '', body: before?.body ?? '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const result = useMemo(() => {
    try { return { draft: guidelineDraft(system, isNew ? undefined : id, fields), error: '' } } catch (e) { return { draft: undefined, error: fields.name || !isNew ? (e as Error).message : '' } }
  }, [system, id, isNew, fields])
  return <Shell title={isNew ? 'New guideline' : before?.name ?? id} small="Guideline" close={close}
    foot={<>{(error || result.error) && <span className="perr">{error || result.error}</span>}<button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!result.draft || busy} onClick={() => void save(workspace, result.draft, saved, setError, setBusy)}>Save as change</button></>}>
    <div className="lbl">Name</div><label className="d-field"><input value={fields.name} onChange={event => { setFields({ ...fields, name: event.target.value }); setError('') }} aria-label="Name" /></label>
    <div className="lbl">Guideline</div><label className="d-field area" style={{ minHeight: 280 }}><textarea style={{ minHeight: 260 }} value={fields.body} onChange={event => { setFields({ ...fields, body: event.target.value }); setError('') }} aria-label="Guideline" /></label>
    <small className="ro" style={{ font: 'var(--type-label)' }}>Written in Markdown.</small>
  </Shell>
}

// ---------- Add token (more.add_token): group, name, a value per mode
export function AddTokenDialog({ workspace, area, close, saved }: { workspace: Workspace; area: Area; close: () => void; saved: (change?: string) => Promise<void> }) {
  const { system } = workspace
  const modes = modesOf(system)
  // Spacing, radius, elevation and motion take one value for every mode (sc-spacing-add, -radius-add, -elevation-add, -motion-add)
  const single = area !== 'color' && area !== 'typography'
  const columns = single ? [''] : modes.length ? modes : ['']
  // Typography takes six kinds (build questions 16 Dec 19:25, sc-typography-add-types): a text style first, then its parts;
  // Radius and borders a radius or a border width, Motion a duration or an easing (19:45)
  const kindsOf = area === 'typography' ? typeKinds : area === 'radius' ? radiusKinds : area === 'motion' ? motionKinds : area === 'elevation' ? shadowKinds : []
  const types = area === 'color' ? ['color'] : kindsOf.length ? kindsOf.map(([kind]) => kind) : ['dimension']
  const groups = [...new Set(tokensIn(system, area).map(([key]) => key.includes('.') ? key.slice(0, key.indexOf('.')) : '').filter(Boolean))]
  const [kind, setKind] = useState(types[0])
  const [, type, role] = kindsOf.find(([k]) => k === kind) ?? [kind, kind as TokenType, undefined]
  const [curve, setCurve] = useState('custom')
  const [parts, setParts] = useState<Record<string, string>>({})
  const [font, setFont] = useState<FontSource>()
  const families = useMemo(() => Object.entries(system.tokens).filter(([, token]) => token.type === 'fontFamily').map(([k]) => k), [system])
  const [group, setGroup] = useState('')
  const [making, setMaking] = useState(false)  // typing a new group's name instead of picking one
  const [name, setName] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const key = (group ? group + '.' : '') + name.trim()
  // One value: the first mode's, which every mode follows
  const valueFor = (text: string | undefined) => single ? { [modes[0] ?? '']: text ?? '' } : values
  const given = single ? valueFor(values['']) : values
  const attempt = useMemo(() => {
    try { return { draft: addTokenDraft(system, { key, type, description: '', values: given, parts, font, role }), error: '' } } catch (e) { return { draft: undefined, error: name.trim() || Object.values(values).some(Boolean) || Object.values(parts).some(Boolean) ? (e as Error).message : '' } }
  }, [system, key, type, values, name, parts, font, role, single])
  // Say what is wrong once a value is in, or the name is taken; an empty form is not an error
  const shownError = (type === 'typography' || type === 'shadow' ? Object.values(parts).filter(v => v.trim()).length === (type === 'shadow' ? shadowParts.length : typographyParts.length) : Object.values(values).some(value => value.trim())) || /already exists/.test(attempt.error) ? attempt.error : ''
  const title = area === 'color' ? 'Add color token' : area === 'radius' ? 'Add radius or border token' : 'Add ' + area + ' token'
  const holder = type === 'duration' ? '200ms' : type === 'cubicBezier' ? '0.2, 0, 0, 1' : type === 'color' ? 'Pick a color or a token' : role === 'letterSpacing' ? '0' : type === 'dimension' ? (role === 'fontSize' ? '16px' : '12px') : type === 'number' ? '1.5' : type === 'fontWeight' ? '500' : 'Geist, system-ui'
  const pick = (mode: string) => type === 'color' ? swatchOf(system, values[mode] ?? '', mode || undefined) : undefined
  const pretty = (value: string) => kindsOf.find(([k]) => k === value)?.[3] ?? value
  // The sample line (sc-typography-add-style, -size, -family-filled): the font as it is drawn
  const cssOf = (text: string | undefined, t: TokenType) => { const ref = /^\{(.+)\}$/.exec(text?.trim() ?? '')?.[1]; try { return ref ? valueText(t, resolveToken(system.tokens, ref).value, k => k, true) : text?.trim() ? valueText(t, parseValue(t, text), k => k, true) : undefined } catch { return undefined } }
  const sample: React.CSSProperties | undefined = type === 'typography' ? { fontFamily: cssOf(parts.fontFamily, 'fontFamily') ?? 'var(--sans)', fontSize: cssOf(parts.fontSize, 'dimension'), fontWeight: cssOf(parts.fontWeight, 'fontWeight') as React.CSSProperties['fontWeight'], lineHeight: cssOf(parts.lineHeight, 'number'), letterSpacing: cssOf(parts.letterSpacing, 'dimension') }
    : type === 'fontFamily' && values[columns[0]] ? { fontFamily: ownFont(values[columns[0]]), fontSize: 20 }
    : role === 'fontSize' && cssOf(values[columns[0]], 'dimension') ? { fontSize: cssOf(values[columns[0]], 'dimension'), lineHeight: 1.1, maskImage: 'linear-gradient(90deg, #000 80%, transparent)', WebkitMaskImage: 'linear-gradient(90deg, #000 80%, transparent)' } : undefined
  const fontNote = type === 'fontFamily' && values[columns[0]] && font ? font === 'mac' ? values[columns[0]] + ' is installed on this Mac, not served from the web. Your app shows it only where it ships the font files; elsewhere it falls back to system-ui.'
    : 'From ' + (font === 'google' ? 'Google Fonts' : 'Fontshare') + '. Declar keeps the source, so the exported CSS loads it.' : undefined
  // Once a value is in, a text or ring color is measured on every surface, as in the panel
  const pairs = useMemo(() => { try { return attempt.draft && type === 'color' ? contrastPairs(applyChanges(system, attempt.draft.changes)).filter(pair => pair.fg === key) : [] } catch { return [] } }, [attempt.draft, system, key, type])
  const groupLabel = (g: string) => g[0].toUpperCase() + g.slice(1)
  const bezier = type === 'cubicBezier' ? (() => { const typed = (values[''] ?? '').split(',').map(n => Number(n.trim())); return typed.length === 4 && typed.every(Number.isFinite) ? typed : undefined })() : undefined
  const preview = useMemo(() => newPreview(system, area, kind, key, attempt.draft), [system, area, kind, key, attempt.draft])
  return <Dialog title={title} icon={area === 'color' ? 'palette' : undefined} width={460} close={close}>
    <div className="mv">
      <div className="fl2"><small>Group</small>{making
        ? <div className="in"><input autoFocus value={group} onChange={event => { setGroup(event.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, '')); setError('') }} placeholder="New group" aria-label="New group" spellCheck={false} />
          <button type="button" className="d-ib sm" aria-label="Back to the groups" title="Back to the groups" onClick={() => { setMaking(false); setGroup('') }}><Icon name="x" size={12} /></button></div>
        : <Select label="Group" value={group} onChange={value => { setGroup(value); setError('') }} options={[{ value: '', label: 'No group' }, ...groups.map(g => ({ value: g, label: groupLabel(g) }))]}
          extra={{ label: 'New group…', onPick: () => { setMaking(true); setGroup('') } }} />}</div>
      <label className="fl2"><small>Name</small><div className="in">{group && <span className="pre">{group}.</span>}<input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="name" aria-label="Name" spellCheck={false} /></div></label>
    </div>
    {types.length > 1 && <div className="fl2"><small>Type</small><Select label="Type" value={kind} onChange={value => { setKind(value); setValues({}); setParts({}); setFont(undefined); setError('') }} options={types.map(t => ({ value: t, label: pretty(t) }))} /></div>}
    {type === 'typography' ? <>{[[0, 2], [2, 4], [4, 5]].map(([from, to]) => <div className="mv" key={from}>{typographyParts.slice(from, to).map(([part, label]) => part === 'fontFamily'
      ? <FontField key={part} label={label} placeholder="Pick a font or a token" tokens={families} value={parts.fontFamily ? /^\{(.+)\}$/.test(parts.fontFamily) ? { name: parts.fontFamily, token: parts.fontFamily.slice(1, -1) } : { name: parts.fontFamily } : undefined}
        onPick={picked => { setParts({ ...parts, fontFamily: picked.token ? '{' + picked.token + '}' : picked.name }); setError('') }} />
      : <label className="fl2" key={part}><small>{label}</small><div className="in"><input value={parts[part] ?? ''} aria-label={label} spellCheck={false} placeholder={({ fontSize: '16px', fontWeight: '400', lineHeight: '1.5', letterSpacing: '0' } as Record<string, string>)[part]}
        onChange={event => { setParts({ ...parts, [part]: event.target.value }); setError('') }} /></div></label>)}{to - from === 1 && <span />}</div>)}</>
    : type === 'shadow' ? <>{[[0, 2], [2, 4]].map(([from, to]) => <div className="mv" key={from}>{shadowParts.slice(from, to).map(([part, label]) =>
      <label className="fl2" key={part}><small>{label}</small><div className="in"><input value={parts[part] ?? ''} aria-label={label} spellCheck={false} placeholder={part === 'offsetY' ? '4px' : part === 'blur' ? '12px' : '0'}
        onChange={event => { setParts({ ...parts, [part]: event.target.value }); setError('') }} /></div></label>)}</div>)}
      <label className="fl2"><small>Color</small><div className="in"><span className="esw" style={swatchOf(system, parts.color ?? '') ? { background: swatchOf(system, parts.color ?? '') } : undefined} />
        <input value={parts.color ?? ''} aria-label="Color" spellCheck={false} placeholder="#00000029" onChange={event => { setParts({ ...parts, color: event.target.value }); setError('') }} /></div></label></>
    : type === 'cubicBezier' ? <>
      <div className="fl2"><small>Curve</small><Select label="Curve" value={curve} options={curves.map(([value, label]) => ({ value, label }))}
        onChange={value => { setCurve(value); const preset = curves.find(([v]) => v === value)?.[2]; if (preset) setValues({ '': preset.join(', ') }); setError('') }} /></div>
      <div className="bzr"><BezierEditor value={bezier ?? [0.2, 0, 0, 1]} onChange={next => { setValues({ '': next.join(', ') }); setCurve(curveOf(next)); setError('') }} />
        <div className="bzv"><label className="fl2"><small>Values</small><div className="in"><input value={values[''] ?? ''} aria-label="Values" spellCheck={false} placeholder={holder}
          onChange={event => { setValues({ '': event.target.value }); const typed = event.target.value.split(',').map(n => Number(n.trim())); if (typed.length === 4 && typed.every(Number.isFinite)) setCurve(curveOf(typed)); setError('') }} /></div></label>
          <p className="note">Drag the handles or type the four values.</p></div></div></>
    : <div className={cx('mv', columns.length === 1 ? 'n1' : 'nm')}>{columns.map((mode, index) => type === 'fontFamily'
      ? <FontField key={mode} label={mode || 'Value'} placeholder={index ? 'Same as ' + columns[0] : 'Pick a font'} quiet={index > 0 && !values[mode]} value={values[mode] ? { name: values[mode] } : undefined}
        onPick={picked => { setValues({ ...values, [mode]: picked.name }); if (!index) setFont(picked.source); setError('') }} />
      : <label className="fl2" key={mode}><small>{mode || 'Value'}</small>
      <div className="in">{type === 'color' && <span className="esw" style={pick(mode) ? { background: pick(mode) } : undefined} />}
        <input value={values[mode] ?? ''} onChange={event => { setValues({ ...values, [mode]: event.target.value }); setError('') }} spellCheck={false} aria-label={mode || 'Value'}
          placeholder={mode && mode !== columns[0] ? 'Same as ' + columns[0] : holder} /></div></label>)}</div>}
    {preview}
    {sample && <div className="tsamp" style={sample}>{role === 'fontSize' ? 'The quick brown fox' : 'The quick brown fox jumps over the lazy dog'}</div>}
    {type === 'typography' && <p className="note">Each part takes a value or a token. A text style is the same in {list(columns.filter(Boolean)) || 'every mode'}.</p>}
    {fontNote && <p className="note">{fontNote}</p>}
    {pairs.length > 0 && <><div className="lbl" style={{ font: 'var(--type-label)', color: 'var(--ink-3)' }}>Contrast · {pairs[0].kind !== 'text' ? 'a ' + pairs[0].kind + ' needs 3' : 'text needs ' + pairs[0].need}</div>
      <div className="ctr2 cols" style={{ '--n': columns.length } as React.CSSProperties}><span className="h" />{columns.map(mode => <span className="h n" key={mode}>{mode}</span>)}
        {pairs.map(pair => <PairRow key={pair.bg} pair={pair} columns={columns} />)}</div></>}
    {area === 'color' && <p className="note">Contrast on each surface shows once a value is in. Saving makes a change you review.</p>}
    {(error || shownError) && <p className="d-err">{error || shownError}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!attempt.draft || busy} onClick={() => void save(workspace, attempt.draft, saved, setError, setBusy)}>Save as change</button></div>
  </Dialog>
}

const radiusKinds: [string, TokenType, FontRole | undefined, string][] = [['radius', 'dimension', undefined, 'Radius'], ['border', 'dimension', undefined, 'Border width']]
const motionKinds: [string, TokenType, FontRole | undefined, string][] = [['duration', 'duration', undefined, 'Duration'], ['easing', 'cubicBezier', undefined, 'Easing']]
const shadowKinds: [string, TokenType, FontRole | undefined, string][] = [['shadow', 'shadow', undefined, 'Shadow']]

/** The new token among the tokens it sits between (build questions 16 Dec 17:25, 19:25, 19:45, 19:55): spacing bars, radius
 *  tiles, border lines, the shadow card beside its nearest neighbor, an easing or a duration running beside its neighbor */
function newPreview(system: System, area: Area, kind: string, key: string, draft: Draft | undefined) {
  const change = draft?.changes[0], token = change?.kind === 'token' ? change.value ?? undefined : undefined
  if (!token || !key) return null
  const after = applyChanges(system, draft!.changes)
  const keys = tokensIn(after, area).map(([k]) => k)
  if (area === 'spacing' || area === 'radius') {
    const shown = sizes(after, keys.filter(k => area === 'spacing' || (kind === 'border') !== isCorner(k)))
    const fresh = shown.find(item => item.key === key)
    if (!fresh) return null
    const items = neighbors(shown, { ...fresh, fresh: true })
    return area === 'spacing' ? <SpacingBars items={items} /> : kind === 'border' ? <BorderLines items={items} /> : <RadiusTiles items={items} />
  }
  if (area === 'elevation') {
    const all = keys.filter(k => after.tokens[k].type === 'shadow').map(k => ({ key: k, ...shadowOf(after, k)!, blur: blurOf(after, k) }))
    const fresh = all.find(item => item.key === key)!
    const near = all.filter(item => item.key !== key).sort((a, b) => Math.abs(a.blur - fresh.blur) - Math.abs(b.blur - fresh.blur))[0]
    const pair = [near, fresh].filter(Boolean).sort((a, b) => a!.blur - b!.blur) as typeof all
    return <div className="ovg2 dlg">{pair.map(item => <Tile key={item.key} name={item.key + (item.key === key ? ' · new' : '')} small={item.text}><ShadowCard shadow={item.css} /></Tile>)}</div>
  }
  if (area === 'motion') {
    const type = token.type, all = keys.filter(k => after.tokens[k].type === type).map(k => ({ key: k, ...motionOf(after, k)! }))
    const fresh = all.find(item => item.key === key)
    if (!fresh) return null
    const distance = (item: typeof fresh) => type === 'duration' ? Math.abs((item.seconds ?? 0) - (fresh.seconds ?? 0)) : bezierDistance(item.easing, fresh.easing)
    const near = all.filter(item => item.key !== key).sort((a, b) => distance(a) - distance(b))[0]
    const runs = systemDuration(after)
    const seconds = runs && type === 'cubicBezier' ? runs.seconds : 0.3
    return <><div className="ovg2 dlg">{[near, fresh].filter(Boolean).map(item => <Tile key={item!.key} name={item!.key + (item!.key === key ? ' · new' : '')} small={item!.text}>
      <MotionCard seconds={item!.seconds ?? seconds} easing={item!.easing ?? 'linear'} /></Tile>)}</div>
      {type === 'cubicBezier' && near && runs && <p className="note">Both run {runs.text}, {Object.values(after.tokens).filter(t => t.type === 'duration').length === 1 ? 'the duration you have' : 'as ' + runs.key + ' does'}, so you see only the easing.</p>}</>
  }
  return null
}
const blurOf = (system: System, key: string) => { const layer = [system.tokens[key].value].flat()[0] as { blur?: { value?: number } }; return layer?.blur?.value ?? 0 }
const bezierDistance = (a = '', b = '') => { const n = (text: string) => text === 'linear' ? [0, 0, 1, 1] : (text.match(/-?\d*\.?\d+/g) ?? []).map(Number); const [x, y] = [n(a), n(b)]; return x.reduce((sum, v, i) => sum + Math.abs(v - (y[i] ?? 0)), 0) }

const typeKinds: [string, TokenType, FontRole | undefined, string][] = [['style', 'typography', undefined, 'Text style'], ['family', 'fontFamily', undefined, 'Font family'], ['weight', 'fontWeight', undefined, 'Font weight'],
  ['size', 'dimension', 'fontSize', 'Font size'], ['line', 'number', 'lineHeight', 'Line height'], ['letter', 'dimension', 'letterSpacing', 'Letter spacing']]

// ---------- Add mode (more.add_mode): every token gets a value in the new mode, starting from another mode's
export function AddModeDialog({ workspace, close, saved }: { workspace: Workspace; close: () => void; saved: (change?: string) => Promise<void> }) {
  const { system } = workspace
  const modes = modesOf(system)
  const [name, setName] = useState('')
  const [from, setFrom] = useState(modes[0] ?? '')
  const [first, setFirst] = useState('Light')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const attempt = useMemo(() => {
    try { return { draft: addModeDraft(system, { name, from: modes.length ? from : undefined, first: modes.length ? undefined : first }), error: '' } } catch (e) { return { draft: undefined, error: name.trim() ? (e as Error).message : '' } }
  }, [system, name, from, first, modes.length])
  return <Dialog title="Add mode" icon="circle-half" lede="Every token gets a value in the new mode. They start as copies, so nothing looks different until you change them." width={440} close={close}>
    <label className="fl2"><small>Name</small><div className="in"><input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="High contrast" aria-label="Name" /></div></label>
    {modes.length > 0
      ? <div className="fl2"><small>Start from</small><Select label="Start from" value={from} onChange={setFrom} options={modes.map(m => ({ value: m, label: m }))} /></div>
      : <label className="fl2"><small>What this system’s values are called now</small><div className="in"><input value={first} onChange={event => { setFirst(event.target.value); setError('') }} aria-label="Current mode" /></div></label>}
    {(error || attempt.error) && <p className="d-err">{error || attempt.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!attempt.draft || busy} onClick={() => void save(workspace, attempt.draft, saved, setError, setBusy)}>Save as change</button></div>
  </Dialog>
}
