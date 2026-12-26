// Preview (sc-preview, -tablet, -few, -empty, sc-phone-preview; build questions 17 Dec 10:15 to 13:10): one canvas of sample
// parts drawn only with the project's tokens, through --p-* variables set on the stage. Which token fills each part is the
// role rule in preview-roles.ts; a role with no token uses Declar's own, so it follows Declar's appearance.
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { modesOf, type System } from '../../shared/system.ts'
import { href, type Area } from './route.ts'
import { PageHead, cx } from './shell.tsx'
import { ModePick } from './areas-parts.tsx'
import { colorRoles, cornerSlots, declarDefault, fontCss, gapSlots, hexIn, lightDark, previewColors, previewRoles, slotPx, type ColorRole, type Roles } from './preview-roles.ts'
import './preview.css'

// The sample parts (sc-preview, sc-phone-preview, sc-preview-states; build questions 17 Dec 14:40): Declar’s own parts and copy, live
// as shadcn/ui's examples are: inputs take typing and focus, the checkbox, switches and row checkboxes switch, Select all checks,
// clears or shows mixed, the footer counts the selected rows. Every state is drawn from the project's tokens (preview.css).
const Weekly = <><div data-x="c"><h4>Weekly active people</h4><div data-x="big">2,418</div><div data-x="dl">+8.2%<small>vs last week</small></div><svg data-x="ch" viewBox="0 0 280 56" preserveAspectRatio="none"><path d="M0 46 L35 40 L70 43 L105 30 L140 33 L175 22 L210 26 L245 14 L280 10 L280 56 L0 56 Z" fill="var(--p-soft)"/><path d="M0 46 L35 40 L70 43 L105 30 L140 33 L175 22 L210 26 L245 14 L280 10" fill="none" stroke="var(--p-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/></svg></div></>
const Check = ({ label, checked, mixed, onChange }: { label?: string; checked: boolean; mixed?: boolean; onChange: (on: boolean) => void }) =>
  <span data-x="cb"><input type="checkbox" aria-label={label} checked={checked} ref={el => { if (el) el.indeterminate = !!mixed }} onChange={event => onChange(event.target.checked)} />
    <svg viewBox="0 0 16 16" aria-hidden="true"><path data-k="" d="M3.5 8.5l3 3 6-7" /><path data-d="" d="M4 8h8" /></svg></span>
