// The color picker's math (sc-entry-edit-picker-custom): the color it starts from, and the hex its square, bars and fields write.
import { parseValue } from '../../shared/edits.ts'
import { hexOf, toRgb, type DtcgColor } from '../../shared/color.ts'
import { resolveToken, type System } from '../../shared/system.ts'

/** The color being edited, as hex and alpha, from the text of its field; a reference reads as the color it points to. Nothing for a
 *  color it can't convert, so that never reads as black */
export function pickerHex(system: Pick<System, 'tokens'>, text: string, mode?: string): string | undefined {
  try {
    const typed = parseValue('color', text), value = typeof typed === 'string' ? resolveToken(system.tokens, typed.slice(1, -1), mode).value : typed
    const rgb = toRgb(value as DtcgColor)
    return rgb && hexOf(rgb) + (rgb.a < 1 ? alphaHex(rgb.a) : '')
  } catch { return undefined }
}
const alphaHex = (a: number) => Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase()

/** Hex to hue (0-360), saturation, value and alpha (0-1) */
export function hsvOf(hex: string): [number, number, number, number] {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  const [r, g, b] = [n(1), n(3), n(5)], a = hex.length >= 9 ? n(7) : 1
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, max ? d / max : 0, max, a]
}
export function hexFrom(h: number, s: number, v: number, a: number) {
  const f = (k: number) => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)) }
  const two = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0').toUpperCase()
  return '#' + two(f(5)) + two(f(3)) + two(f(1)) + (a < 1 ? two(a) : '')
}
