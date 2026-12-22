import { z } from 'zod'

// Token values as the Design Tokens Format Module 2025.10 defines them.
// https://www.designtokens.org/tr/2025.10/format/ and /color/

export const alias = z.string().regex(/^\{[a-zA-Z0-9_.-]+\}$/)
export const isAlias = (value: unknown): value is string => typeof value === 'string' && alias.safeParse(value).success
const orRef = <T extends z.ZodType>(schema: T) => z.union([alias, schema])

export const colorSpaces = ['srgb', 'srgb-linear', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50'] as const
// How a fixed-length list is told to an agent: one item schema, not a list of them. Codex can't read the list and drops the whole
// tool without a word, so it never saw propose_change (codex-cli 0.174.0). Every value is still checked item by item here.
const oneItem = (items: Record<string, unknown>) => ({ items })
const component = z.union([z.number(), z.literal('none')])
export const color = z.object({
  colorSpace: z.enum(colorSpaces),
  components: z.tuple([component, component, component]).meta(oneItem({ anyOf: [{ type: 'number' }, { type: 'string', const: 'none' }] })),
  alpha: z.number().min(0).max(1).optional(),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
}).refine(value => value.colorSpace !== 'srgb' || value.components.every(part => part === 'none' || (part >= 0 && part <= 1)), 'sRGB components run from 0 to 1.')
export const dimension = z.object({ value: z.number(), unit: z.enum(['px', 'rem']) })
export const duration = z.object({ value: z.number().min(0), unit: z.enum(['ms', 's']) })
const family = z.string().min(1).max(120)
export const fontFamily = z.union([family, z.array(family).min(1).max(12)])
export const fontWeightNames = ['thin', 'hairline', 'extra-light', 'ultra-light', 'light', 'normal', 'regular', 'book', 'medium', 'semi-bold', 'demi-bold', 'bold', 'extra-bold', 'ultra-bold', 'black', 'heavy', 'extra-black', 'ultra-black'] as const
export const fontWeight = z.union([z.number().min(1).max(1000), z.enum(fontWeightNames)])
export const cubicBezier = z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()]).meta(oneItem({ type: 'number' }))
export const strokeStyle = z.union([
  z.enum(['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'outset', 'inset']),
  z.object({ dashArray: z.array(orRef(dimension)).min(1), lineCap: z.enum(['round', 'butt', 'square']) })
])
const shadowLayer = z.object({ color: orRef(color), offsetX: orRef(dimension), offsetY: orRef(dimension), blur: orRef(dimension), spread: orRef(dimension), inset: z.boolean().optional() })

// The value schema of each type, without the top-level alias (a whole token may also be an alias).
export const valueSchemas = {
  color,
  dimension,
  fontFamily,
  fontWeight,
  duration,
  cubicBezier,
  number: z.number(),
  strokeStyle,
  border: z.object({ color: orRef(color), width: orRef(dimension), style: orRef(strokeStyle) }),
  transition: z.object({ duration: orRef(duration), delay: orRef(duration), timingFunction: orRef(cubicBezier) }),
  shadow: z.union([shadowLayer, z.array(orRef(shadowLayer)).min(1)]),
  gradient: z.array(z.object({ color: orRef(color), position: orRef(z.number().min(0).max(1)) })).min(1),
  typography: z.object({ fontFamily: orRef(fontFamily), fontSize: orRef(dimension), fontWeight: orRef(fontWeight), letterSpacing: orRef(dimension), lineHeight: orRef(z.number()) })
} as const

export type TokenType = keyof typeof valueSchemas
export const tokenTypes = Object.keys(valueSchemas) as TokenType[]
export type TokenValue<T extends TokenType = TokenType> = z.infer<(typeof valueSchemas)[T]> | string

/** Every {reference} inside a value, in order. A whole-token alias is one reference. */
export function referencesIn(value: unknown): string[] {
  if (isAlias(value)) return [value.slice(1, -1)]
  if (Array.isArray(value)) return value.flatMap(referencesIn)
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(referencesIn)
  return []
}

const round = (value: number, digits = 4) => Number(value.toFixed(digits))

export function colorText(value: z.infer<typeof color>) {
  if (value.colorSpace === 'srgb' && value.components.every(part => part !== 'none')) {
    const channels = [...value.components as number[], ...(value.alpha !== undefined && value.alpha !== 1 ? [value.alpha] : [])]
    return '#' + channels.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')
  }
  const parts = value.components.map(part => part === 'none' ? 'none' : String(round(part)))
  const alphaText = value.alpha !== undefined && value.alpha !== 1 ? ' / ' + round(value.alpha) : ''
  if (['hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch'].includes(value.colorSpace)) return value.colorSpace + '(' + parts.join(' ') + alphaText + ')'
  return 'color(' + value.colorSpace + ' ' + parts.join(' ') + alphaText + ')'
}

const unitText = (value: { value: number; unit: string }) => round(value.value) + value.unit
export const weightNumbers: Record<string, number> = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 }
const genericFonts = new Set(['serif', 'sans-serif', 'monospace', 'system-ui', 'cursive', 'fantasy', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong'])
/** A font stack written as one string (Primer's fontStack.monospace: "ui-monospace, SFMono-Regular, SF Mono, …") is a CSS list:
 *  each family stays as written when CSS reads it unquoted (one whole quoted string, a generic, or plain identifiers: SF Mono) and is
 *  quoted only when CSS needs it, as Primer's published CSS writes it (dist/css/functional/typography/typography.css). */
const fontList = (stack: string) => (stack.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,]+/g) ?? []).map(part => part.trim()).filter(Boolean)
  .map(font => /^"(?:[^"\\\x00-\x1f\x7f]|\\[^\x00-\x1f\x7f])*"$|^'(?:[^'\\\x00-\x1f\x7f]|\\[^\x00-\x1f\x7f])*'$/.test(font) || genericFonts.has(font) || font.split(' ').every(word => /^-?[A-Za-z_][\w-]*$/.test(word) && !genericFonts.has(word) && !/^(inherit|initial|unset|default|revert)$/i.test(word)) ? font : quoteFont(font.replace(/^["']|["']$/g, ''))).join(', ')
