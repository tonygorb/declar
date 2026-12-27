// Reads CSS custom properties into DTCG tokens, one mode per theme block.
// Used to bring a stylesheet's variables into Declar (Import from code) and to move Declar's own
// interface tokens out of the design's tokens.css.

type Found = { type: string; value: unknown } | { issue: string }

/** Splits on a separator that is not inside parentheses or quotes. */
function splitTop(text: string, separator: string) {
  const parts: string[] = []
  let depth = 0, quote = '', start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (depth === 0 && text.startsWith(separator, i)) { parts.push(text.slice(start, i)); start = i + separator.length }
  }
  parts.push(text.slice(start))
  return parts.map(part => part.trim()).filter(Boolean)
}

/** --gray-0 becomes gray.0: the first dash starts the group, the rest stays one name. Writes back to the same CSS variable. */
export const tokenKey = (variable: string) => {
  const name = variable.replace(/^--/, '')
  const dash = name.indexOf('-')
  return dash > 0 ? name.slice(0, dash) + '.' + name.slice(dash + 1) : name
}

const ref = (text: string) => {
  const match = /^var\(\s*(--[\w-]+)\s*\)$/.exec(text.trim())
  return match ? '{' + tokenKey(match[1]) + '}' : undefined
}

function color(text: string): unknown {
  const alias = ref(text)
  if (alias) return alias
  // transparent is a CSS color: black at alpha 0 (CSS Color 4)
  if (/^transparent$/i.test(text)) return { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0 }
  // #rgb, #rgba, #rrggbb and #rrggbbaa (CSS Color 4; the elevation frames' 8px 0 22px #2222)
  let match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text)
  if (match) {
    const hex = match[1].length <= 4 ? [...match[1]].map(c => c + c).join('') : match[1]
    const channels = hex.match(/.{2}/g)!.map(pair => parseInt(pair, 16) / 255)
    return { colorSpace: 'srgb', components: channels.slice(0, 3), ...(channels.length === 4 ? { alpha: channels[3] } : {}) }
  }
  match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/i.exec(text)
  if (match) {
    const alpha = match[4] === undefined ? undefined : match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4])
    return { colorSpace: 'srgb', components: [match[1], match[2], match[3]].map(n => Number((parseFloat(n) / 255).toFixed(6))), ...(alpha === undefined ? {} : { alpha }) }
  }
  // oklch(), oklab() and hsl(), as shadcn/ui and Tailwind 4 write them; DTCG keeps each in its own color space.
  match = /^(oklch|oklab|hsla?)\(\s*([-\d.]+%?|none)[\s,]+([-\d.]+%?|none)[\s,]+([-\d.]+(?:deg)?%?|none)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/i.exec(text)
  if (match) {
    const space = match[1].toLowerCase().replace('hsla', 'hsl')
    const part = (raw: string, percent: number) => raw === 'none' ? 'none' : raw.endsWith('%') ? Number((parseFloat(raw) / 100 * percent).toFixed(6)) : parseFloat(raw)
    // Percentages: oklch and oklab lightness 100% = 1, chroma, a and b 100% = 0.4; hsl keeps saturation and lightness 0 to 100.
    const components = space === 'hsl' ? [part(match[2], 1), part(match[3], 100), part(match[4], 100)] : [part(match[2], 1), part(match[3], 0.4), part(match[4], space === 'oklab' ? 0.4 : 1)]
    const alpha = match[5] === undefined ? undefined : match[5].endsWith('%') ? parseFloat(match[5]) / 100 : parseFloat(match[5])
    return { colorSpace: space, components, ...(alpha === undefined ? {} : { alpha }) }
  }
  return undefined
}
/** A CSS color literal as DTCG, or undefined (exported for Check). */
export const readColor = (text: string) => { const value = color(text.trim()); return typeof value === 'object' ? value as { colorSpace: string; components: (number | 'none')[]; alpha?: number } : undefined }

