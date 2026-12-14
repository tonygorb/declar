// A token's value as a person reads it in a list of rows, the way sc-library-replaces draws it (coordinator, 14 Dec 02:07):
// a color as its swatch, a text style as Aa in the style with "400 · 14/20 · Segoe UI", a shadow or gradient as a tile, the rest
// as a number. Never raw composite text.
import { cssValue, resolveToken, type System, type Token } from './system.ts'

export type Preview = { kind: 'color' | 'gradient' | 'shadow' | 'type' | 'plain'; text: string; css?: string; family?: string; weight?: number }

const firstFamily = (stack: string) => stack.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
const num = (n: number) => String(Math.round(n * 100) / 100)
const px = (value: unknown) => value && typeof value === 'object' && 'value' in value
  ? Number((value as { value: number }).value) * ((value as { unit?: string }).unit === 'rem' ? 16 : 1) : typeof value === 'number' ? value : NaN
const duration = (value: unknown) => value && typeof value === 'object' && 'value' in value
  ? num(Number((value as { value: number }).value)) + ((value as { unit?: string }).unit ?? 'ms') : String(value ?? '')

export function previewOf(tokens: System['tokens'], id: string, mode?: string): Preview {
  let token: Token
  try { token = resolveToken(tokens, id, mode) } catch { return { kind: 'plain', text: '' } }
  // A part that is itself a reference ({fontSize.300}) reads as the value it points at
  const part = (value: unknown): unknown => {
    if (typeof value !== 'string' || !/^\{[^}]+\}$/.test(value)) return value
    try { return resolveToken(tokens, value.slice(1, -1), mode).value } catch { return undefined }
  }
  const plain = () => { try { return cssValue(token) } catch { return '' } }
  if (token.type === 'color') return { kind: 'color', css: plain(), text: plain() }
  if (token.type === 'shadow') return { kind: 'shadow', css: plain(), text: '' }
  if (token.type === 'gradient') return { kind: 'gradient', css: plain(), text: '' }
  if (token.type === 'typography' || token.type === 'fontFamily') {
    const value = (token.type === 'typography' ? token.value : { fontFamily: token.value }) as Record<string, unknown>
    const family = [part(value.fontFamily)].flat().filter(Boolean).map(String).join(', ')
    const size = px(part(value.fontSize)), weight = part(value.fontWeight)
    const lineValue = part(value.lineHeight), line = px(lineValue)
    // A unitless line height is a multiple of the size: 1.43 at 14 reads 20
    const lineText = Number.isFinite(line) ? num(typeof lineValue === 'number' && line < 4 && Number.isFinite(size) ? Math.round(line * size) : line) : ''
    const text = token.type === 'fontFamily' ? firstFamily(family)
      : [weight != null ? String(weight) : '', Number.isFinite(size) ? num(size) + (lineText ? '/' + lineText : '') : '', family ? firstFamily(family) : ''].filter(Boolean).join(' · ')
    return { kind: 'type', text, family, ...(typeof weight === 'number' ? { weight } : {}) }
  }
  const value = token.value as unknown
  if (token.type === 'border' && value && typeof value === 'object') { const width = px(part((value as { width?: unknown }).width)); return { kind: 'plain', text: Number.isFinite(width) ? num(width) : '' } }
  if (token.type === 'transition' && value && typeof value === 'object') return { kind: 'plain', text: duration(part((value as { duration?: unknown }).duration)) }
  if (token.type === 'cubicBezier' && Array.isArray(value)) return { kind: 'plain', text: value.map(n => num(Number(n))).join(', ') }
  return { kind: 'plain', text: plain() }
}

/** A value kept as written (system.unread), read for a row (recheck 7bdfd29, 3): an alias follows its chain through the
 *  system's tokens and kept values to what it lands on ("20px", then "· points to base.size.20" beside it), and a shadow kept
 *  as written (Primer's layers with their own alpha) becomes the tile's CSS, its colors resolved the same way. */
export function keptPreview(system: Pick<System, 'tokens' | 'unread'>, id: string): Preview & { alias?: string } {
  const unread = (system.unread ?? {}) as Record<string, { type?: unknown; value?: unknown } | undefined>
  const ref = (value: unknown) => typeof value === 'string' && /^\{[^}]+\}$/.test(value) ? value.slice(1, -1) : undefined
  // The value an id lands on: a Declar token's preview, or a kept raw value
  const land = (start: string): { token?: string; raw?: unknown } => {
    let at = start
    for (let i = 0; i < 12; i++) {
      if (Object.hasOwn(system.tokens, at)) return { token: at }
      const next = ref(unread[at]?.value)
      if (!next) return { raw: unread[at]?.value }
      at = next
    }
    return {}
  }
  const color = (value: unknown, alpha: unknown) => {
    const to = ref(value), found = to ? land(to) : { raw: value }
    const css = found.token ? previewOf(system.tokens, found.token).css : typeof found.raw === 'string' ? found.raw : ''
    return css && typeof alpha === 'number' && alpha < 1 ? `color-mix(in srgb, ${css} ${Math.round(alpha * 1000) / 10}%, transparent)` : css
  }
  const entry = system.tokens[id] ?? unread[id]
  if (Object.hasOwn(system.tokens, id)) return previewOf(system.tokens, id)
  if (entry?.type === 'shadow' && entry.value) {
    const layers = [entry.value].flat() as Record<string, unknown>[]
    const css = layers.map(l => [l.inset ? 'inset' : '', l.offsetX ?? 0, l.offsetY ?? 0, l.blur ?? 0, l.spread ?? 0, color(l.color, l.alpha)].filter(v => v !== '').join(' ')).join(', ')
    return { kind: 'shadow', css: css.includes('undefined') ? '' : css, text: '' }
  }
  const alias = ref(entry?.value)
  const found = alias ? land(alias) : { raw: entry?.value }
  if (found.token) { const view = previewOf(system.tokens, found.token); return alias ? { ...view, alias } : view }
  return { kind: 'plain', text: typeof found.raw === 'string' || typeof found.raw === 'number' ? String(found.raw) : '', ...(alias ? { alias } : {}) }
}
