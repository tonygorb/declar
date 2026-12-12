// Shared by the Library converters: reads CSS custom properties (with the doc comment after each) from a published stylesheet.
import { readValue } from '../../shared/css-tokens.ts'

export type Variable = { value: string; description: string }

/** `--name: value; /** description *\/` declarations, in file order. The last declaration of a name wins. */
export function variables(css: string): Map<string, Variable> {
  const found = new Map<string, Variable>()
  const text = css.replace(/\/\*(?!\*)[\s\S]*?\*\//g, '')
  for (const match of text.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+?)\s*;(?:[ \t]*\/\*\*\s*([\s\S]*?)\s*\*\/)?/g)) {
    found.set(match[1], { value: match[2].trim(), description: (match[3] ?? '').replace(/\s+/g, ' ').trim() })
  }
  return found
}

export { readValue }
