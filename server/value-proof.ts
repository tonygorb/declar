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
/** A name's own value as a build may write it: calc(var(--spacing) * 0.75) comes out as * .75 (a Next.js app, 23 Dec). The same number,
 *  so read as one; any other number is not */
const asBuilt = (value: string) => literal(value).replace(/(?<![\w.])0(?=\\\.\d)/g, '0?')
/** A class as a selector writes it */
const escaped = (cls: string) => cls.replace(/[^\w-]/g, '\\$&')
/** A class list with each new name read back as the class it replaced; the order in the attribute never counts */
export function classesBack(list: string, names: Named[]) {
  return [...new Set(list.split(/\s+/).filter(Boolean).map(cls => {
    const m = /^((?:.*:)?!?)(.+?)(!?)$/.exec(cls)!, name = names.find(n => n.to === m[2])
    return name ? m[1] + name.from + m[3] : cls
  }))].sort().join(' ')
}
/** One character of a variant as a selector writes it: a plain one, an escaped one (has-[>[data-slot=field]]:), or a code, which may
 *  end in a space (2xl: is .\32 xl\:) */
const variant = '(?:\\\\[0-9a-fA-F]{1,6}\\s?|\\\\[^0-9a-fA-F\\n]|[^\\s.,>+~{}\\\\])'
/** A negative length as a build writes it: calc(11px * -1) comes out as calc(-11px), and one that counts from --spacing is only worked
 *  out here (-ml-[11px] and -ml-2.75, a Vite app, 30 Dec). The same length, so both are read as one */
const minus = (css: string) => css.replace(/calc\(\s*(-?)(\d*\.?\d+)(px|rem)( \* -1)?\s*\)/g, (all, sign, n, unit, times) => !sign === !times ? all : 'calc(-' + Number(n) + unit + ')')
/** A rule read back the same way: its class, the variable it reads, and the line that defines the variable */
export function ruleBack(text: string, names: Named[]) {
  let out = text, here = false
  for (const name of names) {
    // .text-2xs, .md\:text-2xs, .\!text-2xs, .text-2xs\!: never .text-2xs-wide or .my-text-2xs
    out = out.replace(new RegExp('(\\.(?:' + variant + '*\\\\:)?(?:\\\\!)?)' + literal(escaped(name.to)) + '(?![\\w-]|\\\\[^!])', 'g'), (_, before) => { here = true; return before + escaped(name.from) })
    if (here && name.written && !name.variable) out = out.replace(new RegExp('(?<![\\w.])' + asBuilt(name.written) + '(?![\\w.%])', 'g'), () => name.value!)
    here = false
    if (name.variable && name.value !== undefined) {
      out = out.replace(new RegExp('(?<![\\w-])' + literal(name.variable) + '\\s*:\\s*' + asBuilt(name.written ?? name.value) + '\\s*;\\s*', 'g'), '')
      out = out.replace(new RegExp('var\\(' + literal(name.variable) + '\\)', 'g'), () => name.value!)
    }
  }
  return minus(out).replace(/\s+/g, ' ').trim()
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
  // Tailwind 4 writes --spacing only once a class counts by it: in an app that typed all its spacing, it comes with the first name
  // (a Vite app, 30 Dec). Left out only there, and only at the size those names are worked out from
  const counts = names.some(n => n.written?.includes('var(--spacing)')) && !before.rules.some(r => /(?<![\w-])--spacing\s*:/.test(r.text))
  const step = (text: string) => counts ? text.replace(/(?<![\w-])--spacing\s*:\s*(?:0?\.25rem|4px)\s*;\s*/g, '') : text
  const read = (rules: Rule[]) => rules.map(r => ({ at: r.at, text: alike(ruleBack(step(r.text), names)) })).filter(r => !/\{\s*\}$/.test(r.text)).map(r => ({ key: r.at + r.text, named: touches(r.text, names) }))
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
  const mine = [...names.flatMap(n => n.variable ? [literal(n.variable) + ': ' + asBuilt(n.written ?? n.value ?? '')] : []), ...(counts ? ['--spacing: (?:0?\\.25rem|4px)'] : [])], own = mine.length ? new RegExp('^(?:' + mine.join('|') + ')$') : undefined
  // Tailwind 4 keeps a line height in a variable too, as it wrote it: 6 times --spacing
  const counted = new Map(names.flatMap(n => { const by = /^calc\(var\(--spacing\) \* ([\d.]+)\)$/.exec(n.written ?? '')?.[1]; return by ? [[new RegExp('calc\\(0?\\.25rem \\* ' + asBuilt(by) + '\\)', 'g'), n.value!] as const] : [] })) // a build writes .25rem
  // ::before stands in front of its first line, which may be a new name's own variable (Horizon, 23 Dec)
  const lines = (style: string) => [...counted].reduce((text, [is, was]) => text.replace(is, was), style.replace(/^::(?:before|after)/, '$&\n')).split('\n').filter(line => !own?.test(line)).map(alike).filter(Boolean)
  for (const [i, style] of before.styles.entries()) if (style !== after.styles[i]) {
    const a = lines(style), b = lines(after.styles[i]), n = Math.max(a.length, b.length)
    for (let at = 0; at < n; at++) if (a[at] !== b[at]) return 'style of element ' + i + ': ' + a[at] + ' | ' + b[at]
  }
}

