// D124 (clean up an app): what is written by hand under a vibe-coded app, counted with file and line, so the health report and
// the one cleanup change can name every place. Declar only counts and lists; which literals are content and which copies are
// really one component is the person's own agent's call (D119). Design: research/cleanup-journey.md section 2, frames sc-clean-*.

export type Source = { path: string; text: string }
export type Place = { file: string; line: number }

/** A color typed out in code: a hex, rgb(), hsl() or oklch() literal */
export type Literal = Place & { value: string }
/** One look of a hand-built element: its tag and its class string, letter for letter, and every place it is written */
export type Look = { tag: string; className: string; places: Place[] }
export type Mess = {
  literals: Literal[]
  /** text-[Npx] sizes, by size: "11px" → places */
  textSizes: Map<string, Place[]>
  /** Uses of the app's own components, by name: Button → 192 */
  uses: Map<string, number>
  /** Hand-built buttons, anchors styled as buttons and inputs, by look */
  looks: Map<string, Look[]>
}

const code = /\.(tsx|jsx|ts|js|css|scss)$/
const markup = /\.(tsx|jsx)$/
const colorLiteral = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/g
const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length

/** The hand-built elements a cleanup can merge into the app's own components */
export const handTags = ['button', 'input', 'a'] as const

export function measureMess(sources: Source[], options: { skip?: (path: string) => boolean; components?: string[] } = {}): Mess {
  const literals: Literal[] = [], textSizes = new Map<string, Place[]>(), uses = new Map<string, number>(), looks = new Map<string, Look[]>()
  for (const { path, text } of sources) {
    if (!code.test(path) || options.skip?.(path)) continue
    // A CSS custom property's own declaration is a token, not a literal written by hand
    const body = /\.s?css$/.test(path) ? text.replace(/^\s*--[\w-]+\s*:[^;]*;/gm, m => m.replace(/[^\n]/g, ' ')) : text
    for (const m of body.matchAll(colorLiteral)) literals.push({ value: m[0], file: path, line: lineAt(text, m.index!) })
    for (const m of text.matchAll(/(?<![\w-])text-\[(\d+(?:\.\d+)?px)\]/g)) {
      const list = textSizes.get(m[1]) ?? []; list.push({ file: path, line: lineAt(text, m.index!) }); textSizes.set(m[1], list)
    }
    if (!markup.test(path)) continue
    for (const name of options.components ?? []) uses.set(name, (uses.get(name) ?? 0) + [...text.matchAll(new RegExp('<' + name + '[\\s>/]', 'g'))].length)
    for (const tag of handTags) {
      for (const open of text.matchAll(new RegExp('<' + tag + '(?=[\\s>/])', 'g'))) {
        // The opening tag's attributes up to its own >, past any => or > inside {…}
        let depth = 0, end = open.index! + open[0].length
        for (; end < text.length; end++) { const ch = text[end]; if (ch === '{') depth++; else if (ch === '}') depth--; else if (ch === '>' && !depth) break }
        const m = { 1: text.slice(open.index! + open[0].length, end), index: open.index }
        // The class as written, letter for letter: a string, a template, or a cn(…) call up to its closing brace
        const at = m[1].indexOf('className=')
        let className = ''
        if (at >= 0) {
          const rest = m[1].slice(at + 10)
          if (rest[0] === '"' || rest[0] === "'") className = rest.slice(1, rest.indexOf(rest[0], 1))
          else if (rest[0] === '{') { let depth = 0, i = 0; for (; i < rest.length; i++) { if (rest[i] === '{') depth++; else if (rest[i] === '}' && !--depth) break } className = rest.slice(0, i + 1) }
        }
        className = className.trim().replace(/\s+/g, ' ')
        // An anchor counts only when it is styled as a control; a plain link is text
        if (tag === 'a' && !/\b(rounded|px-|py-|h-\d|inline-flex)/.test(className)) continue
        const key = (tag === 'a' ? 'button' : tag)
        const list = looks.get(key) ?? []
        const place = { file: path, line: lineAt(text, m.index!) }
        const same = list.find(look => look.className === className)
        if (same) same.places.push(place); else list.push({ tag, className, places: [place] })
        looks.set(key, list)
      }
    }
  }
  return { literals, textSizes, uses, looks }
}

/** Looks written more than once, letter for letter: the copies a cleanup merges (an unstyled element is no look) */
export const copiesOf = (looks: Look[] = []) => looks.filter(look => look.className && look.places.length > 1)
export const placesOf = (looks: Look[] = []) => looks.reduce((n, look) => n + look.places.length, 0)
