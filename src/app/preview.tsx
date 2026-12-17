// Preview (sc-preview, -tablet, -few, -empty, sc-phone-preview; build questions 17 Dec 10:15 to 13:10): one canvas of sample
// parts drawn only with the project's tokens, through --p-* variables set on the stage. Which token fills each part is the
// role rule in preview-roles.ts; a role with no token uses Declar's own, so it follows Declar's appearance.
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { modesOf, type System } from '../../shared/system.ts'
import { href, type Area } from './route.ts'
import { PageHead, cx } from './shell.tsx'
import { colorRoles, cornerSlots, declarDefault, fontCss, gapSlots, hexIn, lightDark, previewColors, previewRoles, slotPx, type ColorRole } from './preview-roles.ts'
import './preview.css'

// The sample parts, copied from the frames (sc-preview, sc-phone-preview: Declar’s own parts and copy)
const Weekly = <><div data-x="c"><h4>Weekly active people</h4><div data-x="big">2,418</div><div data-x="dl">+8.2%<small>vs last week</small></div><svg data-x="ch" viewBox="0 0 280 56" preserveAspectRatio="none"><path d="M0 46 L35 40 L70 43 L105 30 L140 33 L175 22 L210 26 L245 14 L280 10 L280 56 L0 56 Z" fill="var(--p-soft)"/><path d="M0 46 L35 40 L70 43 L105 30 L140 33 L175 22 L210 26 L245 14 L280 10" fill="none" stroke="var(--p-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/></svg></div></>
const Signin = <><div data-x="c"><h4>Sign in to Harbor</h4><p>Use the email you signed up with.</p><div data-x="fg"><div><span data-x="lb">Email</span><div data-x="in">lena@harbor.app</div></div><div><span data-x="lb">Password</span><div data-x="in f">••••••••••</div></div><label data-x="ck"><span data-x="cb on">✓</span>Remember me on this device</label><span data-x="b p full">Sign in</span><span data-x="lk" style={{ textAlign: 'center' }}>Forgot password?</span></div></div></>
const Storage = <><div data-x="c"><div data-x="hd"><div><h4>Storage</h4><p>68.4 of 100 GB used</p></div><span data-x="b sm">Upgrade</span></div><div data-x="bar"><i style={{ width: '41%', background: 'var(--p-primary)' }}></i><i style={{ width: '19%', background: 'var(--p-atext)', opacity: '.55' }}></i><i style={{ width: '8.4%', background: 'var(--p-muted)', opacity: '.5' }}></i></div><div data-x="lg"><div><i style={{ background: 'var(--p-primary)' }}></i>Photos<small>41.0 GB</small></div><div><i style={{ background: 'var(--p-atext)', opacity: '.55' }}></i>Documents<small>19.0 GB</small></div><div><i style={{ background: 'var(--p-muted)', opacity: '.5' }}></i>Other<small>8.4 GB</small></div></div></div></>
const People = <><div data-x="c"><div data-x="hd"><div><h4>People</h4><p>4 of 5 seats used</p></div><span data-x="b p sm">Invite</span></div><div style={{ marginTop: 'var(--p-s4)' }}><div data-x="pr"><span data-x="av">LP</span><div><b>Lena Park</b><small>lena@harbor.app</small></div><span data-x="tag">Owner</span></div><div data-x="pr"><span data-x="av">TO</span><div><b>Tomás Ortiz</b><small>tomas@harbor.app</small></div><span data-x="tag">Admin</span></div><div data-x="pr"><span data-x="av">NB</span><div><b>Noor Bakr</b><small>noor@harbor.app</small></div><span data-x="tag">Member</span></div></div></div></>
const Alert = <><div data-x="al"><i></i><div><b>Changes saved</b><small>Your workspace name is now Harbor.</small></div></div></>
const Email = <><div data-x="c"><h4>Email me about</h4><div style={{ marginTop: 'var(--p-s3)' }}><div data-x="pr"><div><b>Comments</b><small>Replies on your files</small></div><span data-x="sw on"></span></div><div data-x="pr"><div><b>Weekly digest</b><small>Every Monday, 9 am</small></div><span data-x="sw on"></span></div><div data-x="pr"><div><b>Product updates</b><small>A few times a year</small></div><span data-x="sw"></span></div></div></div></>
const Delete = <><div data-x="c"><h4>Delete workspace</h4><p>Removes every file and member. This can’t be undone.</p><div data-x="row end" style={{ marginTop: 'var(--p-s4)' }}><span data-x="b d">Delete workspace</span></div></div></>
const Invoices = <><div data-x="c wide"><div data-x="hd"><div><h4>Invoices</h4><p>March · 4 invoices</p></div><span data-x="b sm">Export</span><span data-x="b p sm">New invoice</span></div><div data-x="tb"><div data-x="r h"><span data-x="cb"></span><span>Number</span><span>Customer</span><span>Status</span><span>Date</span><span>Amount</span></div><div data-x="r"><span data-x="cb"></span><span>INV-1048</span><span>Kai Nakamura</span><span><span data-x="bd on">Due</span></span><span data-x="m">Mar 28</span><span>$1,240.00</span></div><div data-x="r sel"><span data-x="cb on">✓</span><span>INV-1047</span><span>Studio Vela</span><span><span data-x="bd ok">Paid</span></span><span data-x="m">Mar 21</span><span>$860.00</span></div><div data-x="r"><span data-x="cb"></span><span>INV-1046</span><span>Odd Fellows Co.</span><span><span data-x="bd ok">Paid</span></span><span data-x="m">Mar 18</span><span>$2,315.50</span></div><div data-x="r"><span data-x="cb"></span><span>INV-1045</span><span>Mira Adler</span><span><span data-x="bd bad">Overdue</span></span><span data-x="m">Mar 02</span><span>$415.00</span></div></div><div data-x="tf"><span>1 selected</span><span data-x="b sm">Previous</span><span data-x="b sm">Next</span></div></div></>
/** Desktop and tablet: three columns of cards, the invoices across; a phone: one column, without storage and delete */
export const Samples = ({ phone }: { phone?: boolean }) => phone ? <>{Alert}{Weekly}{Signin}{People}{Email}{Invoices}</>
  : <><div data-x="col">{Weekly}{Signin}</div><div data-x="col">{Storage}{People}</div><div data-x="col">{Alert}{Email}{Delete}</div>{Invoices}</>

