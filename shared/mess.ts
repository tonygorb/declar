// D124 (clean up an app): the colors typed out in the code (a hex, rgb(), hsl() or oklch() literal), counted with file and line,
// for the report after an import. Declar only counts them; which are content is the person's own agent's call (D119).

export type Source = { path: string; text: string }
export type Place = { file: string; line: number }
export type Literal = Place & { value: string }

const code = /\.(tsx|jsx|ts|js|css|scss)$/
const colorLiteral = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/g
const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length
export const literalsIn = (text: string) => text.match(colorLiteral) ?? []

export function typedColors(sources: Source[], skip: (path: string) => boolean = () => false): Literal[] {
  const out: Literal[] = []
  for (const { path, text } of sources) {
    if (!code.test(path) || skip(path)) continue
    // A CSS custom property's own declaration is a token, not a literal written by hand
    const body = /\.s?css$/.test(path) ? text.replace(/^\s*--[\w-]+\s*:[^;]*;/gm, m => m.replace(/[^\n]/g, ' ')) : text
    for (const m of body.matchAll(colorLiteral)) out.push({ value: m[0], file: path, line: lineAt(text, m.index!) })
  }
  return out
}
