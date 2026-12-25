// Editing in the app (design: sc-entry, sc-add-token, sc-add-mode): the docked panel (Figma's Edit variable, D042), and the Add token
// and Add mode dialogs. Saving never writes the repo: it drafts a pending change, the same proposal an agent's edit is, which the
// person then applies in Changes.
import { here } from '../../shared/platform.ts'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { addModeDraft, addTokenDraft, componentDraft, editTokenDraft, guidelineDraft, isEditable, parseValue, partsOf, shadowParts, typographyParts, valueToText, type ComponentFields, type FontRole, type FontSource } from '../../shared/edits.ts'
import { list } from '../../shared/changes.ts'
import { contrastPairs, ratioText } from '../../shared/contrast.ts'
import { applyChanges, cssName, cssRead, modesOf, resolveToken, valueIn, type Draft, type System, type Token } from '../../shared/system.ts'
import { valueText, type TokenType } from '../../shared/tokens.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { FontField, ownFont } from './fonts.tsx'
import { BezierEditor, BorderLines, curveOf, curves, MotionCard, motionOf, neighbors, RadiusTiles, ShadowCard, shadowOf, sizes, SpacingBars, systemDuration, Tile } from './previews.tsx'
import { isCorner } from './specimens.tsx'
import { Icon } from './icons.tsx'
import { InfoTip } from './info-tip.tsx'
import { emptyIcon } from './pages.tsx'
import { Spotlight, type Shown } from './spotlight.tsx'
import { isBreakpoint, areaOf, css, oldValue, plural, tokensIn } from './model.ts'
import type { Area } from './route.ts'
import { Dialog, Popover, Select, cx, toast, useDiscard } from './shell.tsx'

const kinds: Record<string, string> = { color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion', layout: 'Layout', 'z-index': 'Z-index', opacity: 'Opacity' }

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
export function Editor({ workspace, entry, close, saved, onReview, onAsk, onSpot }: { workspace: Workspace; entry: string; close: (how?: 'outside') => void; saved: (change?: string) => Promise<void>; onReview: (id: string) => void
  /** On a phone a token opens read-only, with this as its one action (sc-phone-token) */ onAsk?: (entry: string) => void
  /** Ask Declar about a screen opened from a token's Used on: the token and the screen's picture go into the composer */ onSpot?: (entry: string, picture: File) => void }) {
  const [kind, id] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)]
  // Discard changes? (12:55): the token panel with edits asks before X, Esc, Cancel or a click outside throws them away
  // The panel keeps `edited` current as it draws, so Esc right after a keystroke still finds the edit
  const edited = useRef(() => false)
  const how = useRef<'outside' | undefined>(undefined)
  const { leave, confirm } = useDiscard(() => edited.current(), useCallback(() => close(how.current), [close]), id)
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) { how.current = undefined; leave() } }
    document.addEventListener('keydown', key)
    // A click outside the panel closes it, as the frames say (sc-entry-edit: "a click outside closes it"); menus, the picker,
    // toasts and dialogs it opens are inside
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('.dock, [data-cp], .d-menu, .d-smenu, .d-toast, .d-dialog, .scrim, [data-info-tip]')) { how.current = 'outside'; leave() } }
    document.addEventListener('pointerdown', outside)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside) }
  }, [leave])
  const shut = useCallback(() => { how.current = undefined; leave() }, [leave])
  if (kind === 'token' && workspace.system.tokens[id] && !onAsk) return <><TokenEditor workspace={workspace} id={id} close={shut} saved={saved} onReview={onReview} onSpot={onSpot} edited={edited} moved={() => close()} />{confirm}</>
  if (kind === 'token' && workspace.system.tokens[id] && onAsk) return <TokenSheet workspace={workspace} id={id} close={close} onAsk={() => { onAsk(entry); close() }} onSpot={onSpot} />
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

/** The label the panel's header gives a token: its type as its Add dialog names it (sc-spacing-edit "Dimension", sc-radius-edit
 *  "Radius", sc-elevation-edit "Elevation", sc-motion-edit "Easing", sc-typography-edit-style "Text style") */
export function typeLabel(id: string, token: Token) {
  const area = areaOf(id, token)
  if (token.type === 'shadow') return 'Elevation'
  if (token.type === 'cubicBezier') return 'Easing'
  if (token.type === 'typography') return 'Text style'
  if (area === 'radius' && token.type === 'dimension') return isCorner(id) ? 'Radius' : 'Border width'
  if (area === 'typography' && (token.type === 'dimension' || token.type === 'number')) return /line/i.test(id) || token.type === 'number' ? 'Line height' : /letter|tracking/i.test(id) ? 'Letter spacing' : 'Font size'
  return ({ color: 'Color', dimension: 'Dimension', number: 'Number', duration: 'Duration', fontWeight: 'Font weight', fontFamily: 'Font family' } as Record<string, string>)[token.type] ?? token.type
}

/** The token panel (QA batch 1, approved 17 Dec; Edit = Add, build questions 17 Dec 13:20; Mode values FINAL v2, 14:00; info tips
 *  14:15; the CSS row is the code component, 15:00): Figma's Edit variable in a panel fixed 8px from the window's top, right and
 *  bottom, over the page, which never moves. Labels on top. Name (a new name renames the token and every reference to it,
 *  13:35) and Description; a Mode select, when the system has more than one mode, above that mode's fields, which are the type's
 *  Add dialog fields; later modes show "Same as <first>" and a field left empty uses the first mode's value; CSS. A color's swatch
 *  opens the picker to the panel's left, level with the value. Save applies the edit at once, with Undo (sc-entry-saved). */
