// Whether giving typed values a name changed anything (23 Dec: all kinds before launch). A component's check asks for the same
// markup and the same rules. Here the class names and their rules are what changes, so each new name is read back as the value it
// stands for, and then everything has to match: the markup, every rule, and what the browser made of every element.
export type Named = {
  /** The class as it was and as it is: text-[11px], text-2xs. Without its variants */ from: string; to: string
  /** The variable the name reads, and its exact value: --text-2xs, 11px. Tailwind 3 writes the value itself, so it has none */ variable?: string; value?: string
  /** How a name the app or Tailwind already has writes the same value: 0.5rem, var(--radius), for a typed 8px */ written?: string
}
/** One rule on its own: what it is inside of (@layer, @media), and its text */
export type Rule = { at: string; text: string }
export type Seen = { /** Each element's classes, in the page's order */ classes: string[]; rules: Rule[]; /** What the browser made of each element, and of its ::before and ::after */ styles: string[] }

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** A class as a selector writes it */
const escaped = (cls: string) => cls.replace(/[^\w-]/g, '\\$&')
/** A class list with each new name read back as the class it replaced; the order in the attribute never counts */
export function classesBack(list: string, names: Named[]) {
  return [...new Set(list.split(/\s+/).filter(Boolean).map(cls => {
    const m = /^((?:.*:)?!?)(.+?)(!?)$/.exec(cls)!, name = names.find(n => n.to === m[2])
    return name ? m[1] + name.from + m[3] : cls
  }))].sort().join(' ')
}
/** A rule read back the same way: its class, the variable it reads, and the line that defines the variable */
export function ruleBack(text: string, names: Named[]) {
  let out = text, here = false
  for (const name of names) {
    // .text-2xs, .md\:text-2xs, .\!text-2xs, .text-2xs\!: never .text-2xs-wide or .my-text-2xs
    out = out.replace(new RegExp('(\\.(?:[^\\s.,>+~{}]*\\\\:)?(?:\\\\!)?)' + literal(escaped(name.to)) + '(?![\\w-]|\\\\[^!])', 'g'), (_, before) => { here = true; return before + escaped(name.from) })
    if (here && name.written && !name.variable) out = out.replaceAll(name.written, name.value!)
    here = false
    if (name.variable && name.value !== undefined) {
      out = out.replace(new RegExp('(?<![\\w-])' + literal(name.variable) + '\\s*:\\s*' + literal(name.written ?? name.value) + '\\s*;\\s*', 'g'), '')
      out = out.replace(new RegExp('var\\(' + literal(name.variable) + '\\)', 'g'), () => name.value!)
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}
const touches = (text: string, names: Named[]) => names.some(n => new RegExp(literal(escaped(n.from)) + '(?![\\w-])').test(text))

/** Tailwind 3 writes a shadow a second time for a shadow-red-500 beside it, which a shadow that reads a variable can't be given: a
 *  typed one with such a class keeps its value (server/class-steps.ts), so that line is used nowhere. It also joins two shadows without
 *  a space. Both are read alike where a shadow was named; the shadow each element shows is compared as it is */
const shadowsAlike = (text: string) => text.replace(/--tw-shadow-colored:[^;}\n]*;?\s*/g, '').replace(/,\s+/g, ',')
/** What differs between a page before and after its values were named, in words for the log; undefined when nothing does */
export function valuesDiffer(before: Seen, after: Seen, names: Named[]): string | undefined {
  if (before.classes.length !== after.classes.length) return 'elements: ' + before.classes.length + ' | ' + after.classes.length
  for (const [i, list] of before.classes.entries()) { const a = classesBack(list, names), b = classesBack(after.classes[i], names); if (a !== b) return 'classes: ' + a + ' | ' + b }
  const alike = names.some(n => n.from.startsWith('shadow-[')) ? shadowsAlike : (text: string) => text
  const read = (rules: Rule[]) => rules.map(r => ({ at: r.at, text: alike(ruleBack(r.text, names)) })).filter(r => !/\{\s*\}$/.test(r.text)).map(r => ({ key: r.at + r.text, named: touches(r.text, names) }))
  const was = read(before.rules), is = read(after.rules)
  // Tailwind sorts rules by name, so a renamed one may have moved. That is no change where nothing else on the element sets the same
  // thing, which the styles below show; that it is there, inside the same @media and with the same value, is asked here
  const there = new Set(is.map(r => r.key))
  const gone = was.filter(rule => rule.named && !there.has(rule.key))
  if (gone.length) return 'rule gone or changed: ' + gone[0].key.slice(0, 300) + ' (' + gone.length + ' of ' + was.filter(r => r.named).length + ' named, ' + is.filter(r => r.named).length + ' named after)'
  // Nothing may come with a name either, even where no element on this page shows it: a line height, a rule for hover
  const known = new Set(was.map(r => r.key)), extra = is.find(r => r.named && !known.has(r.key))
  if (extra) return 'rule added: ' + extra.key.slice(0, 300)
  let at = 0
  const rest = was.filter(r => !r.named)
  for (const rule of is) if (at < rest.length && rule.key === rest[at].key) at++
  if (at < rest.length) return 'rule gone, changed or moved: ' + rest[at].key.slice(0, 300)
  if (before.styles.length !== after.styles.length) return 'styles: ' + before.styles.length + ' | ' + after.styles.length
  // The browser lists every variable on every element, the new names' own too. Those are left out only with the exact value
  const own = new Set(names.flatMap(n => n.variable ? [n.variable + ': ' + (n.written ?? n.value)] : []))
  // Tailwind 4 keeps a line height in a variable too, as it wrote it: 6 times --spacing
  const counted = new Map(names.flatMap(n => { const by = /^calc\(var\(--spacing\) \* ([\d.]+)\)$/.exec(n.written ?? '')?.[1]; return by ? [['calc(0.25rem * ' + by + ')', n.value!] as const] : [] }))
  const lines = (style: string) => [...counted].reduce((text, [is, was]) => text.replaceAll(is, was), style).split('\n').filter(line => !own.has(line)).map(alike).filter(Boolean)
  for (const [i, style] of before.styles.entries()) if (style !== after.styles[i]) {
    const a = lines(style), b = lines(after.styles[i]), n = Math.max(a.length, b.length)
    for (let at = 0; at < n; at++) if (a[at] !== b[at]) return 'style of element ' + i + ': ' + a[at] + ' | ' + b[at]
  }
}

/** Reads a page for valuesDiffer. It runs in the browser, so it uses nothing from this file */
export function readValues(): Seen {
  const skip = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'NEXTJS-PORTAL', 'NEXT-ROUTE-ANNOUNCER'])
  const out: Seen = { classes: [], rules: [], styles: [] }
  // A spinner is somewhere else at each look: every animation is read at its start
  for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = 0 }
  const walk = (el: Element) => {
    if (skip.has(el.tagName.toUpperCase())) return
    out.classes.push(el.tagName.toLowerCase() + ' ' + (el.getAttribute('class') ?? ''))
    for (const part of [null, '::before', '::after']) {
      const style = getComputedStyle(el, part)
      if (part && (style.content === 'none' || style.content === 'normal')) continue
      out.styles.push((part ?? '') + [...style].map(name => name + ': ' + style.getPropertyValue(name).trim()).sort().join('\n')) // variables come in no set order
    }
    for (const child of [...(el.shadowRoot?.children ?? []), ...el.children]) walk(child)
  }
  walk(document.documentElement)
  // Each rule on its own: Tailwind 3 keeps every md: class in one @media, where a renamed one may stand in another place
  const rules = (list: CSSRuleList, at: string) => {
    for (const rule of list) {
      const inner = (rule as CSSGroupingRule).cssRules
      if (inner && !(rule as CSSStyleRule).selectorText && !rule.cssText.startsWith('@keyframes')) rules(inner, at + rule.cssText.slice(0, rule.cssText.indexOf('{')))
      else out.rules.push({ at, text: rule.cssText })
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    const from = out.rules.length
    try { rules(sheet.cssRules, '') } catch { /* another site's sheet */ }
    // goober adds a rule as each piece first draws, in no set order: only which ones there are counts (as in screen-proof.ts)
    if ((sheet.ownerNode as Element | null)?.id === '_goober') out.rules.push(...out.rules.splice(from).sort((a, b) => a.text < b.text ? -1 : 1))
  }
  return out
}