const quoteFont = (font: string) => genericFonts.has(font) ? font : '"' + font.replace(/["\\\x00-\x1f\x7f]/g, character => '\\' + character.charCodeAt(0).toString(16) + ' ') + '"'

/**
 * Writes a value as text. `ref` decides how a {reference} is written: as CSS var() for stylesheets,
 * or kept as {reference} for display. `css` quotes font names for stylesheets.
 */
export function valueText(type: TokenType, value: unknown, ref: (key: string) => string, css = false): string {
  if (isAlias(value)) return ref(value.slice(1, -1))
  const part = (subType: TokenType, sub: unknown) => valueText(subType, sub, ref, css)
  switch (type) {
    case 'color': return colorText(value as z.infer<typeof color>)
    case 'dimension': case 'duration': return unitText(value as { value: number; unit: string })
    case 'number': return String(value)
    case 'fontFamily': return css && typeof value === 'string' && value.includes(',') ? fontList(value) : [value as string | string[]].flat().map(font => css ? quoteFont(font) : font).join(', ')
    case 'fontWeight': return typeof value === 'number' ? String(value) : css ? String(weightNumbers[value as string]) : String(value)
    case 'cubicBezier': return 'cubic-bezier(' + (value as number[]).map(n => round(n)).join(', ') + ')'
    case 'strokeStyle': return typeof value === 'string' ? value : 'dashed'
    case 'border': {
      const border = value as Record<string, unknown>
      return [part('dimension', border.width), part('strokeStyle', border.style), part('color', border.color)].join(' ')
    }
    case 'transition': {
      const transition = value as Record<string, unknown>
      return [part('duration', transition.duration), part('cubicBezier', transition.timingFunction), part('duration', transition.delay)].join(' ')
    }
    case 'shadow': return [value].flat().map(layer => {
      if (isAlias(layer)) return ref(layer.slice(1, -1))
      const shadow = layer as Record<string, unknown>
      return [shadow.inset ? 'inset' : '', part('dimension', shadow.offsetX), part('dimension', shadow.offsetY), part('dimension', shadow.blur), part('dimension', shadow.spread), part('color', shadow.color)].filter(Boolean).join(' ')
    }).join(', ')
    case 'gradient': return (value as { color: unknown; position: unknown }[]).map(stop => part('color', stop.color) + ' ' + (isAlias(stop.position) ? ref(stop.position.slice(1, -1)) : round((stop.position as number) * 100, 2) + '%')).join(', ')
    case 'typography': {
      const type = value as Record<string, unknown>
      // CSS font shorthand: weight size/line-height family. Letter spacing has its own variable.
      return part('fontWeight', type.fontWeight) + ' ' + part('dimension', type.fontSize) + '/' + part('number', type.lineHeight) + ' ' + part('fontFamily', type.fontFamily)
    }
  }
}

/** Extra CSS variables a composite token writes beside its own, as [suffix, type, part]. */
export const typographyParts = [['font-family', 'fontFamily', 'fontFamily'], ['font-size', 'dimension', 'fontSize'], ['font-weight', 'fontWeight', 'fontWeight'], ['letter-spacing', 'dimension', 'letterSpacing'], ['line-height', 'number', 'lineHeight']] as const