function dimension(text: string): unknown {
  const alias = ref(text)
  if (alias) return alias
  if (text === '0') return { value: 0, unit: 'px' }
  const match = /^(-?[\d.]+)(px|rem)$/.exec(text)
  return match ? { value: parseFloat(match[1]), unit: match[2] } : undefined
}

function shadow(text: string): unknown {
  const layers = splitTop(text, ',').map(layer => {
    const parts = splitTop(layer, ' ')
    const inset = parts[0] === 'inset' ? parts.shift() !== undefined : false
    // The color is the part that is a color literal; a var() reference counts when it comes first or last.
    let colorPart = parts.findIndex(part => color(part) !== undefined && !ref(part))
    if (colorPart < 0 && parts.length > 2) colorPart = ref(parts[parts.length - 1]) ? parts.length - 1 : ref(parts[0]) ? 0 : -1
    if (colorPart < 0) return undefined
    const [shade] = parts.splice(colorPart, 1)
    const sizes = parts.map(dimension)
    if (sizes.length < 2 || sizes.length > 4 || sizes.some(size => size === undefined)) return undefined
    const zero = { value: 0, unit: 'px' }
    return { color: color(shade), offsetX: sizes[0], offsetY: sizes[1], blur: sizes[2] ?? zero, spread: sizes[3] ?? zero, ...(inset ? { inset: true } : {}) }
  })
  if (layers.some(layer => layer === undefined)) return undefined
  return layers.length === 1 ? layers[0] : layers
}

