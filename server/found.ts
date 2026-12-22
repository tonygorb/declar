// How a component is found on a page (22 Dec: in a plain React app, three of four components were on the screen and Declar said "0 on
// your screens", because it looked for a class with the component's own name). The component's code says what it puts there: a
// data-slot (shadcn/ui), a class the app's stylesheet styles, a CSS module's class, or its own set of utility classes. An example
// written as an element (<button className="btn">) says the same.
import { exportName } from '../shared/system.ts'

type Marks = { tag?: string; slot?: string; module?: string; words: string[]; /** Its classes are picked by a condition, so an instance may lack some */ picked?: boolean }

/** An opening tag's attributes, from after its name to its ">": braces and strings may hold a ">" of their own */
function attributesOf(text: string, from: number) {
  let depth = 0, quote = ''
  for (let i = from; i < text.length && i < from + 4000; i++) {
    const c = text[i]
    if (quote) { if (c === quote) quote = ''; continue }
    if (c === '"' || c === '\'' || c === '`') quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && !depth) return text.slice(from, i)
  }
  return ''
}
/** The attributes with everything inside braces and strings blanked, so only the tag's own names are found */
function namesOf(attributes: string) {
  let depth = 0, quote = '', out = ''
  for (const c of attributes) {
    const inside = depth > 0 || !!quote
    if (quote) { if (c === quote) quote = '' }
    else if (c === '"' || c === '\'' || c === '`') quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    out += inside ? ' ' : c
  }
  return out
}
function marksOf(tag: string, attributes: string, code = ''): Marks {
  const names = namesOf(attributes), slotAt = names.search(/\bdata-slot=/)
  const slot = slotAt < 0 ? undefined : /^data-slot=\{?["']([\w-]+)["']/.exec(attributes.slice(slotAt))?.[1]
  const at = /\bclass(?:Name)?=/.exec(names), written = at ? attributes.slice(at.index + at[0].length) : ''
  // className={cls}, with const cls = 'i i-' + name above it
  const named = /^\{(\w+)\}/.exec(written)?.[1], value = (named && new RegExp('\\b(?:const|let) ' + named + ' = ([^\\n]*)').exec(code)?.[1]) || written
  // The first text in it is what every instance has: cx('btn', primary && 'primary'), `card ${size}`, cn("flex gap-2", className)
  const text = /^(\{?[^"'`]*?)["'`]([^"'`]*)["'`]/.exec(value), own = text?.[2]
  const module = /^\{[^"'`]*?\bstyles?\.(\w+)/.exec(value)?.[1]
  return { ...(/^[a-z]/.test(tag) ? { tag } : {}), ...(slot ? { slot } : {}), ...(module ? { module } : {}), ...(/[?&|]/.test(text?.[1] ?? '') ? { picked: true } : {}), words: module || own === undefined ? [] : own.split('${')[0].split(/\s+/).filter(Boolean) }
}
/** What the component named `name` draws first, in its file's text */
function rootIn(text: string, name: string): Marks | undefined {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return undefined
  const start = new RegExp('(?:function|const|let|var|class)\\s+' + name.replace(/\$/g, '\\$') + '\\b').exec(text)
  if (!start) return undefined
  const rest = text.slice(start.index + start[0].length)
  const body = rest.slice(0, /\n(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+[A-Z]/.exec(rest)?.index)
  // Everything it returns (return <div, return createPortal(<div; a fragment's first element stands for it), or its arrow's one
  // element. Returns that share nothing, as a menu's phone sheet and its popover, say nothing: no picture beats a wrong one
  const returns = [...body.matchAll(/\breturn\s*(?:\w+\s*\()?\(?\s*(?:<>\s*)?<([A-Za-z][\w.]*)/g)]
  const all = (returns.length ? returns : [/=>\s*\(?\s*(?:<>\s*)?<([A-Za-z][\w.]*)/.exec(body)].filter(found => found !== null))
    .map(found => {
      const from = found.index + found[0].length, attributes = attributesOf(body, from), root = marksOf(found[1], attributes, body)
      // Wrapped in another component (<Tray><div className="box">): the first element written inside it is this component's own
      const inside = root.tag || root.words.length || root.slot || root.module || attributes.endsWith('/') ? null : /^>\s*<([a-z][\w-]*)/.exec(body.slice(from + attributes.length))
      return inside ? marksOf(inside[1], attributesOf(body, from + attributes.length + inside[0].length), body) : root
    })
  // One that hands over to another component (return <Logo />) has no element of its own there
  const roots = all.filter(root => root.tag || root.words.length || root.slot || root.module)
  if (roots.length < 2) return roots[0]
  return { ...(roots.some(root => root.picked) ? { picked: true } : {}), words: roots[0].words.filter(word => roots.every(root => root.words.includes(word))) }
}
const escape = (word: string) => word.replace(/^(\d)/, '\\3$1 ').replace(/[^\w\\ -]/g, '\\$&')

/** The classes an app's stylesheets style */
export const styledClasses = (sheets: string[]) => new Set(sheets.flatMap(css => [...css.replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)/g, '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => m[1])))

/** The selector for a component's instances on a page; undefined when its code doesn't say */
export function selectorOf(component: { name: string; example?: string; source?: string }, code: string | undefined, styled: Set<string>): string | undefined {
  const example = /^\s*<([a-z][\w-]*)/.exec(component.example ?? '')
  const marks = example ? marksOf(example[1], attributesOf(component.example!, example[0].length)) : code ? rootIn(code, exportName(component) ?? component.name) : undefined
  // Its code doesn't say, but the example hands it a class (<Popover className="d-menu">)
  const given = !example && !marks?.slot && !marks?.module && !marks?.words.length && /^\s*<[A-Z][\w.]*\s[^>]*?className="([^"]+)"/.exec(component.example ?? '')?.[1].split(/\s+/).find(word => styled.has(word))
  if (given) return '.' + escape(given)
  if (!marks) return undefined
  if (marks.slot) return '[data-slot="' + marks.slot + '"]'
  if (marks.module) return '[class*="_' + marks.module + '_"]'
  // Code's classes are on every instance, so all of them must match: `card person` is not every card. An example shows one
  // instance (`btn primary`), and a condition may drop some: there the first class is the component's own
  const own = marks.words.filter(word => styled.has(word))
  if (own.length) return (example || marks.picked ? own.slice(0, 1) : own).map(word => '.' + escape(word)).join('')
  // Utility classes say little one by one; the whole set is the component's
  return marks.words.length > 2 ? (marks.tag ?? '') + marks.words.map(word => '.' + escape(word)).join('') : undefined
}

/** By name alone, when nothing better is known: a class, module or slot of that name, never a part of another word (row in arrow) */
export function selectorByName(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean), lower = words.map(word => word.toLowerCase())
  const forms = [...new Set([lower.join('-'), lower.join(''), lower.join('_'), words.map(word => word[0].toUpperCase() + word.slice(1)).join('')])].filter(form => /^[A-Za-z_]/.test(form))
  return forms.flatMap(form => ['.' + form, '[class*="_' + form + '_"]', '[data-slot="' + form + '"]']).join(', ') || '[data-slot=""]'
}