export function Signin() {
  const [email, setEmail] = useState('lena@harbor.app'), [password, setPassword] = useState('harbor-2026'), [remember, setRemember] = useState(true)
  return <div data-x="c"><h4>Sign in to Harbor</h4><p>Use the email you signed up with.</p><div data-x="fg">
    <label data-x="fl"><span data-x="lb">Email</span><input data-x="in" type="email" value={email} autoComplete="off" onChange={event => setEmail(event.target.value)} /></label>
    <label data-x="fl"><span data-x="lb">Password</span><input data-x="in" type="password" value={password} autoComplete="off" onChange={event => setPassword(event.target.value)} /></label>
    <label data-x="ck"><Check checked={remember} onChange={setRemember} />Remember me on this device</label>
    <button type="button" data-x="b p full">Sign in</button><a href="#" data-x="lk" style={{ textAlign: 'center' }} onClick={event => event.preventDefault()}>Forgot password?</a></div></div>
}
const Storage = <><div data-x="c"><div data-x="hd"><div><h4>Storage</h4><p>68.4 of 100 GB used</p></div><button type="button" data-x="b sm">Upgrade</button></div><div data-x="bar"><i style={{ width: '41%', background: 'var(--p-primary)' }}></i><i style={{ width: '19%', background: 'var(--p-atext)', opacity: '.55' }}></i><i style={{ width: '8.4%', background: 'var(--p-muted)', opacity: '.5' }}></i></div><div data-x="lg"><div><i style={{ background: 'var(--p-primary)' }}></i>Photos<small>41.0 GB</small></div><div><i style={{ background: 'var(--p-atext)', opacity: '.55' }}></i>Documents<small>19.0 GB</small></div><div><i style={{ background: 'var(--p-muted)', opacity: '.5' }}></i>Other<small>8.4 GB</small></div></div></div></>
const People = <><div data-x="c"><div data-x="hd"><div><h4>People</h4><p>4 of 5 seats used</p></div><button type="button" data-x="b p sm">Invite</button></div><div style={{ marginTop: 'var(--p-s4)' }}><div data-x="pr"><span data-x="av">LP</span><div><b>Lena Park</b><small>lena@harbor.app</small></div><span data-x="tag">Owner</span></div><div data-x="pr"><span data-x="av">TO</span><div><b>Tomás Ortiz</b><small>tomas@harbor.app</small></div><span data-x="tag">Admin</span></div><div data-x="pr"><span data-x="av">NB</span><div><b>Noor Bakr</b><small>noor@harbor.app</small></div><span data-x="tag">Member</span></div></div></div></>
const Alert = <><div data-x="al"><i></i><div><b>Changes saved</b><small>Your workspace name is now Harbor.</small></div></div></>
function Email() {
  const [on, setOn] = useState({ Comments: true, 'Weekly digest': true, 'Product updates': false })
  const rows: [keyof typeof on, string][] = [['Comments', 'Replies on your files'], ['Weekly digest', 'Every Monday, 9 am'], ['Product updates', 'A few times a year']]
  return <div data-x="c"><h4>Email me about</h4><div style={{ marginTop: 'var(--p-s3)' }}>{rows.map(([name, small]) =>
    <label data-x="pr" key={name}><div><b>{name}</b><small>{small}</small></div><span data-x="sw"><input type="checkbox" role="switch" checked={on[name]} onChange={event => setOn({ ...on, [name]: event.target.checked })} /><i></i></span></label>)}</div></div>
}
const Delete = <><div data-x="c"><h4>Delete workspace</h4><p>Removes every file and member. This can’t be undone.</p><div data-x="row end" style={{ marginTop: 'var(--p-s4)' }}><button type="button" data-x="b d">Delete workspace</button></div></div></>
const invoices: [string, string, string, string, string, string][] = [['INV-1048', 'Kai Nakamura', 'on', 'Due', 'Mar 28', '$1,240.00'], ['INV-1047', 'Studio Vela', 'ok', 'Paid', 'Mar 21', '$860.00'],
  ['INV-1046', 'Odd Fellows Co.', 'ok', 'Paid', 'Mar 18', '$2,315.50'], ['INV-1045', 'Mira Adler', 'bad', 'Overdue', 'Mar 02', '$415.00']]
function Invoices() {
  const [picked, setPicked] = useState<string[]>(['INV-1047'])
  const all = picked.length === invoices.length
  return <div data-x="c wide"><div data-x="hd"><div><h4>Invoices</h4><p>March · 4 invoices</p></div><button type="button" data-x="b sm">Export</button><button type="button" data-x="b p sm">New invoice</button></div>
    <div data-x="tb"><div data-x="r h"><Check label="Select all" checked={all} mixed={picked.length > 0 && !all} onChange={() => setPicked(all ? [] : invoices.map(([n]) => n))} /><span>Number</span><span>Customer</span><span>Status</span><span>Date</span><span>Amount</span></div>
      {invoices.map(([number, customer, tone, status, date, amount]) => <div data-x="r" key={number}>
        <Check label={'Select ' + number} checked={picked.includes(number)} onChange={on => setPicked(on ? [...picked, number] : picked.filter(n => n !== number))} />
        <span>{number}</span><span>{customer}</span><span><span data-x={'bd ' + tone}>{status}</span></span><span data-x="m">{date}</span><span>{amount}</span></div>)}</div>
    <div data-x="tf"><span>{picked.length} of {invoices.length} selected</span><button type="button" data-x="b sm" disabled>Previous</button><button type="button" data-x="b sm">Next</button></div></div>
}
/** Desktop and tablet: three groups of cards and the invoices across, laid out by the page's width (preview.css); a phone: one
 *  column, without storage and delete */