function TokenEditor({ workspace, id, close, saved, onReview, onSpot, mode: viewing, edited, moved }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void>; onReview: (id: string) => void; onSpot?: (entry: string, picture: File) => void
  /** The mode the page is viewing: the panel opens on it (14:00) */ mode?: string; /** Whether the panel holds edits not saved (Discard changes?, 12:55), kept current as it draws */ edited?: { current: () => boolean }
  /** Closes the panel without asking: a saved rename (13:35) leaves no entry under the old name */ moved?: () => void }) {
  const { system } = workspace
  const token = system.tokens[id]
  const modes = modesOf(system)
  const columns = modes.length ? modes : ['']
  const first = columns[0]
  const composite = !!partsOf(token)
  const editable = isEditable(token.type) || composite
  const own = (mode: string) => mode === first || !!token.modes && mode in token.modes
  const [mode, setMode] = useState(viewing && columns.includes(viewing) ? viewing : first)
  const [name, setName] = useState(id)
  const [description, setDescription] = useState(token.description)
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(columns.map(m => [m, own(m) ? valueToText(token, m || undefined) : ''])))
  const [parts, setParts] = useState<Record<string, Record<string, string>>>(() => composite ? Object.fromEntries(columns.map(m => [m, own(m) ? partsOf(token, m || undefined)! : {}])) : {})
  const [font, setFont] = useState<FontSource>()
  const [curve, setCurve] = useState(() => { const typed = valueToText(token, first || undefined).split(',').map(n => Number(n.trim())); return typed.length === 4 && typed.every(Number.isFinite) ? curveOf(typed) : 'custom' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [focused, setFocused] = useState('')  // the value being typed: a reference reads as its chip until then
  const [picking, setPicking] = useState<{ mode: string; top: number }>()
  const mid = useRef<HTMLDivElement>(null)
  const usage = useUsage(workspace.repo.id, id)
  // A later mode's parts left empty use the first mode's; one typed part takes the rest from the first mode
  const sentParts = useMemo(() => composite ? Object.fromEntries(Object.entries(parts).map(([m, typed]) => [m, m === first || !Object.values(typed).some(text => text.trim()) ? typed
    : Object.fromEntries(Object.keys(parts[first] ?? {}).map(part => [part, typed[part]?.trim() ? typed[part] : parts[first][part] ?? '']))])) : undefined, [parts, composite, first])
  const result = useMemo(() => {
    try { return { draft: editTokenDraft(system, id, { description, values, ...(sentParts ? { parts: sentParts } : {}), name, font }), error: '' } } catch (e) { return { draft: undefined, error: (e as Error).message } }
  }, [system, id, description, values, sentParts, name, font])
  const saving = useRef(false)
  if (edited) edited.current = () => !saving.current && (!!result.draft || !!result.error)
  const next = useMemo(() => { try { return result.draft ? applyChanges(system, result.draft.changes) : system } catch { return system } }, [system, result.draft])
  const pending = workspace.proposals.filter(item => item.status === 'pending' && item.changes.some(change => change.kind === 'token' && change.id === id))
  // The picker follows its value as the middle scrolls, and closes with the panel
  useEffect(() => { const el = mid.current; if (!el || !picking) return; const on = () => setPicking(undefined); el.addEventListener('scroll', on); return () => el.removeEventListener('scroll', on) }, [picking])
  const pick = (key: string, field: HTMLElement) => {
    if (picking?.mode === key) { setPicking(undefined); return }
    const dock = field.closest('.dock')?.getBoundingClientRect()
    setPicking({ mode: key, top: field.getBoundingClientRect().top - (dock?.top ?? 0) })
  }
  const saveNow = async () => {
    if (!result.draft) return
    setBusy(true)
    try {
      const { undo, missed } = await api.ownEdit(workspace.repo.id, result.draft)
      saving.current = true
      if (name.trim() !== id) moved?.()
      await saved()
      // A rename moves the token: its old entry is gone, so the panel closes on the saved toast, with nothing to discard
      if (name.trim() === id) { setBusy(false); saving.current = false }
      toast(<>Saved <b>{name.trim() || id}</b> · {missed ? oldValue(missed, modesOf(system)) : 'not published yet'}</>, { label: 'Undo', run: () => void api.ownEdit(workspace.repo.id, undo).then(() => saved(), e => toast((e as Error).message)) })
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const same = mode !== first ? 'Same as ' + first : ''
  const row = (label: ReactNode, field: ReactNode, key: string) => <div data-r="" key={key}><span>{label}</span>{field}</div>
  const colorField = (text: string, set: (text: string) => void, label: string, placeholder: string) => {
    const swatch = swatchOf(system, text || (mode !== first ? values[first] ?? '' : ''), mode || undefined)
    const ref = /^\{([^{}]+)\}$/.exec(text.trim())?.[1]
    const chip = ref && focused !== label
    const key = mode + '|' + label
    return <div className={cx('d-field', picking?.mode === key && 'is-focus')}>
      <button type="button" className="d-sw" aria-label={'Pick a color for ' + label} aria-expanded={picking?.mode === key} style={swatch ? { background: swatch } : undefined}
        onClick={event => pick(key, event.currentTarget.parentElement!)} />
      {chip && <span className="d-alias" onClick={event => (event.currentTarget.nextElementSibling as HTMLInputElement | null)?.focus()}>{ref}</span>}
      <input value={text} aria-label={label} spellCheck={false} placeholder={placeholder}
        style={chip ? { position: 'absolute', opacity: 0, width: 0, pointerEvents: 'none' } : undefined} onFocus={() => setFocused(label)} onBlur={() => setFocused('')}
        onChange={event => { set(event.target.value); setError('') }} />
    </div>
  }
  const textField = (label: string, text: string, set: (text: string) => void, placeholder = '') =>
    <label className="d-field"><input value={text} aria-label={label} spellCheck={false} placeholder={placeholder} onChange={event => { set(event.target.value); setError('') }} /></label>
  const setValue = (text: string) => setValues({ ...values, [mode]: text })
  const setPart = (part: string, text: string) => setParts({ ...parts, [mode]: { ...parts[mode], [part]: text } })
  const families = useMemo(() => Object.entries(system.tokens).filter(([, t]) => t.type === 'fontFamily').map(([k]) => k), [system])
  const fieldsFor = (): ReactNode => {
    if (!editable) return <>{row('Value', <div className="d-field ro">{valueToText(token, mode || undefined)}</div>, 'v')}
      <small className="ro" style={{ font: 'var(--type-label)' }}>Declar edits this kind of value through the conversation. Ask it for the change.</small></>
    if (token.type === 'typography') return typographyParts.map(([part, label]) => row(label, part === 'fontFamily'
      ? <FontField bare label={label} placeholder={same || 'Pick a font or a token'} tokens={families} value={parts[mode]?.fontFamily ? /^\{(.+)\}$/.test(parts[mode].fontFamily) ? { name: parts[mode].fontFamily, token: parts[mode].fontFamily.slice(1, -1) } : { name: parts[mode].fontFamily } : undefined}
        onPick={picked => { setPart('fontFamily', picked.token ? '{' + picked.token + '}' : picked.name); setError('') }} />
      : textField(label, parts[mode]?.[part] ?? '', text => setPart(part, text), same), part))
    if (token.type === 'shadow') return shadowParts.map(([part, label]) => row(label, part === 'color'
      ? colorField(parts[mode]?.color ?? '', text => setPart('color', text), label, same)
      : textField(label, parts[mode]?.[part] ?? '', text => setPart(part, text), same), part))
    if (token.type === 'color') return row('Value', colorField(values[mode] ?? '', setValue, 'Value', same), 'v')
    if (token.type === 'fontFamily') return row('Value', <FontField bare label="Value" placeholder={same || 'Pick a font'} value={values[mode] ? { name: values[mode] } : undefined}
      onPick={picked => { setValue(picked.name); if (mode === first) setFont(picked.source); setError('') }} />, 'v')
    if (token.type === 'cubicBezier') {
      const typed = (values[mode] || values[first] || '').split(',').map(n => Number(n.trim())), bezier = typed.length === 4 && typed.every(Number.isFinite) ? typed : undefined
      return <>{row('Curve', <Select label="Curve" value={curve} options={curves.map(([value, label]) => ({ value, label }))}
          onChange={value => { setCurve(value); const preset = curves.find(([v]) => v === value)?.[2]; if (preset) setValue(preset.join(', ')); setError('') }} />, 'c')}
        {row('Values', textField('Values', values[mode] ?? '', text => { setValue(text); const n = text.split(',').map(x => Number(x.trim())); if (n.length === 4 && n.every(Number.isFinite)) setCurve(curveOf(n)) }, same), 'v')}
        <div className="bzr te"><BezierEditor value={bezier ?? [0.2, 0, 0, 1]} onChange={nextCurve => { setValue(nextCurve.join(', ')); setCurve(curveOf(nextCurve)); setError('') }} /></div></>
    }
    return row('Value', textField('Value', values[mode] ?? '', setValue, same), 'v')
  }
  const pickedKey = picking?.mode ?? ''
  const pickedMode = pickedKey.slice(0, pickedKey.indexOf('|'))
  const pickedText = !picking ? '' : composite ? parts[pickedMode]?.color ?? '' : values[pickedMode] ?? ''
  const setPicked = (text: string) => { if (!picking) return; if (composite) setParts({ ...parts, [pickedMode]: { ...parts[pickedMode], color: text } }); else setValues({ ...values, [pickedMode]: text }); setError('') }
  return <>
    <div className="d-editor" data-te="" role="dialog" aria-label="Edit token">
      <div className="top"><b>Edit token</b><small>{typeLabel(id, token)}</small><button className="d-ib" aria-label="Close" title="Close" onClick={close}><Icon name="x" /></button></div>
      <div data-mid="" ref={mid}>
        <div data-sec="">
          {row('Name', <label className="d-field"><input value={name} aria-label="Name" spellCheck={false} onChange={event => { setName(event.target.value); setError('') }} /></label>, 'n')}
          {row('Description', textField('Description', description, setDescription, 'How to use this token'), 'd')}
        </div>
        <div data-sec="">
          {columns.length > 1 && row(<>Mode<InfoTip text={'A field left empty uses its ' + first + ' value.'} /></>,
            <Select label="Mode" value={mode} options={columns.map(m => ({ value: m, label: m }))} onChange={value => { setMode(value); setPicking(undefined) }} />, 'm')}
          {fieldsFor()}
        </div>
        {pending.length > 0 && <div data-sec=""><div className="d-banner" style={{ margin: 0 }}><Icon name="git-diff" size={14} /><span>Pending: {pendingText(system, pending[0], id) || pending[0].title}</span><span className="sp" style={{ flex: 1 }} />
          <button className="d-btn on-window" onClick={() => onReview(pending[0].id)}>Review</button></div></div>}
        <UsedOn usage={usage} workspace={workspace} id={id} onSpot={onSpot} />
        <div data-sec="">{row('CSS', <CssSnip css={cssRead(id, token)} />, 'css')}</div>
      </div>
      <div className="foot">{(error || result.error) && <span className="perr">{error || result.error}</span>}
        <button className="d-btn quiet" onClick={close}>Cancel</button>
        <button className="d-btn primary" disabled={!result.draft || busy} onClick={() => void saveNow()}>Save</button></div>
    </div>
    {picking && <ColorPicker system={next} id={id} mode={pickedMode || undefined} text={pickedText} top={picking.top} set={setPicked} close={() => setPicking(undefined)} />}
  </>
}

/** The CSS row (build questions 17 Dec 15:00): Declar's one code component (D105 .snip), `var` in the function color, the
 *  parentheses in punctuation, the custom property in ink, copy on hover; one line, sideways scroll when long */
function CssSnip({ css }: { css: string }) {
  const [, fn, name] = /^(\w+)\((.*)\)$/.exec(css)!
  return <div className="snip" data-cd=""><span className="sy-at">{fn}</span><span className="sy-pu">(</span>{name}<span className="sy-pu">)</span>
    <button className="d-ib cp" title="Copy" aria-label="Copy" onClick={() => void navigator.clipboard?.writeText(css)}><Icon name="copy" size={14} /></button></div>
}

/** The color picker (sc-entry-edit-picker, -custom; D018, Figma's: the system's colors first, a custom color second). To the
 *  panel's left, 8px apart, its top level with the value it edits; one level only, never a menu inside a menu. */
function ColorPicker({ system, id, mode, text, top, set, close }: { system: System; id: string; mode?: string; text: string; top: number; set: (text: string) => void; close: () => void }) {
  const [tab, setTab] = useState<'Colors' | 'Custom'>('Colors')
  const [q, setQ] = useState('')
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); close() } }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [close])
  const colors = Object.entries(system.tokens).filter(([key, token]) => token.type === 'color' && key !== id && key.toLowerCase().includes(q.trim().toLowerCase()))
  const groups = [...new Set(colors.map(([key]) => key.split('.')[0]))]
  const hexOf = (key: string) => { try { return valueText('color', resolveToken(system.tokens, key, mode).value, () => '', true).toUpperCase() } catch { return '' } }
  // The color being edited, as hex and alpha; a reference reads as the color it points to
  const current = (() => { const ref = /^\{(.+)\}$/.exec(text.trim())?.[1]; const hex = ref ? hexOf(ref) : /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(text.trim()) ? text.trim() : '#000000'; return hex || '#000000' })()
  const [h, s, v, a] = hsvOf(current)
  const write = (nh: number, ns: number, nv: number, na: number) => set(hexFrom(nh, ns, nv, na))
  const pairs = useMemo(() => { try { return contrastPairs(system).filter(pair => (pair.bg === id || pair.fg === id) && pair.modes[mode ?? ''] ) } catch { return [] } }, [system, id, mode])
  const drag = (event: React.PointerEvent<HTMLDivElement>, move: (x: number, y: number) => void) => {
    const el = event.currentTarget, at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); move(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))) }
    el.setPointerCapture(event.pointerId); at(event)
    const on = (e: PointerEvent) => at(e), off = () => { el.removeEventListener('pointermove', on); el.removeEventListener('pointerup', off) }
    el.addEventListener('pointermove', on); el.addEventListener('pointerup', off)
  }
  // Placed as Floating UI's size and shift (17 Dec 12:36): level with the value, as tall as the room below it allows, moved up
  // only as far as it must, and never past the window less 8px above and below (the panel's inset); the tabs and search stay, the list scrolls
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const place = () => {
      const base = (el.offsetParent ?? document.body).getBoundingClientRect().top, room = innerHeight - 16
      el.style.maxHeight = 'none'; el.style.top = top + 'px'
      // The room below the value sets the height; only when that is under 240px (or under what the content needs, if less) does it move up
      const natural = el.offsetHeight, below = innerHeight - 8 - (base + top)
      const height = Math.min(natural, Math.max(below, Math.min(natural, 240)), room)
      const at = Math.max(8, Math.min(base + top, innerHeight - 8 - height))
      el.style.maxHeight = height + 'px'; el.style.top = (at - base) + 'px'
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  })
  return <div ref={box} data-cp="" role="dialog" aria-label="Color picker" style={{ '--cp-top': Math.max(0, top) + 'px' } as React.CSSProperties}>
    <div data-cph=""><span className="d-tabs" role="tablist">{(['Colors', 'Custom'] as const).map(name => <button type="button" key={name} role="tab" aria-selected={tab === name} className={cx(tab === name && 'on')} onClick={() => setTab(name)}>{name}</button>)}</span>
      <span style={{ flex: 1 }} /><button className="d-ib" title="Close" aria-label="Close the picker" onClick={close}><Icon name="x" /></button></div>
    {tab === 'Colors' ? <>
      <div data-cps=""><label className="d-field"><Icon name="magnifying-glass" size={14} /><input autoFocus value={q} onChange={event => setQ(event.target.value)} placeholder="Search colors" aria-label="Search colors" spellCheck={false} /></label></div>
      <div data-cpl="">{groups.map(group => <Fragment key={group}><div data-cpg="">{group}</div>
        {colors.filter(([key]) => key.split('.')[0] === group).map(([key]) => <button type="button" data-cpr="" key={key} onClick={() => { set('{' + key + '}'); close() }}>
          <span className="d-sw" style={{ background: hexOf(key) }} />{key}<small>{hexOf(key)}</small></button>)}</Fragment>)}
        {!colors.length && <div data-cpg="">No colors match.</div>}</div></>
    : <>
      <div data-sq="" style={{ background: 'linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(' + h + ' 100% 50%))' }} onPointerDown={event => drag(event, (x, y) => write(h, x, 1 - y, a))}>
        <i style={{ left: s * 100 + '%', top: (1 - v) * 100 + '%', background: current.slice(0, 7) }} /></div>
      <div data-bar="" style={{ background: 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }} onPointerDown={event => drag(event, x => write(x * 360, s, v, a))}>
        <i style={{ left: h / 360 * 100 + '%', background: 'hsl(' + h + ' 100% 50%)' }} /></div>
      <div data-bar="" style={{ background: 'linear-gradient(to right,transparent,' + current.slice(0, 7) + '),repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/8px 8px' }} onPointerDown={event => drag(event, x => write(h, s, v, x))}>
        <i style={{ left: 'calc(' + a * 100 + '% - ' + a * 14 + 'px + 7px)', background: current.slice(0, 7) }} /></div>
      <div data-hex=""><label className="d-field"><span className="d-sw" style={{ background: current }} /><input value={current.slice(1, 7).toUpperCase()} aria-label="Hex" spellCheck={false}
        onChange={event => { const t = event.target.value.replace(/^#/, ''); if (/^[0-9a-f]{6}$/i.test(t)) set('#' + t.toUpperCase() + (a < 1 ? current.slice(7, 9) : '')) }} /></label>
        <label className="d-field"><input value={Math.round(a * 100) + '%'} aria-label="Opacity" onChange={event => { const n = Number(event.target.value.replace('%', '')); if (Number.isFinite(n) && n >= 0 && n <= 100) write(h, s, v, n / 100) }} /></label></div>
      {pairs.length > 0 && <div data-ct=""><div><span>Contrast in {mode || 'the system'}</span></div>
        {pairs.map(pair => { const other = pair.bg === id ? pair.fg : pair.bg; const m = pair.modes[mode ?? '']!; return <div key={pair.fg + pair.bg}><span className="d-sw" style={{ background: hexOf(other) }} />{pair.bg === id ? other + ' on it' : 'On ' + other}<b>{ratioText(m.ratio)}</b></div> })}</div>}
    </>}
  </div>
}
/** Hex to hue (0-360), saturation, value and alpha (0-1) */
function hsvOf(hex: string): [number, number, number, number] {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  const [r, g, b] = [n(1), n(3), n(5)], a = hex.length >= 9 ? n(7) : 1
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, max ? d / max : 0, max, a]
}
function hexFrom(h: number, s: number, v: number, a: number) {
  const f = (k: number) => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)) }
  const two = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0').toUpperCase()
  return '#' + two(f(5)) + two(f(3)) + two(f(1)) + (a < 1 ? two(a) : '')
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
function TokenSheet({ workspace, id, close, onAsk }: { workspace: Workspace; id: string; close: () => void; onAsk: () => void; onSpot?: (entry: string, picture: File) => void }) {
  // A phone opens a token read-only (sc-phone-token, QA batch 1): the panel's sections, Description, Values, Used on as a hairline
  // list, CSS; the middle scrolls, Ask Declar about this stays pinned
  const { system } = workspace
  const token = system.tokens[id]
  const modes = modesOf(system)
  const columns = modes.length ? modes : ['']
  const usage = useUsage(workspace.repo.id, id)
  const area = areaOf(id, token)
  const places = usage?.screens.reduce((n, screen) => n + screen.count, 0) ?? 0
  const row = (label: string, value: ReactNode, key?: string) => <div data-r="" key={key ?? label}><span>{label}</span><span data-v="">{value}</span></div>
  return <><div className="scrim" onPointerDown={close} />
    <div className="d-dialog d-editor tp" data-te="" role="dialog" aria-label={id}>
      <div className="top"><b title={id}>{id}</b><small>{area ? kinds[area] : token.type}</small><span className="sp" style={{ flex: 1 }} /><button className="d-ib" aria-label="Close" title="Close" onClick={close}><Icon name="x" /></button></div>
      <div data-scroll="">
        {token.description && <div data-sec="">{row('Description', token.description)}</div>}
        <div data-sec=""><div data-h="">{columns.length > 1 ? 'Values' : 'Value'}</div>
          {columns.map(mode => { const text = valueToText(token, mode || undefined), swatch = token.type === 'color' ? swatchOf(system, text, mode || undefined) : undefined
            return row(mode || 'Value', <>{swatch && <span className="d-sw" style={{ background: swatch }} />}<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</span></>, mode) })}</div>
        {usage && usage.screens.length > 0 && <div data-sec=""><div data-h="">Used on {plural(usage.screens.length, 'screen')} · {plural(places, 'place')}</div>
          <div>{usage.screens.map(screen => <div data-u="" key={screen.path + screen.screen}>{screen.screen}<small>{plural(screen.count, 'place')}</small></div>)}</div></div>}
        <div data-sec="">{row('CSS', <span data-cd=""><span>{cssRead(id, token)}</span><button className="d-ib" title="Copy" aria-label="Copy" onClick={() => void navigator.clipboard?.writeText(cssRead(id, token))}><Icon name="copy" size={14} /></button></span>)}</div>
      </div>
      <div className="acts" style={{ display: 'grid', gridTemplateColumns: '1fr' }}><button className="d-btn primary" onClick={onAsk}><Icon name="sparkle" size={14} />Ask Declar about this</button></div>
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
  // Every type takes one value that every mode starts with (Mode values FINAL v2, build questions 17 Dec 14:00); a mode gets its
  // own in Edit
  const single = true
  const columns = ['']
  // The first value's label carries the info tip (14:15), when the system has modes to start
  const tip = modes.length > 1 ? <InfoTip text="Every mode starts with this value. Give a mode its own in Edit." /> : null
  // Typography takes six kinds (build questions 16 Dec 19:25, sc-typography-add-types): a text style first, then its parts;
  // Radius and borders a radius or a border width, Motion a duration or an easing (19:45)
  const kindsOf = area === 'typography' ? typeKinds : area === 'radius' ? radiusKinds : area === 'motion' ? motionKinds : area === 'elevation' ? shadowKinds : area === 'layout' ? layoutKinds : area === 'z-index' || area === 'opacity' ? numberKinds : []
  const types = area === 'color' ? ['color'] : kindsOf.length ? kindsOf.map(([kind]) => kind) : ['dimension']
  // Layout's groups are its two tables (sc-layout-add: Group "Breakpoints", name layout.breakpoint.max): the breakpoints' path, then
  // the grid's first segment; every other area groups by a name's first segment
  const layoutGroups = area === 'layout' ? (() => {
    const keys = tokensIn(system, area).map(([key]) => key)
    const bp = keys.find(key => isBreakpoint(key)), grid = keys.find(key => !isBreakpoint(key))
    return new Map<string, string>([...(bp ? [[bp.slice(0, bp.lastIndexOf('.')), 'Breakpoints'] as [string, string]] : []), ...(grid && grid.includes('.') ? [[grid.slice(0, grid.indexOf('.')), 'Grid'] as [string, string]] : [])].filter(([g]) => g))
  })() : undefined
  const groups = layoutGroups ? [...layoutGroups.keys()] : [...new Set(tokensIn(system, area).map(([key]) => key.includes('.') ? key.slice(0, key.indexOf('.')) : '').filter(Boolean))]
  const [kind, setKind] = useState(types[0])
  const [, type, role] = kindsOf.find(([k]) => k === kind) ?? [kind, kind as TokenType, undefined]
  const [curve, setCurve] = useState('custom')
  const [parts, setParts] = useState<Record<string, string>>({})
  const [font, setFont] = useState<FontSource>()
  const families = useMemo(() => Object.entries(system.tokens).filter(([, token]) => token.type === 'fontFamily').map(([k]) => k), [system])
  // Layout, Z-index and Opacity open on the area's first group, as sc-layout-add, sc-z-index-add and sc-opacity-add draw it
  // (until the person picks one: the system can still be loading when the dialog opens)
  const [picked, setGroup] = useState<string>()
  const group = picked ?? (area === 'layout' || area === 'z-index' || area === 'opacity' ? groups[0] ?? '' : '')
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
  const fontNote = type === 'fontFamily' && values[columns[0]] && font ? font === 'mac' ? values[columns[0]] + ' is installed on ' + here + ', not served from the web. Your app shows it only where it ships the font files; elsewhere it falls back to system-ui.'
    : 'From ' + (font === 'google' ? 'Google Fonts' : 'Fontshare') + '. Declar keeps the source, so the exported CSS loads it.' : undefined
  // Once a value is in, a text or ring color is measured on every surface, as in the panel
  const pairs = useMemo(() => { try { return attempt.draft && type === 'color' ? contrastPairs(applyChanges(system, attempt.draft.changes)).filter(pair => pair.fg === key) : [] } catch { return [] } }, [attempt.draft, system, key, type])
  const groupLabel = (g: string) => layoutGroups?.get(g) ?? g[0].toUpperCase() + g.slice(1)
  const bezier = type === 'cubicBezier' ? (() => { const typed = (values[''] ?? '').split(',').map(n => Number(n.trim())); return typed.length === 4 && typed.every(Number.isFinite) ? typed : undefined })() : undefined
  const preview = useMemo(() => newPreview(system, area, kind, key, attempt.draft), [system, area, kind, key, attempt.draft])
  // Discard changes? (12:55): anything typed or picked since it opened
  const dirty = !!name.trim() || Object.values(values).some(v => v.trim()) || Object.values(parts).some(v => v.trim()) || picked !== undefined || making || kind !== types[0]
  const { leave, confirm } = useDiscard(dirty, close, name.trim() ? key : 'this token')
  return <><Dialog title={title} icon={area === 'color' ? 'palette' : undefined} width={460} close={leave}>
    <div className="mv">
      <div className="fl2"><small>Group</small>{making
        ? <div className="in"><input autoFocus value={group} onChange={event => { setGroup(event.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, '')); setError('') }} placeholder="New group" aria-label="New group" spellCheck={false} />
          <button type="button" className="d-ib sm" aria-label="Back to the groups" title="Back to the groups" onClick={() => { setMaking(false); setGroup('') }}><Icon name="x" size={12} /></button></div>
        : <Select label="Group" value={group} onChange={value => { setGroup(value); setError('') }} options={[{ value: '', label: 'No group' }, ...groups.map(g => ({ value: g, label: groupLabel(g) }))]}
          extra={{ label: 'New group…', onPick: () => { setMaking(true); setGroup('') } }} />}</div>
      <label className="fl2"><small>Name</small><div className="in">{group && <span className="pre">{group}.</span>}<input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="name" aria-label="Name" spellCheck={false} /></div></label>
    </div>
    {(types.length > 1 || area === 'z-index' || area === 'opacity') && <div className="fl2"><small>Type</small><Select label="Type" value={kind} onChange={value => { setKind(value); setValues({}); setParts({}); setFont(undefined); setError('') }} options={types.map(t => ({ value: t, label: pretty(t) }))} /></div>}
    {type === 'typography' ? <>{[[0, 2], [2, 4], [4, 5]].map(([from, to]) => <div className="mv" key={from}>{typographyParts.slice(from, to).map(([part, label]) => part === 'fontFamily'
      ? <FontField key={part} label={label} tip={tip} placeholder="Pick a font or a token" tokens={families} value={parts.fontFamily ? /^\{(.+)\}$/.test(parts.fontFamily) ? { name: parts.fontFamily, token: parts.fontFamily.slice(1, -1) } : { name: parts.fontFamily } : undefined}
        onPick={picked => { setParts({ ...parts, fontFamily: picked.token ? '{' + picked.token + '}' : picked.name }); setError('') }} />
      : <label className="fl2" key={part}><small>{label}</small><div className="in"><input value={parts[part] ?? ''} aria-label={label} spellCheck={false} placeholder={({ fontSize: '16px', fontWeight: '400', lineHeight: '1.5', letterSpacing: '0' } as Record<string, string>)[part]}
        onChange={event => { setParts({ ...parts, [part]: event.target.value }); setError('') }} /></div></label>)}{to - from === 1 && <span />}</div>)}</>
    : type === 'shadow' ? <>{[[0, 2], [2, 4]].map(([from, to]) => <div className="mv" key={from}>{shadowParts.slice(from, to).map(([part, label]) =>
      <label className="fl2" key={part}><small>{label}{part === 'offsetX' && tip}</small><div className="in"><input value={parts[part] ?? ''} aria-label={label} spellCheck={false} placeholder={part === 'offsetY' ? '4px' : part === 'blur' ? '12px' : '0'}
        onChange={event => { setParts({ ...parts, [part]: event.target.value }); setError('') }} /></div></label>)}</div>)}
      <label className="fl2"><small>Color</small><div className="in"><span className="esw" style={swatchOf(system, parts.color ?? '') ? { background: swatchOf(system, parts.color ?? '') } : undefined} />
        <input value={parts.color ?? ''} aria-label="Color" spellCheck={false} placeholder="#00000029" onChange={event => { setParts({ ...parts, color: event.target.value }); setError('') }} /></div></label></>
    : type === 'cubicBezier' ? <>
      <div className="fl2"><small>Curve{tip}</small><Select label="Curve" value={curve} options={curves.map(([value, label]) => ({ value, label }))}
        onChange={value => { setCurve(value); const preset = curves.find(([v]) => v === value)?.[2]; if (preset) setValues({ '': preset.join(', ') }); setError('') }} /></div>
      <div className="bzr"><BezierEditor value={bezier ?? [0.2, 0, 0, 1]} onChange={next => { setValues({ '': next.join(', ') }); setCurve(curveOf(next)); setError('') }} />
        <div className="bzv"><label className="fl2"><small>Values</small><div className="in"><input value={values[''] ?? ''} aria-label="Values" spellCheck={false} placeholder={holder}
          onChange={event => { setValues({ '': event.target.value }); const typed = event.target.value.split(',').map(n => Number(n.trim())); if (typed.length === 4 && typed.every(Number.isFinite)) setCurve(curveOf(typed)); setError('') }} /></div></label>
</div></div></>
    : <div className={cx('mv', columns.length === 1 ? 'n1' : 'nm')}>{columns.map((mode, index) => type === 'fontFamily'
      ? <FontField key={mode} label={mode || 'Value'} tip={tip} placeholder={index ? 'Same as ' + columns[0] : 'Pick a font'} quiet={index > 0 && !values[mode]} value={values[mode] ? { name: values[mode] } : undefined}
        onPick={picked => { setValues({ ...values, [mode]: picked.name }); if (!index) setFont(picked.source); setError('') }} />
      : <label className="fl2" key={mode}><small>{mode || 'Value'}{tip}</small>
      <div className="in">{type === 'color' && <span className="esw" style={pick(mode) ? { background: pick(mode) } : undefined} />}
        <input value={values[mode] ?? ''} onChange={event => { setValues({ ...values, [mode]: event.target.value }); setError('') }} spellCheck={false} aria-label={mode || 'Value'}
          placeholder={mode && mode !== columns[0] ? 'Same as ' + columns[0] : holder} /></div></label>)}</div>}
    {preview}
    {sample && <div className="tsamp" style={sample}>{role === 'fontSize' ? 'The quick brown fox' : 'The quick brown fox jumps over the lazy dog'}</div>}
    {fontNote && <p className="note">{fontNote}</p>}
    {pairs.length > 0 && <><div className="lbl" style={{ font: 'var(--type-label)', color: 'var(--ink-3)' }}>Contrast · {pairs[0].kind !== 'text' ? 'a ' + pairs[0].kind + ' needs 3' : 'text needs ' + pairs[0].need}</div>
      <div className="ctr2 cols" style={{ '--n': (modes.length || 1) } as React.CSSProperties}><span className="h" />{(modes.length ? modes : ['']).map(mode => <span className="h n" key={mode}>{mode}</span>)}
        {pairs.map(pair => <PairRow key={pair.bg} pair={pair} columns={modes.length ? modes : ['']} />)}</div></>}
    {(error || shownError) && <p className="d-err">{error || shownError}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={leave}>Cancel</button>
      <button className="d-btn primary" disabled={!attempt.draft || busy} onClick={() => void save(workspace, attempt.draft, saved, setError, setBusy)}>Save as change</button></div>
  </Dialog>{confirm}</>
}

