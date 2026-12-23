// An undo can take away a name that newer code uses: a page written after a cleanup says bg-brand, the undo takes brand out of the
// stylesheet, and the page loses its color with nothing said (23 Dec). So before a revert is drafted or applied, the names it takes
// out of the stylesheets and the Tailwind config are looked up in the code as it would be after it.
import { parse } from '@babel/parser'
import { configNames, type StepKey } from './tailwind-colors.ts'

type File = { path: string; text: string }
type Kind = 'color' | 'text' | 'leading' | 'radius' | 'shadow' | 'spacing' | 'border-width' | 'ring-width' | 'ring-offset-width' | 'outline-width'
/** For each kind of name a cleanup gives: the classes that read it, its key in a Tailwind 3 theme, and the names Tailwind 4 has itself */
const kinds: Record<Kind, { utilities: string; config: StepKey | 'colors'; stock?: RegExp }> = {
  color: { utilities: 'bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow|(?:inset|drop|text)-shadow|inset-ring', config: 'colors', stock: /^(?:black|white|(?:slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950))$/ },
  text: { utilities: 'text', config: 'fontSize', stock: /^(?:xs|sm|base|lg|[2-9]?xl)$/ },
  leading: { utilities: 'leading', config: 'lineHeight', stock: /^(?:none|tight|snug|normal|relaxed|loose|\d+(?:\.(?:25|5|75))?)$/ },
  radius: { utilities: 'rounded(?:-(?:ss|se|es|ee|tl|tr|bl|br|[setrbl]))?', config: 'borderRadius', stock: /^(?:none|full|xs|sm|md|lg|[234]?xl)$/ },
  shadow: { utilities: 'shadow', config: 'boxShadow', stock: /^(?:none|2xs|xs|sm|md|lg|2?xl)$/ },
  spacing: { utilities: '(?:scroll-)?[pm][xytrblse]?|gap(?:-[xy])?|space-[xy]|(?:min-|max-)?[wh]|size|inset(?:-[xyse])?|top|right|bottom|left|start|end|basis|indent|translate(?:-[xyz])?|border-spacing(?:-[xy])?|columns', config: 'spacing', stock: /^(?:px|\d+(?:\.(?:25|5|75))?)$/ },
  'border-width': { utilities: 'border(?:-[xytrblse])?|divide-[xy]', config: 'borderWidth', stock: /^\d+$/ },
  'ring-width': { utilities: 'ring', config: 'ringWidth', stock: /^\d+$/ },
  'ring-offset-width': { utilities: 'ring-offset', config: 'ringOffsetWidth', stock: /^\d+$/ },
  'outline-width': { utilities: 'outline', config: 'outlineWidth', stock: /^\d+$/ }
}
const all = Object.keys(kinds) as Kind[], styles = /\.(?:css|scss|less|pcss)$/, config = /(?:^|\/)tailwind\.config\.[cm]?[jt]s$/
export const readsNames = /\.(?:[cm]?[jt]sx?|mdx|vue|svelte|astro|html|css|scss|less|pcss)$/
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const blank = (text: string) => text.replace(/[^\n]/g, ' ')
/** A file with its comments blanked. One whose comments can't be told from its code keeps them: a use is never missed for it */
function bare({ path, text }: File) {
  if (styles.test(path)) return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/^\s*\/\/.*$/gm, blank)
  if (!/\.[cm]?[jt]sx?$/.test(path)) return text.replace(/<!--[\s\S]*?-->|\{\s*\/\*[\s\S]*?\*\/\s*\}/g, blank)
  try {
    const { comments } = parse(text, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, plugins: /\.[cm]?tsx?$/.test(path) ? [...(path.endsWith('x') ? ['jsx' as const] : []), 'typescript', 'decorators-legacy'] : ['jsx', 'flow'] })
    return (comments ?? []).reduce((out, c) => out.slice(0, c.start!) + blank(out.slice(c.start!, c.end!)) + out.slice(c.end!), text)
  } catch { return text }
}
/** What the @theme blocks hold: only those names make a class. --text-muted in :root is a color of that name, not a size */
function themes(css: string) {
  let out = ''
  for (const m of css.matchAll(/@theme\b[^{;]*\{/g)) { let at = m.index + m[0].length; const from = at; for (let open = 1; open && at < css.length; at++) open += css[at] === '{' ? 1 : css[at] === '}' ? -1 : 0; out += css.slice(from, at - 1) + '\n' }
  return out
}
const variables = (files: File[], part = (css: string) => css) => new Set(files.filter(f => styles.test(f.path)).flatMap(f => [...part(bare(f)).matchAll(/(?<![\w-])(--(?:[\w-]|\\.)+)\s*:/g)].map(m => m[1].replace(/\\(.)/g, '$1'))))

/** What a change takes away: names classes read, and CSS variables. `other`: the app's stylesheets it doesn't edit */
export function goneNames(before: File[], after: File[], other: File[], tailwind3: boolean) {
  const lost = (part?: (css: string) => string) => { const has = variables([...after, ...other], part); return [...variables(before, part)].filter(name => !has.has(name)) }
  const names: { kind: Kind; name: string }[] = [], vars: string[] = [], themed = new Set(tailwind3 ? [] : lost(themes))
  for (const variable of new Set([...themed, ...lost()])) {
    const kind = !themed.has(variable) ? undefined : all.filter(k => variable.startsWith('--' + k + '-')).sort((a, b) => b.length - a.length)[0]
    // --text-1_5xl is text-1.5xl; --text-lg--line-height is part of text-lg
    const name = kind && variable.slice(kind.length + 3).replace(/(\d)_(\d)/g, '$1.$2')
    if (kind && name && kinds[kind].stock?.test(name)) continue
    if (!variables([...after, ...other]).has(variable)) vars.push(variable)
    if (kind && name && !name.includes('--')) names.push({ kind, name })
  }
  for (const was of before) if (config.test(was.path)) {
    const now = after.find(f => f.path === was.path)?.text ?? ''
    for (const kind of all) { const left = configNames(now, kinds[kind].config), stock = kind === 'color' ? kinds.color.stock : undefined; for (const name of configNames(was.text, kinds[kind].config)) if (!left.has(name) && !stock?.test(name)) names.push({ kind, name }) }
  }
  return { names, vars }
}
/** The first place that uses one of them, and what it uses. `files`: the code as it would be after the change */
export function usedStill({ names, vars }: ReturnType<typeof goneNames>, files: Iterable<File>): { path: string; name: string } | undefined {
  const looks = [
    ...names.map(({ kind, name }) => {
      const { utilities, config: key } = kinds[kind], written = literal(name)
      return { name: kind === 'color' ? name : undefined, find: new RegExp('(?<![\\w$./-])-?((?:' + utilities + ')-' + written + ')(?![\\w-]|\\.\\w)' + '|(?<![\\w-])(theme\\(\\s*[\'"]?' + key + '[.[][\'"]?' + written.replaceAll('-', '[-.]') + ')(?![\\w-])' + (kind === 'leading' ? '|(?<![\\w$./-])(text-[\\w.-]+/' + written + ')(?![\\w-]|\\.\\w)' : '')) }
    }),
    // Setting the variable there isn't reading it: { '--brand': color }
    ...vars.map(name => ({ name, find: new RegExp('(?<![\\w-])' + literal(name).replaceAll('\\.', '\\\\?\\.') + '(?![\\w-])(?!\\\\?[\'"`]?\\]?\\s*:)') }))
  ]
  if (!looks.length) return undefined
  for (const file of files) {
    let code: string | undefined
    for (const { name, find } of looks) {
      if (!find.test(file.text)) continue
      const m = find.exec(code ??= bare(file))
      if (m) return { path: file.path, name: name ?? m[1] ?? m[3] ?? m[2] }
    }
  }
}