export const Samples = ({ phone, lead }: { phone?: boolean; /** The demo: a phone starts with the form, whose button its example changes, and no "Changes saved", which reads as Declar's own message there (D150) */ lead?: boolean }) => phone ? <>{lead ? <Signin /> : Alert}{Weekly}{!lead && <Signin />}{People}<Email /><Invoices /></>
  : <><div data-x="col">{Weekly}<Signin /></div><div data-x="col">{Storage}{People}</div><div data-x="col">{!lead && Alert}<Email />{Delete}</div><Invoices /></>

/** Declar's appearance, as the theme effect sets it on <html> */
export function useAppearance() {
  const read = (): 'light' | 'dark' => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  const [theme, setTheme] = useState(read)
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(read()))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => watch.disconnect()
  }, [])
  return theme
}

/** "Light and Dark", "Light, Dark and Dimmed" */
const andList = (items: string[]) => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]
/** Slots a group fills: "spacing.1 · 2 · 3" when the names differ only by a number at the end, else each name in full */
function slotNames(keys: string[]) {
  const head = keys[0].slice(0, keys[0].lastIndexOf('.') + 1)
  const short = head && keys.every(key => key.startsWith(head) && /^\d+$/.test(key.slice(head.length)))
  return keys.map((key, i) => short && i ? key.slice(head.length) : key).join(' · ')
}

const rows: [string, ColorRole[]][] = [['Page', ['canvas']], ['Cards and fields', ['panel']], ['Quiet fill', ['quiet']], ['Hover', ['hover']], ['Text', ['ink']], ['Quiet text', ['muted']],
  ['Lines', ['line']], ['Primary', ['primary']], ['On primary', ['on']], ['Selected', ['soft', 'atext']], ['Success · Danger', ['ok', 'bad']]]
const own = 'Declar’s default'

/** The stage's --p-* values: the system's own token for each part, in one mode */
export function stageVars(system: System, roles: Roles, colors: Record<ColorRole, string>) {
  const vars: Record<string, string> = {}
  for (const role of colorRoles) vars['--p-' + role] = colors[role]
  vars['--p-font'] = roles.font ? fontCss(system, roles.font) : declarDefault.font
  cornerSlots.forEach((_, i) => { vars['--p-r' + (i + 1)] = roles.corners ? slotPx(system, roles.corners[i]) : declarDefault[i ? 'r2' : 'r1'] })
  gapSlots.forEach((slot, i) => { vars['--p-s' + (i + 1)] = roles.gaps ? slotPx(system, roles.gaps[i]) : slot + 'px' })
  return vars as CSSProperties
}