const radiusKinds: [string, TokenType, FontRole | undefined, string][] = [['radius', 'dimension', undefined, 'Radius'], ['border', 'dimension', undefined, 'Border width']]
const motionKinds: [string, TokenType, FontRole | undefined, string][] = [['duration', 'duration', undefined, 'Duration'], ['easing', 'cubicBezier', undefined, 'Easing']]
const shadowKinds: [string, TokenType, FontRole | undefined, string][] = [['shadow', 'shadow', undefined, 'Shadow']]
// Layout takes widths and counts (columns), Z-index and Opacity numbers (sc-layout-add, sc-z-index-add, sc-opacity-add)
const layoutKinds: [string, TokenType, FontRole | undefined, string][] = [['dimension', 'dimension', undefined, 'Dimension'], ['number', 'number', undefined, 'Number']]
const numberKinds: [string, TokenType, FontRole | undefined, string][] = [['number', 'number', undefined, 'Number']]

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
  // Opacity (17 Dec 12:20, the Elevation and Motion pattern): the nearest existing step (a tie to the lower) and the new one, each a 96x64 ink card at its opacity
  if (area === 'opacity') {
    const all = keys.map(k => ({ key: k, value: Number(valueIn(after.tokens[k])) })).filter(item => Number.isFinite(item.value))
    const fresh = all.find(item => item.key === key)
    if (!fresh) return null
    const near = all.filter(item => item.key !== key).sort((a, b) => (Math.round(Math.abs(a.value - fresh.value) * 1e6) - Math.round(Math.abs(b.value - fresh.value) * 1e6)) || a.value - b.value)[0]
    return <div className="ovg2 dlg">{[near, fresh].filter(Boolean).sort((a, b) => a!.value - b!.value).map(item => <Tile key={item!.key} name={item!.key + (item!.key === key ? ' · new' : '')} small={String(item!.value)}>
      <span className="opc" style={{ opacity: item!.value }} /></Tile>)}</div>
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
      {/* No note under the tiles: the helper paragraphs left the Add dialogs (info tips, 17 Dec 14:15; sc-motion-add) */}</>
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
  const { leave, confirm } = useDiscard(!!name.trim() || from !== (modes[0] ?? '') || first !== 'Light', close, name.trim() ? 'the ' + name.trim() + ' mode' : 'this mode')
  return <><Dialog title="Add mode" icon="circle-half" lede="Every token gets a value in the new mode. They start as copies, so nothing looks different until you change them." width={440} close={leave}>
    <label className="fl2"><small>Name</small><div className="in"><input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="High contrast" aria-label="Name" /></div></label>
    {modes.length > 0
      ? <div className="fl2"><small>Start from</small><Select label="Start from" value={from} onChange={setFrom} options={modes.map(m => ({ value: m, label: m }))} /></div>
      : <label className="fl2"><small>What this system’s values are called now</small><div className="in"><input value={first} onChange={event => { setFirst(event.target.value); setError('') }} aria-label="Current mode" /></div></label>}
    {(error || attempt.error) && <p className="d-err">{error || attempt.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={leave}>Cancel</button>
      <button className="d-btn primary" disabled={!attempt.draft || busy} onClick={() => void save(workspace, attempt.draft, saved, setError, setBusy)}>Save as change</button></div>
  </Dialog>{confirm}</>
}