/** Declar's appearance, as the theme effect sets it on <html> */
function useAppearance() {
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

export function PreviewPage({ system, compact, id }: { system: System; compact: boolean; id: string }) {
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
  const vars: Record<string, string> = {}
  for (const role of colorRoles) vars['--p-' + role] = colors[role]
  vars['--p-font'] = roles.font ? fontCss(system, roles.font) : declarDefault.font
  cornerSlots.forEach((_, i) => { vars['--p-r' + (i + 1)] = roles.corners ? slotPx(system, roles.corners[i]) : declarDefault[i ? 'r2' : 'r1'] })
  gapSlots.forEach((slot, i) => { vars['--p-s' + (i + 1)] = roles.gaps ? slotPx(system, roles.gaps[i]) : slot + 'px' })
  const used = new Set([...Object.values(roles.colors), roles.font, ...(roles.corners ?? []), ...(roles.gaps ?? [])].filter(Boolean))
  // The few-tokens note says which areas fall back; it is drawn for a system whose only tokens are colors (sc-preview-few)
  const onlyColor = !empty && keys.every(key => system.tokens[key].type === 'color')
  const tabs = modes.length > 1 && !empty && <span className="d-tabs" role="tablist">{modes.map(name =>
    <button type="button" key={name} role="tab" aria-selected={name === mode} className={cx(name === mode && 'on')} onClick={() => setPicked(name)}>{name}</button>)}</span>
  const line = empty ? 'Sample screens drawn with Declar’s own tokens' : 'Sample screens drawn only with your tokens' + (modes.length > 1 && !compact ? ' · ' + andList(modes) : '')
  const tk = (role: ColorRole) => {
    const key = roles.colors[role]
    if (!key) return <span data-x="df">{role === 'on' && roles.colors.primary ? 'Picked for contrast' : own}</span>
    const hex = value(role)
    return <span data-x="tk"><i style={{ '--l': hex, '--d': hex } as CSSProperties} />{key}</span>
  }
  const color: Area = 'color'
  return <>
    {compact
      ? <div className="d-ph"><div className="row"><h1>Preview</h1></div><p>{line}</p>{tabs && <div data-mtw=""><span data-mt="">{tabs}</span></div>}</div>
      : <PageHead title="Preview" line={line} acts={tabs ? <span data-mt="">{tabs}</span> : undefined} />}
    <div className="body"><div data-pv="">
      {empty && <div data-note=""><span>No tokens yet, so the samples use Declar’s own colors, type and spacing. Add yours and they take over.</span><a className="d-btn" href={href({ page: 'project', id, area: color })}>Go to Color</a></div>}
      {onlyColor && <div data-note=""><span>Only Color has tokens, so text, lines, corners and gaps use Declar’s own until you add them.</span></div>}
      <div data-st="" style={vars as CSSProperties}><Samples phone={compact} /></div>
      {!empty && <div><div data-cap="">What it uses<small>{used.size} of your tokens</small></div><div data-uses="">
        {rows.map(([label, list]) => <div key={label}><span>{label}</span><span>{list.map((role, i) => <Fragment key={role}>{i > 0 && ' · '}{tk(role)}</Fragment>)}</span></div>)}
        <div><span>Font</span><span>{roles.font ?? <span data-x="df">{own}</span>}</span></div>
        <div><span>Corners</span><span>{roles.corners ? slotNames(roles.corners) : <span data-x="df">{own}</span>}</span></div>
        <div><span>Gaps</span><span>{roles.gaps ? slotNames(roles.gaps) : <span data-x="df">{own}</span>}</span></div>
      </div></div>}
    </div></div>
  </>
}