export function PreviewPage({ system, compact, id, said }: { system: System; compact: boolean; id: string; /** The browser demo's line under the title (D150) */ said?: string }) {
  const roles = useMemo(() => previewRoles(system), [system])
  const modes = modesOf(system)
  const appearance = useAppearance()
  const pair = lightDark(system)
  // Rule 6: a system with light and dark modes opens in the one Declar is shown in and follows it; any other opens in its first mode
  const follow = pair ? pair[appearance] : modes[0]
  const [picked, setPicked] = useState<string>()
  useEffect(() => setPicked(undefined), [follow])
  const mode = picked && modes.includes(picked) ? picked : follow
  const keys = Object.keys(system.tokens)
  const empty = !keys.length
  const value = (role: ColorRole) => roles.colors[role] ? hexIn(system, roles.colors[role]!, mode) : undefined
  // Roles with no token use Declar's own values in the shown mode's appearance, not Declar's current one
  const colors = previewColors(system, roles, mode, pair ? mode === pair.dark : appearance === 'dark')
  const vars = stageVars(system, roles, colors)
  const used = new Set([...Object.values(roles.colors), roles.font, ...(roles.corners ?? []), ...(roles.gaps ?? [])].filter(Boolean))
  // The few-tokens note says which areas fall back; it is drawn for a system whose only tokens are colors (sc-preview-few)
  const onlyColor = !empty && keys.every(key => system.tokens[key].type === 'color')
  // The mode tabs switch the canvas only (role=tab, arrow keys move between them, 14:40). Past two modes the tabs ran over the
  // title (Primer's 14), so there the page takes the Mode menu Color and Components use (visual QA, 20 Dec)
  const pick = modes.length > 2 && !empty ? <ModePick modes={modes} mode={mode} setMode={setPicked} /> : undefined
  const tabs = modes.length === 2 && !empty && <span className="d-tabs" role="tablist" aria-label="Mode" onKeyDown={event => {
    const at = modes.indexOf(mode), to = event.key === 'ArrowRight' ? (at + 1) % modes.length : event.key === 'ArrowLeft' ? (at + modes.length - 1) % modes.length : -1
    if (to < 0) return
    event.preventDefault(); setPicked(modes[to]); (event.currentTarget.children[to] as HTMLElement | undefined)?.focus()
  }}>{modes.map(name =>
    <button type="button" key={name} role="tab" aria-selected={name === mode} tabIndex={name === mode ? 0 : -1} className={cx(name === mode && 'on')} onClick={() => setPicked(name)}>{name}</button>)}</span>
  const line = said ? said : empty ? 'Sample screens drawn with Declar’s own tokens' : 'Sample screens drawn only with your tokens' + (modes.length === 2 && !compact ? ' · ' + andList(modes) : modes.length > 2 ? ' · ' + modes.length + ' modes' : '')
  const tk = (role: ColorRole) => {
    const key = roles.colors[role]
    if (!key) return <span data-x="df">{role === 'on' && roles.colors.primary ? 'Picked for contrast' : own}</span>
    const hex = value(role)
    return <span data-x="tk"><i style={{ '--l': hex, '--d': hex } as CSSProperties} />{key}</span>
  }
  const color: Area = 'color'
  return <>
    {compact
      ? <div className="d-ph"><div className="row"><h1>Preview</h1>{pick}</div><p>{line}</p>{tabs && <div data-mtw=""><span data-mt="">{tabs}</span></div>}</div>
      : <PageHead title="Preview" line={line} acts={tabs ? <span data-mt="">{tabs}</span> : pick} />}
    <div className="body"><div data-pv="">
      {empty && <div data-note=""><span>No tokens yet, so the samples use Declar’s own colors, type and spacing. Add yours and they take over.</span><a className="d-btn" href={href({ page: 'project', id, area: color })}>Go to Color</a></div>}
      {onlyColor && <div data-note=""><span>Only Color has tokens, so text, lines, corners and gaps use Declar’s own until you add them.</span></div>}
      {/* Cards the same color as the page in this mode take the Lines token as a 1px outline (14:50, sc-preview-flat) */}
      <div data-st="" data-flat={colors.panel.toLowerCase() === colors.canvas.toLowerCase() ? '' : undefined} style={vars}><Samples phone={compact} lead={!!said} /></div>
      {!empty && <div><div data-cap="">What it uses<small>{used.size} of your tokens</small></div><div data-uses="">
        {rows.map(([label, list]) => <div key={label}><span>{label}</span><span>{list.map((role, i) => <Fragment key={role}>{i > 0 && ' · '}{tk(role)}</Fragment>)}</span></div>)}
        <div><span>Font</span><span>{roles.font ?? <span data-x="df">{own}</span>}</span></div>
        <div><span>Corners</span><span>{roles.corners ? slotNames(roles.corners) : <span data-x="df">{own}</span>}</span></div>
        <div><span>Gaps</span><span>{roles.gaps ? slotNames(roles.gaps) : <span data-x="df">{own}</span>}</span></div>
      </div></div>}
    </div></div>
  </>
}