function fontFamily(text: string): unknown {
  const alias = ref(text)
  if (alias) return alias
  // A quoted family may hold any character ('Segoe UI Web (West European)'); an unquoted one is words
  const parts = splitTop(text, ',')
  const names = parts.map(name => name.replace(/^["']|["']$/g, ''))
  return names.length && parts.every(name => /^(["']).*\1$/.test(name) || /^[\w -]+$/.test(name)) ? (names.length === 1 ? names[0] : names) : undefined
}

/** Works out a variable's type and DTCG value from its CSS text. */
export function readValue(text: string): Found {
  const value = text.trim()
  if (ref(value)) return { type: '', value: ref(value) }
  if (color(value)) return { type: 'color', value: color(value) }
  if (dimension(value)) return { type: 'dimension', value: dimension(value) }
  let match = /^([\d.]+)(ms|s)$/.exec(value)
  if (match) return { type: 'duration', value: { value: parseFloat(match[1]), unit: match[2] } }
  match = /^cubic-bezier\(([^)]+)\)$/.exec(value)
  if (match) return { type: 'cubicBezier', value: match[1].split(',').map(Number) }
  // Font shorthand: weight size/line-height family
  match = /^(\d{3})\s+([\d.]+)px\/([\d.]+)px\s+(.+)$/.exec(value)
  if (match) {
    const size = parseFloat(match[2])
    return { type: 'typography', value: { fontFamily: fontFamily(match[4]), fontSize: { value: size, unit: 'px' }, fontWeight: Number(match[1]), letterSpacing: { value: 0, unit: 'px' }, lineHeight: Number((parseFloat(match[3]) / size).toFixed(4)) } }
  }
  if (/em$/.test(value)) return { issue: 'uses em, which DTCG dimensions do not allow (px or rem only)' }
  const shadows = shadow(value)
  if (shadows) return { type: 'shadow', value: shadows }
  if (/^\d+(\.\d+)?$/.test(value)) return { type: 'number', value: Number(value) }
  const fonts = fontFamily(value)
  if (fonts && /,/.test(value)) return { type: 'fontFamily', value: fonts }
  return { issue: 'has a value Declar cannot read as a token: ' + value }
}

/** The letter spacing each text style is drawn with: the variable the app's rules set beside font: var(--type-title), when every rule
 *  that sets one sets the same. A font shorthand can't hold letter spacing, so it lives in a variable of its own; two different
 *  ones say nothing about the style, and Declar doesn't pick. */
export function spacedStyles(sheets: string[]) {
  const found = new Map<string, Set<string>>()
  const texts = sheets.map(css => css.replace(/\/\*[\s\S]*?\*\//g, ''))
  const set = new Set(texts.flatMap(text => [...text.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1])))
  for (const text of texts) for (const [, body] of text.matchAll(/\{([^{}]*)\}/g)) {
    const style = /(?:^|[;\s])font\s*:\s*var\(\s*(--[\w-]+)\s*\)/.exec(body)?.[1], spacing = /(?:^|[;\s])letter-spacing\s*:\s*var\(\s*(--[\w-]+)\s*\)/.exec(body)?.[1]
    if (style && spacing && set.has(spacing)) found.set(style, (found.get(style) ?? new Set()).add(spacing))
  }
  return Object.fromEntries([...found].flatMap(([style, spacings]) => spacings.size === 1 ? [[style, [...spacings][0]]] : []))
}

/** The parts of a selector that set the page's own variables: .dark .code { --string: … } sets one part's, which are no tokens */
export const pageSelector = (whole: string) => splitTop(whole, ',').filter(one => /:root|html|body|data-theme|\.(dark|light)\b|:host|^\*/.test(one.split(/[\s>+~]+/).pop()!)).join(', ')
/** The mode a selector or media query names: [data-theme="dark"], .dark, :root.dark or prefers-color-scheme: dark. */
export function modeOf(selector: string) {
  const named = /data-theme=["']?([\w-]+)/.exec(selector)?.[1] ?? /(?:^|[\s,]|:root|html|body)\.(dark|light)\b/.exec(selector)?.[1] ?? /prefers-color-scheme:\s*(dark|light)/.exec(selector)?.[1]
  return named ? named[0].toUpperCase() + named.slice(1) : undefined
}

/** Innermost rule blocks, each with the at-rules around it; `text` has its comments out */
function blocksOf(text: string) {
  const blocks: { selector: string; body: string; within: string[] }[] = []
  const stack: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') { stack.push(text.slice(start, i).trim()); start = i + 1 }
    else if (text[i] === '}') {
      const selector = stack.pop() ?? ''
      if (!text.slice(start, i).includes('{') && !selector.startsWith('@')) blocks.push({ selector, body: text.slice(start, i), within: [...stack] })
      start = i + 1
    } else if (text[i] === ';' && !stack.length) start = i + 1
  }
  return blocks
}

// ---------- light-dark(a, b): one line that holds a color for light and one for dark (23 Dec: an app that writes every color so
// read as "0 colors"). The browser shows b where the element's color-scheme is dark, and a everywhere else, a page that sets no
// color-scheme included (MDN, light-dark() and color-scheme). So the page's color-scheme says which modes a line holds.
export const hasPair = (value: string) => /\blight-dark\(/i.test(value)
/** A value as light and as dark shows it. `at`: where each side starts, when the whole value is one pair */
export function pairOf(value: string): { light: string; dark: string; at?: [number, number] } | undefined {
  const start = /\blight-dark\(/i.exec(value)
  if (!start) return undefined
  const from = start.index + start[0].length
  let depth = 1, i = from, comma = -1
  for (; i < value.length; i++) {
    if (value[i] === '(') depth++
    else if (value[i] === ')') { if (!--depth) break }
    else if (value[i] === ',' && depth === 1) { if (comma >= 0) return undefined; comma = i }
  }
  if (depth || comma < 0) return undefined
  const head = value.slice(0, start.index), tail = value.slice(i + 1), a = value.slice(from, comma), b = value.slice(comma + 1, i)
  const rest = hasPair(tail) ? pairOf(tail) : { light: tail, dark: tail }
  if (!rest || hasPair(a + b)) return undefined
  const lead = (text: string) => text.length - text.trimStart().length
  return { light: head + a.trim() + rest.light, dark: head + b.trim() + rest.dark, ...(!head.trim() && !tail.trim() ? { at: [from + lead(a), comma + 1 + lead(b)] as [number, number] } : {}) }
}
export type Side = 'light' | 'dark'
/** Which side of a light-dark() each mode shows, by the color-scheme the stylesheet sets, else the one `around` it sets (the app's
 *  other stylesheets and its page). `page`: 'both' follows the system setting. */
export function sidesOf(css: string, around = '') {
  const read = (text: string) => {
    let page: Side | 'both' | undefined
    const themes = new Map<string, Side | 'both'>()
    for (const { selector: whole, body, within } of blocksOf(text.replace(/\/\*[\s\S]*?\*\//g, ''))) {
      const said = splitTop(body, ';').flatMap(line => /^color-scheme\s*:\s*([\s\S]+)$/i.exec(line)?.[1] ?? []).pop()
      const light = !!said && /\blight\b/i.test(said), dark = !!said && /\bdark\b/i.test(said)
      if (!light && !dark) continue
      const value = light && dark ? 'both' : light ? 'light' : 'dark'
      const media = within.find(rule => rule.startsWith('@media'))
      for (const one of splitTop(whole.replace(/:not\([^)]*\)/g, ''), ',')) {
        // The page itself, or a theme on it; .dark .code { color-scheme } is one part's
        if (!/:root|html|body|data-theme|\.(dark|light)\b|:host|^\*/.test(one.split(/[\s>+~]+/).pop()!)) continue
        const mode = media ? modeOf(media) : modeOf(one)
        if (mode) themes.set(mode, value)
        else if (!media) page = value
      }
    }
    return { page, themes }
  }
  const own = read(css), other = read(around)
  const page = own.page ?? other.page, themes = new Map([...other.themes, ...own.themes])
  // A page that is light until its dark block says otherwise (or the reverse) shows both, one in each theme
  const base: Side = page === 'dark' ? 'dark' : 'light'
  return {
    page, base,
    /** The side a theme's own block shows */
    of: (mode: string): Side => { const set = themes.get(mode); return set && set !== 'both' ? set : page === 'both' || set ? (mode === 'Dark' ? 'dark' : 'light') : base },
    /** The modes that show the other side of a line on the bare :root */
    others: [...new Set([...(page === 'both' ? ['Dark'] : []), ...[...themes].filter(([, side]) => side !== 'both' && side !== base).map(([mode]) => mode)])]
  }
}

/** What Tailwind 4's @theme blocks declare (tailwindcss.com/docs/theme), by variable: the later line wins, `initial` takes a name
 *  away, and the keyframes a block may hold are no variables. */
export function themeValues(css: string) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ''), out = new Map<string, string>()
  for (const { index } of text.matchAll(/@theme\b[^{};]*\{/g)) {
    let depth = 1, i = text.indexOf('{', index) + 1, own = ''
    for (; i < text.length && depth; i++) {
      if (text[i] === '{') { if (depth++ === 1) own = own.slice(0, own.lastIndexOf(';') + 1) }
      else if (text[i] === '}') depth--
      else if (depth === 1) own += text[i]
    }
    for (const declaration of splitTop(own, ';')) {
      const match = /^(--[\w-]+)\s*:\s*([\s\S]+)$/.exec(declaration)
      if (match) { if (match[2].trim() === 'initial') out.delete(match[1]); else out.set(match[1], match[2].trim()) }
    }
  }
  return out
}
/** Whether an @theme variable holds a value of the app: its own, or another @theme variable's that does. One that reads a variable
 *  from outside (shadcn's --color-primary: var(--primary)) only gives it a class name, and is no second token (D118). */
export function themeOwns(theme: Map<string, string>, name: string, seen = new Set<string>()): boolean {
  const value = theme.get(name), to = value && /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1]
  if (value === undefined || seen.has(name)) return false
  return to ? themeOwns(theme, to, seen.add(name)) : true
}

/**
 * Reads every custom property in a stylesheet into a DTCG resolver document with inline sources.
 * The block on :root is the first mode; each themed block is another mode.
 */
export function cssToResolver(css: string, options: { name?: string; skip?: string[]; letterSpacing?: Record<string, string>; /** The rest of what reads its variables: the other stylesheets and tailwind.config, as text */ readers?: string } = {}) {
  const issues: string[] = []
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const perMode = new Map<string, Map<string, { type: string; value: unknown }>>()
  const unread: { name: string; mode: string; text: string; none: boolean }[] = []
  let first = ''
  // The names :root or @theme gives every theme
  const shared = new Set<string>()
  // A bare HSL triple ("0 0% 98%") is a color where something the app loads wraps its variable, hsl(var(--sidebar-background)):
  // shadcn's sidebar colors live only in that form, and the first run listed them as "15 values Declar couldn't read" (test
  // round 6, Priya). Read exactly as that wrapper reads them; a triple nothing wraps stays unread. With Tailwind 3 the wrapper is
  // in tailwind.config, and all of a shadcn app's colors were unread (22 Dec). A bare RGB one ("59 130 246") the same.
  const around = text + '\n' + (options.readers ?? ''), wrappedIn = (fn: string) => new Set([...around.matchAll(new RegExp('\\b' + fn + 'a?\\(\\s*var\\(\\s*(--[\\w-]+)\\s*\\)\\s*[)/,]', 'g'))].map(m => m[1]))
  const wrapped = wrappedIn('hsl'), wrappedRgb = wrappedIn('rgb')
  const triple = /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/
  const rgbTriple = /^\d{1,3}(?:\s+\d{1,3}\s+|\s*,\s*\d{1,3}\s*,\s*)\d{1,3}$/
  const blocks = blocksOf(text)
  // light-dark(): each line's side for the block it's in; the other side fills the modes that show it, below
  const sides = hasPair(text) ? sidesOf(text, options.readers) : undefined
  const bare = sides?.page === 'both' ? 'Light' : 'Default'
  const fills: { name: string; mode: string; text: string }[] = []
  const shown = (name: string, value: string, side: Side, page: boolean) => {
    const pair = sides && pairOf(value)
    if (!pair) return value
    if (page) for (const mode of sides.others) fills.push({ name, mode, text: side === 'light' ? pair.dark : pair.light })
    return pair[side]
  }
  // Themed blocks first; a prefers-color-scheme block only fills in what no themed block set.
  const media = (within: string[]) => within.find(rule => rule.startsWith('@media'))
  for (const { selector: whole, body, within } of [...blocks.filter(b => !media(b.within)), ...blocks.filter(b => media(b.within))]) {
    const rule = media(within)
    const selector = pageSelector(whole)
    const mode = rule ? modeOf(rule) : modeOf(selector) ?? (/:root/.test(selector) ? bare : undefined)
    if (!mode || (rule && !/:root|html|body/.test(selector))) continue
    const isRoot = !rule && /(^|,)\s*:root\s*(,|$)/.test(selector)
    if (isRoot && !first) first = mode
    const values = perMode.get(mode) ?? new Map()
    perMode.set(mode, values)
    for (const declaration of splitTop(body, ';')) {
      const match = /^(--[\w-]+)\s*:\s*([\s\S]+)$/.exec(declaration)
      if (!match || options.skip?.includes(match[1])) continue
      if (isRoot) shared.add(tokenKey(match[1]))
      const page = !rule && !modeOf(selector)
      const said = shown(match[1], match[2].trim(), page ? sides?.base ?? 'light' : sides?.of(mode) ?? 'light', page), raw = readValue(said)
      const found = !('issue' in raw) ? raw : wrapped.has(match[1]) && triple.test(said) ? readValue('hsl(' + said + ')') : wrappedRgb.has(match[1]) && rgbTriple.test(said) ? readValue('rgb(' + said + ')') : raw
      if (rule && values.has(tokenKey(match[1]))) continue
      if ('issue' in found) unread.push({ name: match[1], mode, text: match[1] + ' ' + found.issue + '.', none: /^none$/i.test(said) })
      else values.set(tokenKey(match[1]), found)
    }
  }
  // Tailwind 4's @theme is its lowest layer: the first mode's values, where no :root sets the same variable
  const theme = themeValues(text)
  const owned = [...theme].filter(([name]) => !options.skip?.includes(name) && themeOwns(theme, name))
  if (owned.length) {
    // A theme with a light block and no dark one, whose own colors differ, is the other look: dark first, light on a switch. Taken for
    // light, its colors were dropped, and a change to one reached only the light block
    const light = perMode.get('Light'), apart = !!light && !perMode.has('Dark') && owned.some(([name, written]) => { const own = readValue(written), there = light.get(tokenKey(name)); return !!there && !('issue' in own) && JSON.stringify(own) !== JSON.stringify(there) })
    if (!first) first = light && !apart ? 'Light' : 'Default'
    const values = perMode.get(first) ?? new Map()
    perMode.set(first, values)
    for (const [name, written] of owned) {
      shared.add(tokenKey(name))
      if (values.has(tokenKey(name))) continue
      const value = shown(name, written, sides?.base ?? 'light', true)
      const raw = readValue(value)
      // One family with no fallback says it's a font by its name alone (--font-display: Satoshi)
      const font = 'issue' in raw && /^--font-(?!weight-)/.test(name) ? fontFamily(value) : undefined
      const found: Found = font ? { type: 'fontFamily', value: font } : raw
      if (!('issue' in found)) values.set(tokenKey(name), found)
      // calc(var(--radius) - 4px) and the like follow a token that came in; they hold no value of their own
      else if (![...value.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => theme.has(m[1]) || [...perMode.values()].some(map => map.has(tokenKey(m[1]))))) unread.push({ name, mode: first, text: name + ' ' + found.issue + '.', none: /^none$/i.test(value) })
    }
  }
  // A theme's own block says more than the pair does, so it keeps its value
  for (const { name, mode, text: value } of fills) {
    const values = perMode.get(mode) ?? new Map(), found = readValue(value)
    if (values.has(tokenKey(name))) continue
    perMode.set(mode, values)
    if (!('issue' in found)) values.set(tokenKey(name), found)
    else if (perMode.get(first)?.has(tokenKey(name))) unread.push({ name, mode, text: name + ' ' + found.issue + '.', none: /^none$/i.test(value) })
  }
  // `none` is a shadow only where the variable is one: another mode gives it a shadow, or a rule draws it as box-shadow. It's then
  // a shadow with nothing to see, so the token and its other modes come in
  const isShadow = (key: string, seen = new Set<string>()): boolean => !seen.has(key) && !!seen.add(key) && [...perMode.values()].some(values => {
    const entry = values.get(key)
    return entry?.type === 'shadow' || (typeof entry?.value === 'string' && !entry.type && isShadow(entry.value.slice(1, -1), seen))
  })
  for (const item of unread) {
    const key = tokenKey(item.name), values = perMode.get(item.mode)!
    if (item.none && !values.has(key) && (isShadow(key) || new RegExp('box-shadow\\s*:[^;{}]*var\\(\\s*' + item.name + '\\s*[,)]').test(text))) values.set(key, { type: 'shadow', value: { color: color('transparent'), ...Object.fromEntries(['offsetX', 'offsetY', 'blur', 'spread'].map(part => [part, { value: 0, unit: 'px' }])) } })
  }
  // A value another block of the same theme sets in a form Declar reads is no loss: shadcn's older @layer base block repeats
  // every color as a bare HSL triple under the newer :root's hsl() ones, and the first run said "62 values Declar couldn't
  // read" for colors that came in (journey sims round 1, S8). Check still names the older block (themeTwice).
  for (const item of unread) if (!perMode.get(item.mode)?.has(tokenKey(item.name))) issues.push(item.text)
  if (!first) first = [...perMode.keys()][0] ?? 'Default'
  // A bare :root next to a dark theme is the light one (shadcn/ui, Tailwind's dark variant, most apps).
  if (first === 'Default' && perMode.has('Dark') && !perMode.has('Light')) {
    perMode.set('Light', perMode.get('Default')!); perMode.delete('Default'); first = 'Light'
  }
  // :root holds what every theme shares, and each theme its own colors: a name only the themes set had no value in "Default", so it
  // was left out. The first theme that says nothing else than :root does, Light where there is one, is then the first mode
  const root = perMode.get('Default'), themes = [...perMode.keys()].filter(mode => mode !== 'Default').sort((a, b) => Number(b === 'Light') - Number(a === 'Light'))
  if (first === 'Default' && root && themes.length > 1) {
    const agrees = (mode: string) => [...perMode.get(mode)!].every(([key, found]) => !root.has(key) || JSON.stringify(root.get(key)) === JSON.stringify(found))
    const base = [...perMode.get(themes[0])!.keys()].some(key => !root.has(key) && themes.every(mode => perMode.get(mode)!.has(key))) ? themes.find(agrees) : undefined
    if (base) { perMode.set(base, new Map([...root, ...perMode.get(base)!])); perMode.delete('Default'); first = base }
  }
  // A name only the first theme's own block sets stays out: as the first mode's value it would count, and be exported, for the others too
  const sets = (mode: string, key: string) => perMode.get(mode)!.has(key) || unread.some(item => item.mode === mode && tokenKey(item.name) === key)
  for (const key of [...perMode.get(first)?.keys() ?? []]) if (!shared.has(key) && [...perMode.keys()].some(mode => !sets(mode, key))) {
    perMode.get(first)!.delete(key)
    issues.push(key + ' has a ' + first + ' value but no value in every other theme.')
  }
  // A type style whose letter spacing lives in its own em variable takes it in px, at its own size.
  for (const [typeVar, trackVar] of Object.entries(options.letterSpacing ?? {})) {
    const em = new RegExp(trackVar + '\\s*:\\s*(-?[\\d.]+)em').exec(text)
    for (const values of perMode.values()) {
      const style = values.get(tokenKey(typeVar))
      if (!em || style?.type !== 'typography') continue
      const value = style.value as { fontSize: { value: number } }
      style.value = { ...value, letterSpacing: { value: Number((parseFloat(em[1]) * value.fontSize.value).toFixed(3)), unit: 'px' } }
    }
    if (em) for (let i = issues.length - 1; i >= 0; i--) if (issues[i].startsWith(trackVar + ' ')) issues.splice(i, 1)
  }
  // An alias takes its type from what it points to.
  const all = new Map([...perMode.values()].flatMap(map => [...map]))
  const typeOf = (key: string, seen = new Set<string>()): string => {
    const entry = perMode.get(first)?.get(key) ?? all.get(key)
    if (!entry || seen.has(key)) return ''
    if (entry.type) return entry.type
    seen.add(key)
    return typeOf((entry.value as string).slice(1, -1), seen)
  }
  const tree = (map: Map<string, { type: string; value: unknown }>) => {
    const root: Record<string, any> = {}
    for (const [key, { value }] of [...map].sort(([a], [b]) => a.localeCompare(b))) {
      const [group, name] = key.includes('.') ? key.split(/\.(.*)/s) : [key, '']
      const node = { $type: typeOf(key) || undefined, $value: value }
      if (!name) root[group] = { ...root[group], $root: node }
      else root[group] = { ...root[group], [name]: node }
    }
    return root
  }
  const modes = [first, ...[...perMode.keys()].filter(mode => mode !== first)]
  // One mode is a plain token file: a resolver modifier needs two or more contexts.
  if (modes.length === 1) return { resolver: tree(perMode.get(first) ?? new Map()), modes: [], base: first, issues }
  const resolver = {
    version: '2025.10',
    name: options.name ?? 'Tokens',
    sets: { tokens: { sources: [tree(perMode.get(first) ?? new Map())] } },
    modifiers: { mode: { contexts: Object.fromEntries(modes.map(mode => [mode, mode === first ? [] : [tree(perMode.get(mode)!)]])), default: first } },
    resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }]
  }
  return { resolver, modes, issues }
}
