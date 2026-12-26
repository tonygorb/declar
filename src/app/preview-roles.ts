// Preview's role rule (design questions 17 Dec 13:10): which of a project's tokens fills each part of the sample screens.
// shadcn/ui's theme variable names are tried first, then common DTCG and Primer paths; a role with no match uses Declar's own
// token. No color math except On primary.
import { modesOf, resolveToken, type Proposal, type System, type Token } from '../../shared/system.ts'
import { toRgba, contrastRatio, roleOf } from '../../shared/contrast.ts'
import { looksOf, type Look } from '../../shared/changes.ts'
import { readValue } from '../../shared/css-tokens.ts'
import { valueText } from '../../shared/tokens.ts'
import { isCorner, tokensIn } from './model.ts'
import { declarSystem } from '../../shared/declar-system.ts'

export type ColorRole = 'canvas' | 'panel' | 'quiet' | 'hover' | 'ink' | 'muted' | 'line' | 'primary' | 'on' | 'soft' | 'atext' | 'ok' | 'bad'
const patterns: [ColorRole, string[]][] = [
  // 14:50 appends ink.secondary, line.default, feedback.error and status.error (a Declar-made system maps fully)
  ['canvas', ['background', 'background.default', 'bg.default', 'surface.canvas', 'surface.default', 'surface.page', 'canvas']],
  ['panel', ['card', 'surface.panel', 'surface.card', 'surface.raised', 'background.surface', 'bg.surface', 'panel']],
  ['quiet', ['muted', 'surface.quiet', 'surface.subtle', 'surface.sunken', 'background.subtle', 'bg.subtle', 'bg.muted', 'secondary']],
  ['hover', ['accent', 'surface.hover', 'background.hover', 'bg.hover', 'hover']],
  ['ink', ['foreground', 'ink.primary', 'text.primary', 'fg.default', 'text.default', 'ink', 'text', 'fg']],
  ['muted', ['muted.foreground', 'ink.muted', 'text.secondary', 'text.muted', 'fg.muted', 'fg.secondary', 'text.subtle', 'ink.secondary']],
  ['line', ['border', 'line.subtle', 'border.default', 'line', 'divider', 'line.default']],
  ['primary', ['primary', 'action.primary', 'brand.primary', 'button.primary', 'accent.emphasis', 'primary.fill']],
  ['on', ['primary.foreground', 'action.on.primary', 'on.primary', 'fg.on.emphasis', 'text.on.primary']],
  ['soft', ['action.soft', 'primary.subtle', 'accent.subtle', 'selected']],
  ['atext', ['action.text', 'primary.text', 'accent.fg', 'link']],
  ['ok', ['success', 'feedback.success', 'status.success', 'positive']],
  ['bad', ['destructive', 'feedback.danger', 'danger', 'error', 'status.danger', 'negative', 'feedback.error', 'status.error']]
]
/** Declar's own token for a role the system lacks (sc-preview-empty) */
export const declarDefault: Record<ColorRole | 'font' | 'r1' | 'r2', string> = {
  canvas: 'var(--window)', panel: 'var(--object)', quiet: 'var(--window)', hover: 'var(--hover)', ink: 'var(--ink)', muted: 'var(--ink-2)', line: 'var(--line)',
  primary: 'var(--ink)', on: 'var(--page)', soft: 'var(--hover)', atext: 'var(--ink)', ok: 'var(--positive)', bad: 'var(--danger)', font: 'var(--sans)', r1: 'var(--radius-8)', r2: 'var(--radius-12)'
}
export const gapSlots = [4, 8, 12, 16, 24], cornerSlots = [8, 12]

/** A path as words: lowercase, camelCase split, . - _ / one separator (primary-foreground = primary.foreground) */
export const pathWords = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1.$2').toLowerCase().split(/[.\-_/]+/).filter(Boolean)
/** A one-word pattern matches only a top-level token or one directly under color/colors; a longer one matches the path's end */
export function matchesPattern(key: string, pattern: string) {
  const words = pathWords(key), want = pattern.split('.')
  if (want.length === 1) return (words.length === 1 && words[0] === want[0]) || (words.length === 2 && (words[0] === 'color' || words[0] === 'colors') && words[1] === want[0])
  return words.length >= want.length && want.every((word, i) => words[words.length - want.length + i] === word)
}
/** The first pattern that matches anything wins; among its matches, the first in the system file */
function pick(keys: string[], list: string[]) {
  for (const pattern of list) { const hit = keys.find(key => matchesPattern(key, pattern)); if (hit) return hit }
  return undefined
}
const pxOf = (system: System, key: string) => {
  let value: { value?: number; unit?: string } | undefined
  try { value = resolveToken(system.tokens, key).value as typeof value } catch { return undefined }
  if (!value || typeof value.value !== 'number') return undefined
  return value.unit === 'rem' || value.unit === 'em' ? value.value * 16 : value.value
}
/** Each slot takes the token whose px is nearest; a tie goes to the smaller value, then file order; one token may fill two slots */
function nearest(system: System, entries: [string, Token][], slots: number[]) {
  const sized = entries.map(([key]) => ({ key, px: pxOf(system, key) })).filter((item): item is { key: string; px: number } => item.px !== undefined)
  if (!sized.length) return undefined
  return slots.map(slot => sized.reduce((best, item) => {
    const d = Math.abs(item.px - slot), b = Math.abs(best.px - slot)
    return d < b || (d === b && item.px < best.px) ? item : best
  }).key)
}