/** One look at a page before and after, and the elements that could be seen on it (drawnOn below), counted as readValues does */
export type Look = { path: string; mode: string; width: number; before: string[]; after: string[]; drawn: number[] }
/** Whether a class with these variants says anything at this look: hover: and the like never do, md: does on a wide page alone */
const applies = (variants: string, look: Pick<Look, 'mode' | 'width'>) => variants.split(/:(?![^[]*\])/).filter(Boolean).every(v => v === 'dark' ? look.mode === 'Dark' : /^(?:sm|md|lg|xl)$/.test(v) ? look.width >= 1280 : /^max-(?:sm|md|lg|xl|2xl)$/.test(v) ? look.width < 640 : false)
/** Which class of the app becomes which name, read from the change's own lines: bg-[#9BDF26] is brand, text-[11px] is text-2xs. Without
 *  their variants */
export function namesOf(files: { before?: string; after: string }[], names: Named[], colors: string[] = []) {
  const out = new Map<string, string>(), core = (word: string) => /^(?:.*:)?!?(.+?)!?$/.exec(word)?.[1] ?? word
  for (const { before = '', after } of files) {
    const was = before.split('\n'), is = after.split('\n')
    if (was.length !== is.length) continue
    for (const [i, line] of was.entries()) {
      if (line === is[i]) continue
      const a = line.split(/[\s"'`]+/), b = is[i].split(/[\s"'`]+/)
      if (a.length === b.length) for (const [j, word] of a.entries()) if (word !== b[j]) {
        const to = core(b[j]), name = names.find(n => n.to === to && n.from === core(word))?.to ?? colors.find(c => to.replace(/\/[^/]*$/, '').endsWith('-' + c))
        if (name) out.set(core(word), name)
      }
    }
  }
  return out
}
/** The names a page would show, from its classes as they are before the change */
export function namesOn(look: Look, becomes: Map<string, string>) {
  return [...new Set(look.drawn.flatMap(at => (look.before[at] ?? '').split(/\s+/).flatMap(cls => { const m = /^((?:.*:)?)!?(.+?)!?$/.exec(cls), name = m && becomes.get(m[2]); return name && applies(m[1], look) ? [name] : [] })))]
}
/** The fewest pages, more or less, that show everything still to be shown, the one that shows most first */
export function covering<P, T>(pages: P[], shows: (page: P) => T[], shown: Iterable<T>, room: number): P[] {
  const have = new Set(shown), left = [...pages], out: P[] = []
  while (out.length < room) {
    const [best] = left.map(page => ({ page, adds: new Set(shows(page).filter(x => !have.has(x))).size })).filter(p => p.adds).sort((a, b) => b.adds - a.adds)
    if (!best) break
    out.push(best.page); left.splice(left.indexOf(best.page), 1)
    for (const x of shows(best.page)) have.add(x)
  }
  return out
}
/** Where the new names could be seen. A page that draws nothing, a loader, an error or a sign-in screen looks the same whatever a name
 *  does, so it was compared only if a renamed value shows on it. A name that was in the app already counts only where it is new */
/** colors: the names the change gives colors. original: the pages without those names, when there are such */
export function whereShown(looks: (Look & { original?: string[] })[], names: Named[], colors: string[] = []) {
  const pages = new Set<string>(), shown = new Set<string>(), painted = new Set<string>()
  for (const look of looks) for (const at of look.drawn) {
    const was = new Set((look.before[at] ?? '').split(/\s+/)), first = look.original && new Set((look.original[at] ?? '').split(/\s+/))
    for (const cls of (look.after[at] ?? '').split(/\s+/)) {
      const m = /^((?:.*:)?)(!?)(.+?)(!?)$/.exec(cls)
      if (!m || !applies(m[1], look)) continue
      const color = colors.find(name => m[3].replace(/\/[^/]*$/, '').endsWith('-' + name) && !(first ? first.has(cls) : false))
      if (color) painted.add(color)
      if (was.has(cls)) continue
      const name = names.find(n => n.to === m[3] && was.has(m[1] + m[2] + n.from + m[4]))
      if (name) { pages.add(look.path); shown.add(name.to) }
    }
  }
  return { pages: [...pages], shown: [...shown], painted: [...painted], unseen: [...new Set(names.map(n => n.to))].filter(to => !shown.has(to)) }
}
/** The elements a person could see on the page, by their place in readValues's order, and the numbers in attr of those that carry it.
 *  Not one that is hidden, off the page, or behind a cover over the whole screen, such as a loader. It runs in the browser too */
export function drawnOn(attr: string): { drawn: number[]; marks: number[] } {
  const skip = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'NEXTJS-PORTAL', 'NEXT-ROUTE-ANNOUNCER'])
  const drawn: number[] = [], marks = new Set<number>(), wide = innerWidth, high = innerHeight, page = Math.max(wide, document.documentElement.scrollWidth)
  const clear = (color: string) => color === 'transparent' || /^rgba\(/.test(color) || /\/\s*[\d.]+%?\s*\)$/.test(color)
  let cover: Element | null = document.elementFromPoint(wide / 2, high / 2)
  for (; cover; cover = cover.parentElement) {
    const style = getComputedStyle(cover), box = cover.getBoundingClientRect()
    if (/^(?:fixed|absolute)$/.test(style.position) && box.left <= 0 && box.top <= 0 && box.right >= wide && box.bottom >= high && !clear(style.backgroundColor) && Number(style.opacity) === 1) break
  }
  const fixed = !!cover && getComputedStyle(cover).position === 'fixed'
  const seen = (el: Element) => {
    const box = el.getBoundingClientRect()
    if (!box.width && !box.height || box.width <= 1 && box.height <= 1) return false
    if (box.right + scrollX <= 0 || box.bottom + scrollY <= 0 || box.left >= page) return false
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    if (!cover || cover.contains(el) || el.contains(cover)) return true
    const x = box.left + box.width / 2, y = box.top + box.height / 2
    if (x < 0 || y < 0 || x >= wide || y >= high) return !fixed
    const top = document.elementFromPoint(x, y)
    return !top || !cover.contains(top)
  }
  let at = 0
  const walk = (el: Element) => {
    if (skip.has(el.tagName.toUpperCase())) return
    const i = at++
    if (seen(el)) { drawn.push(i); if (attr && el.hasAttribute(attr)) marks.add(Number(el.getAttribute(attr))) }
    for (const child of [...(el.shadowRoot?.children ?? []), ...el.children]) walk(child)
  }
  walk(document.documentElement)
  return { drawn, marks: [...marks].sort((a, b) => a - b) }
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