export type Roles = {
  colors: Partial<Record<ColorRole, string>>
  font?: string
  corners?: string[]
  gaps?: string[]
}
export function previewRoles(system: System): Roles {
  const keys = Object.keys(system.tokens)
  const colorKeys = keys.filter(key => system.tokens[key].type === 'color')
  const colors: Roles['colors'] = {}
  for (const [role, list] of patterns) { const hit = pick(colorKeys, list); if (hit) colors[role] = hit }
  const families = keys.filter(key => system.tokens[key].type === 'fontFamily')
  const font = families.find(key => pathWords(key).some(word => ['sans', 'body', 'ui', 'base', 'default', 'text'].includes(word))) ?? families[0]
  const corners = nearest(system, tokensIn(system, 'radius').filter(([key, token]) => token.type === 'dimension' && isCorner(key)), cornerSlots)
  const gaps = nearest(system, tokensIn(system, 'spacing').filter(([, token]) => token.type === 'dimension'), gapSlots)
  return { colors, font, corners, gaps }
}

/** A color token's value in a mode as hex */
export const hexIn = (system: System, key: string, mode?: string) => {
  try { return valueText('color', resolveToken(system.tokens, key, mode).value, () => '', true).toUpperCase() } catch { return '' }
}
/** On primary with no token: white or black, whichever has the higher WCAG 2 contrast with that mode's Primary */
export function onFor(system: System, primary: string, mode?: string) {
  const rgba = toRgba(resolveToken(system.tokens, primary, mode).value as never)
  if (!rgba) return '#FFFFFF'
  return contrastRatio([1, 1, 1, 1], rgba) >= contrastRatio([0, 0, 0, 1], rgba) ? '#FFFFFF' : '#000000'
}

/** The mode Preview opens in (rule 6): Declar's appearance where the modes name light and dark, else the system's first */
export function lightDark(system: System) {
  const modes = modesOf(system)
  const find = (word: string) => modes.find(mode => mode.toLowerCase() === word) ?? modes.find(mode => mode.toLowerCase().includes(word))
  const light = find('light'), dark = find('dark')
  return light && dark ? { light, dark } : undefined
}

/** A slot's value in px, for --p-r* and --p-s* */
export const slotPx = (system: System, key: string) => (pxOf(system, key) ?? 0) + 'px'
/** A font family token as a CSS font stack, Declar's sans behind it */
export function fontCss(system: System, key: string) {
  try { return valueText('fontFamily', resolveToken(system.tokens, key).value, () => '', true) + ', var(--sans)' } catch { return 'var(--sans)' }
}

/** Declar's own token behind each role's default (sc-preview-empty: --window, --object, --ink...) */
const ownKey: Record<ColorRole, string> = { canvas: 'window', panel: 'object', quiet: 'window', hover: 'hover', ink: 'ink', muted: 'ink.2', line: 'line',
  primary: 'ink', on: 'page', soft: 'hover', atext: 'ink', ok: 'positive', bad: 'danger' }
export const colorRoles = Object.keys(ownKey) as ColorRole[]
/** Every role's color in a mode. A role with no token takes Declar's own value in the matching appearance (dark or light), so
 *  the samples never mix the shown mode's tokens with the other appearance's defaults (17 Dec 16:16: Light was broken
 *  while Declar was in Dark). On primary with no token: white or black by contrast with Primary. */
export function previewColors(system: System, roles: Roles, mode: string | undefined, dark: boolean): Record<ColorRole, string> {
  const own = dark ? 'Dark' : 'Light'
  const out = {} as Record<ColorRole, string>
  for (const role of colorRoles) {
    const key = roles.colors[role]
    out[role] = (key && hexIn(system, key, mode)) || hexIn(declarSystem, ownKey[role], own)
  }
  if (!roles.colors.on && roles.colors.primary) out.on = onFor(system, roles.colors.primary, mode)
  return out
}

/** The stage's --p-* values: the system's own token for each part, in one mode */
export function stageVars(system: System, roles: Roles, colors: Record<ColorRole, string>) {
  const vars: Record<string, string> = {}
  for (const role of colorRoles) vars['--p-' + role] = colors[role]
  vars['--p-font'] = roles.font ? fontCss(system, roles.font) : declarDefault.font
  cornerSlots.forEach((_, i) => { vars['--p-r' + (i + 1)] = roles.corners ? slotPx(system, roles.corners[i]) : declarDefault[i ? 'r2' : 'r1'] })
  gapSlots.forEach((slot, i) => { vars['--p-s' + (i + 1)] = roles.gaps ? slotPx(system, roles.gaps[i]) : slot + 'px' })
  return vars
}

// ---------- Now and After: the sign-in screen Preview draws, before and after a change (sc-change-color)
const lookRole: Partial<Record<ColorRole, keyof Look>> = { canvas: 'page', panel: 'card', ink: 'ink', muted: 'muted', line: 'border', primary: 'primary', on: 'onPrimary' }
/** The --p-* values the sign-in screen reads: only a change in one of these can be seen on it */
const onScreen = ['canvas', 'panel', 'ink', 'muted', 'line', 'primary', 'on', 'atext', 'font', 'r1', 'r2', 's2', 's3', 's4', 's5']
const textOn = (css: string) => {
  const read = readValue(css), rgba = !('issue' in read) && read.type === 'color' ? toRgba(read.value as never) : undefined
  return !rgba || contrastRatio([1, 1, 1, 1], rgba) >= contrastRatio([0, 0, 0, 1], rgba) ? '#FFFFFF' : '#000000'
}
export type Screens = { now: Record<string, string>; after: Record<string, string>; mode?: string }
/** The two screens of a change, or undefined when it moves nothing they show. The mode is the one Declar is in when the change
 *  moves it, else the first mode that moves. */
export function screensOf(system: System, proposal: Pick<Proposal, 'changes' | 'before' | 'origin' | 'writeBack'>, { applied = false, appearance = 'light', reverted, always = false }: {
  applied?: boolean; appearance?: 'light' | 'dark'; /** The change a revert undoes */ reverted?: Proposal['origin']; /** Drawn even while nothing it paints moves yet */ always?: boolean } = {}): Screens | undefined {
  // A token that goes because nothing uses it takes nothing off a page (sc-fix-unused): it isn't a difference to look at
  const gone = (change: Proposal['changes'][number]) => change.kind === 'token' && change.value === null
  if (!always && !reverted && proposal.changes.some(gone) && (proposal.origin?.kind === 'check' || proposal.changes.every(gone))) {
    const keep = proposal.changes.map((change, i) => gone(change) ? -1 : i).filter(i => i >= 0)
    proposal = { ...proposal, changes: keep.map(i => proposal.changes[i]), before: keep.map(i => proposal.before[i]) }
  }
  const tokens = proposal.changes.flatMap((change, i) => change.kind === 'token' ? [[change.id, (change.value ?? proposal.before[i]) as Token | null] as const] : [])
  // One token of the system alone: a focus ring, a text color and a text style keep their close-up, with its contrast or its size
  const one = tokens.length === 1 && !proposal.writeBack?.length ? tokens[0] : undefined
  if (!always && (!tokens.length || (one?.[1] && (one[1].type === 'typography' || ['ring', 'text'].includes(roleOf(one[0], one[1]) ?? ''))))) return undefined
  const looks = looksOf(system, proposal, applied, reverted)
  if (!looks) return undefined
  const sides = [looks.before, looks.after].map(side => ({ system: side, roles: previewRoles(side) }))
  const draw = (mode?: string): Screens | undefined => {
    const pair = lightDark(system), dark = pair ? mode === pair.dark : appearance === 'dark'
    const look = looks.look(mode), both = [look.now, look.after]
    const colors = sides.map(side => previewColors(side.system, side.roles, mode, dark))
    for (const role of colorRoles) {
      const name = lookRole[role]
      if (!name || !both[0][name] || !both[1][name]) continue
      const held = sides.every(side => side.roles.colors[role]), still = colors[0][role] === colors[1][role]
      // A card that is only the page's color again, and quiet text that is only the text's, moved with nothing of their own
      const own = !(name === 'card' && both.every(l => l.card === l.page)) && !(name === 'muted' && both.every(l => l.muted === l.ink))
      // Preview's own token, else the one the change moves for that part (brand drawn as the button, a color the classes held)
      if (held && !(still && !one && own && both[0][name] !== both[1][name])) continue
      both.forEach((l, i) => { colors[i][role] = String(l[name]) })
      if (role === 'primary') both.forEach((l, i) => { colors[i].on = l.onPrimary ?? textOn(l.primary!) })
    }
    // Nothing to draw a page from: the undo of the change that brought the system in
    if (sides.some((side, i) => !(side.roles.colors.canvas || both[i].page) || !(side.roles.colors.ink || both[i].ink))) return undefined
    const [now, after] = sides.map((side, i) => stageVars(side.system, side.roles, colors[i]))
    return { now, after, mode }
  }
  const modes = modesOf(system), follow = lightDark(system)?.[appearance] ?? modes[0]
  const moves = (s?: Screens) => !!s && onScreen.some(key => s.now['--p-' + key].toLowerCase() !== s.after['--p-' + key].toLowerCase())
  for (const mode of [follow, ...modes.filter(m => m !== follow)]) { const s = draw(mode); if (moves(s)) return s }
  return always ? draw(follow) : undefined
}
