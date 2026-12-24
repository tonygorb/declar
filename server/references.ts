// Start from references: what Declar can measure from a link before the agent drafts a system. The agent has no browser and
// no eyes (it runs with Declar's tools only), so Declar reads the page's own colors, fonts and corner radii and hands them over as data.
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import type { Reference } from '../shared/workspace.ts'
import openFonts from '../shared/open-fonts.json' with { type: 'json' }

export type LinkFacts = {
  url: string; title?: string; themeColor?: string
  /** source: the custom property the color is declared in, or the element of the site's own chrome that uses it */
  colors: { hex: string; uses: number; source?: string; theme?: string }[]
  variables: Record<string, string>
  /** The theme each variable is declared for, where its rule names one */
  themes?: Record<string, string>
  fonts: Font[]
  /** The day Declar read the page */
  read?: string
  radii: { value: string; uses: number }[]
  /** box-shadow values the page writes out: the references' elevation */
  shadows?: { value: string; uses: number }[]
  note?: string
}

/** A font a page sets. own: no open license (the site's own files, or a paid service such as Adobe Fonts): the person can't use it
 *  in their app. role: what the site sets it for, from its custom property or element (--font-display, h1, code). generic: the
 *  generic family its stack falls back to, which the closest open font matches. source: where it is set, as the site writes it. */
export type Font = { name: string; uses: number; own?: true; role?: 'display' | 'body' | 'mono'; generic?: 'serif' | 'sans-serif' | 'monospace'; source?: string }

// #rgb and #rgba double each digit (Linear's --mask-ease #0003 is black, not #0003)
const hex6 = (hex: string) => '#' + (hex.length === 4 || hex.length === 5 ? [...hex.slice(1, 4)].map(c => c + c).join('') : hex.slice(1, 7)).toLowerCase()
const channel = (n: string) => Math.max(0, Math.min(255, Math.round(parseFloat(n)))).toString(16).padStart(2, '0')
const top = <T extends string>(counts: Map<T, number>, n: number) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, n)
const bump = <T extends string>(counts: Map<T, number>, key: T) => counts.set(key, (counts.get(key) ?? 0) + 1)

// Only the site's own chrome and variables are its look (build questions, 13 Dec 11:55; walkthrough B1 took Coinbase's blue from a
// customer card on linear.app and a red from an illustration). A color counts when a custom property declares it, or when a rule
// for the page's chrome (body, header, nav, links, buttons, inputs, headings) writes it. Inline styles, SVG and anything a logo,
// customer story or illustration rule draws are never sources.
const chrome = /(^|[\s>+~,(])(:root|html|body|header|nav|main|footer|aside|a|button|input|textarea|select|label|h[1-6]|p|dialog)(?![\w-])|\.(btn|button|nav|navbar|header|footer|menu|link|input|field|tab)s?(?![\w-])/i
const decoration = /(^|[^\w-])(svg|path|circle|rect|img|picture|video|canvas)(?![\w-])|logo|customer|testimonial|illustration|partner|case-?stud|stor(y|ies)|showcase|marquee/i
const colorRe = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(\s*\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3}\s*(?:[,/]\s*[\d.]+%?)?\s*\)/gi
function hexOf(text: string) {
  if (text.startsWith('#')) return hex6(text)
  const m = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*([\d.]+%?))?\s*\)/i.exec(text)
  if (!m || (m[4] !== undefined && parseFloat(m[4]) < 1)) return undefined
  return '#' + channel(m[1]) + channel(m[2]) + channel(m[3])
}

/** The text of each <style> block, found with indexOf: an unclosed tag never makes the scan quadratic. */
function styleBlocks(html: string) {
  const lower = html.toLowerCase(), blocks: string[] = []
  for (let at = lower.indexOf('<style'); at !== -1; at = lower.indexOf('<style', at)) {
    const open = lower.indexOf('>', at), close = open === -1 ? -1 : lower.indexOf('</style>', open)
    if (close === -1) break
    blocks.push(html.slice(open + 1, close))
    at = close + 8
  }
  return blocks
}
/** CSS without its comments, in one pass; an unclosed comment runs to the end, as in a browser */
function withoutComments(css: string) {
  let out = '', at = 0
  for (let open = css.indexOf('/*'); open !== -1; open = css.indexOf('/*', at)) {
    out += css.slice(at, open)
    const close = css.indexOf('*/', open + 2)
    if (close === -1) return out
    at = close + 2
  }
  return out + css.slice(at)
}

/** The innermost rules of a stylesheet (inside @media too), in one pass: a remote page's CSS is never matched with a
 *  backtracking pattern that could take quadratic time. */
export function cssRules(css: string) {
  const rules: { selector: string; body: string }[] = []
  const open: { start: number; at: number; nested: boolean }[] = []
  let boundary = 0
  for (let i = 0; i < css.length; i++) {
    const c = css.charCodeAt(i)
    if (c === 123) { if (open.length) open[open.length - 1].nested = true; open.push({ start: boundary, at: i, nested: false }); boundary = i + 1 }
    else if (c === 125) {
      const block = open.pop()
      if (block && !block.nested) rules.push({ selector: css.slice(block.start, block.at).trim(), body: css.slice(block.at + 1, i) })
      boundary = i + 1
    }
  }
  return rules
}

/** The colors, custom properties, fonts and radii a page's HTML and stylesheets write out. Pure, so it is tested without a network. */
export function extractFacts(url: string, html: string, sheets: string[]): LinkFacts {
  const css = withoutComments([...styleBlocks(html), ...sheets].join('\n'))
  const colors = new Map<string, number>(), radii = new Map<string, number>(), shadows = new Map<string, number>()
  const sources = new Map<string, string>()
  const variables: Record<string, string> = {}
  const declared = new Map<string, string>()  // custom property -> hex
  const all = cssRules(css)
  const rules = all.filter(rule => !/^@font-face/i.test(rule.selector))
  const colorVariables = new Map<string, string>()
  // The theme a variable is declared for, from its rule's selector ([data-theme=dark], .dark, .theme-light)
  const themes: Record<string, string> = {}
  const themeOf = (selector: string) => /\bdark\b/i.test(selector) ? 'dark' : /\blight\b/i.test(selector) ? 'light' : undefined
  for (const { selector, body } of rules) {
    if (decoration.test(selector)) continue
    // Declarations split without a regex: a pattern over the whole body took 33 s on a 1 MB run of dashes
    for (const { prop, value } of declarations(body)) {
      if (!/^--[\w-]+$/.test(prop) || !/^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\))$/i.test(value)) continue
      const name = prop
      // At most 5,000 distinct names, so a huge sheet can't make the ranking below slow
      if (!colorVariables.has(name) && colorVariables.size < 5000) colorVariables.set(name, value)
      const theme = themeOf(selector)
      if (theme && !themes[name] && Object.keys(themes).length < 5000) themes[name] = theme
      const hex = hexOf(value)
      if (hex) { bump(colors, hex); if (!sources.get(hex)?.startsWith('--')) sources.set(hex, name); if (!declared.has(name)) declared.set(name, hex) }
    }
  }
  // Every color variable the site declares, the most referenced first, up to 150: linear.app declares 102, and the one it calls
  // --color-accent is referenced twice, so a cap on the first 40 declared lost it (usability rerun b1-02fd62c)
  const references = new Map<string, number>()
  for (const m of css.matchAll(/var\(\s*(--[\w-]+)/g)) bump(references, m[1])
  // Array sort is stable, so ties keep the order they were declared in
  for (const name of [...colorVariables.keys()].sort((a, b) => (references.get(b) ?? 0) - (references.get(a) ?? 0)).slice(0, 150)) variables[name] = colorVariables.get(name)!
  for (const { selector, body } of rules) {
    if (decoration.test(selector)) continue
    // The element: the first selector in the list that is chrome, as the site writes it
    const element = selector.split(',').map(one => one.trim()).find(one => chrome.test(one))?.slice(0, 60)
    if (!element) continue
    for (const decl of body.split(';')) {
      const [prop, ...rest] = decl.split(':')
      if (!prop || prop.trim().startsWith('--')) continue
      const value = rest.join(':')
      for (const m of value.matchAll(colorRe)) { const hex = hexOf(m[0]); if (hex) { bump(colors, hex); if (!sources.has(hex)) sources.set(hex, element) } }
      // A chrome rule that reads a variable counts as a use of its color
      for (const m of value.matchAll(/var\(\s*(--[\w-]+)/g)) { const hex = declared.get(m[1]); if (hex) bump(colors, hex) }
    }
  }
  const fonts = readFonts(css, html, all)
  // box-shadow found without a regex, as declarations() reads (f74e6c8): \s*!important\s*$ over a long run of spaces took 25 s
  for (const value of boxShadows(css)) { if (value && !/^(none|inherit|initial|unset|revert)$/i.test(value) && !/^var\(/i.test(value)) bump(shadows, value) }
  // A pill is written as any huge number (vercel.com: 2147483647px); it reads as one pill radius, 9999px, not as a size
  // (journey sims round 3, Rae: the draft's control radius read 2147483647)
  for (const m of css.matchAll(/border-radius\s*:\s*(\d+(?:\.\d+)?)(px|rem)/gi)) bump(radii, Number(m[1]) * (m[2].toLowerCase() === 'rem' ? 16 : 1) >= 9999 ? '9999px' : m[1] + m[2])
  const lower = html.toLowerCase(), titleAt = lower.indexOf('<title'), titleOpen = titleAt === -1 ? -1 : lower.indexOf('>', titleAt), titleClose = titleOpen === -1 ? -1 : lower.indexOf('</title>', titleOpen)
  const title = titleClose === -1 ? undefined : html.slice(titleOpen + 1, titleClose).replace(/\s+/g, ' ').trim().slice(0, 120) || undefined
  const themeColor = tagsOf(html, 'meta').map(tag => { const at = tag.search(/name=["']theme-color["']/i); return at < 0 ? undefined : /content=["']([^"']+)["']/i.exec(tag.slice(at))?.[1] }).find(Boolean)
  return {
    url, ...(title ? { title } : {}), ...(themeColor ? { themeColor } : {}),
    colors: top(colors, 16).map(([hex, uses]) => ({ hex, uses, ...(sources.has(hex) ? { source: sources.get(hex) } : {}), ...(themes[sources.get(hex) ?? ''] ? { theme: themes[sources.get(hex)!] } : {}) })), variables,
    ...(Object.keys(variables).some(name => themes[name]) ? { themes: Object.fromEntries(Object.keys(variables).filter(name => themes[name]).map(name => [name, themes[name]])) } : {}),
    fonts, radii: top(radii, 5).map(([value, uses]) => ({ value, uses })), shadows: top(shadows, 5).map(([value, uses]) => ({ value, uses }))
  }
}

// Not a family: the generic keywords, and the system UI font, which a page asks for by these names (it is kept as system-ui)
const keywords = /^(sans-serif|serif|monospace|cursive|fantasy|math|inherit|initial|unset|revert|revert-layer|ui-serif|ui-monospace|ui-rounded|[\w -]*emoji|segoe ui symbol)$/i
const systemUi = /^(-apple-system[\w-]*|blinkmacsystemfont|system-ui|ui-sans-serif)$/i
// Fonts that come with the person's computer: a stack that names one sets a real family, but not one the site owns
const systemFonts = /^(arial( narrow)?|helvetica( neue)?|georgia|times( new roman)?|verdana|tahoma|trebuchet ms|courier( new)?|segoe ui( variable)?|sf pro( text| display| rounded)?|sf mono|sfmono-regular|menlo|monaco|consolas|lucida grande|avenir( next)?|futura|gill sans|optima|palatino( linotype)?|baskerville|didot|hoefler text|system-ui)$/i
// Icon fonts draw icons, not text
const iconFont = /icons?\b|symbols|awesome|fontello|icomoon|glyphicons|^slick$/i
const openHost = /fonts\.gstatic\.com|fonts\.googleapis\.com|fonts\.bunny\.net|fontsource/i
const familiesOf = (stack: string) => stack.split(',').map(one => one.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean)
const genericOf = (stack: string): Font['generic'] => {
  const names = familiesOf(stack).map(name => name.toLowerCase())
  return names.some(name => name === 'monospace' || name === 'ui-monospace') ? 'monospace' : names.includes('serif') || names.includes('ui-serif') ? 'serif' : names.some(name => ['sans-serif', 'system-ui', 'ui-sans-serif', '-apple-system'].includes(name)) ? 'sans-serif' : undefined
}
// A role is read from a custom property's name (--font-display), or from a rule for one plain element (h1, body, code)
const roleOf = (where: string): Font['role'] =>
  /mono|code|(^|[^\w-])(pre|kbd|samp)(?![\w-])/i.test(where) ? 'mono'
  : /display|heading|headline|title|(^|[^\w-])h[1-6](?![\w-])/i.test(where) ? 'display'
  : /body|text|copy|base|sans|primary|regular|default|main|font-?family$|(^|[^\w-])(html|body|:root|p)(?![\w-])/i.test(where) ? 'body' : undefined

/** A rule body's declarations, split without a regex, each at most 2,000 characters (a longer one is no font a page sets):
 *  a remote page's CSS is never matched with a pattern that could take quadratic time. */
function declarations(body: string) {
  const out: { prop: string; value: string }[] = []
  for (const decl of body.split(';')) {
    const at = decl.indexOf(':')
    if (at === -1 || decl.length > 2000) continue
    let value = decl.slice(at + 1).trim()
    if (value.toLowerCase().endsWith('!important')) value = value.slice(0, -10).trim()
    out.push({ prop: decl.slice(0, at).trim(), value })
  }
  return out
}
/** Every box-shadow value a stylesheet writes, found with indexOf: the text after "box-shadow:" up to the next ; or }, at most
 *  2,000 characters, !important cut with endsWith, spaces collapsed. Linear on any input. */
function boxShadows(css: string) {
  const out: string[] = [], lower = css.toLowerCase()
  for (let at = lower.indexOf('box-shadow'); at !== -1; at = lower.indexOf('box-shadow', at + 10)) {
    const before = lower[at - 1]
    if (before && /[\w-]/.test(before)) continue
    let i = at + 10
    while (i < css.length && i - at < 2000 && /\s/.test(css[i])) i++
    if (css[i] !== ':') continue
    // Looked for in the next 2,000 characters only, so many unclosed box-shadows can't each scan to the end
    const window = css.slice(i + 1, i + 2002), semi = window.indexOf(';'), brace = window.indexOf('}')
    const end = Math.min(semi === -1 ? Infinity : semi, brace === -1 ? Infinity : brace)
    if (end === Infinity && i + 2002 < css.length) continue
    let value = window.slice(0, end === Infinity ? window.length : end).trim()
    if (value.toLowerCase().endsWith('!important')) value = value.slice(0, -10)
    out.push(value.split(/\s+/).filter(Boolean).join(' '))
  }
  return out
}
/** The family list in a font shorthand: the words after the size and any /line-height (500 16px/1.5 "Inter", sans-serif) */
function shorthandFamily(value: string) {
  const words = value.split(/\s+/), size = words.findIndex(word => /^[\d.]+(px|rem|em|%|pt|vw|vh)(\/|$)/i.test(word))
  if (size === -1) return undefined
  let rest = words.slice(size + 1)
  if (!words[size].includes('/') && rest[0]?.startsWith('/')) rest = rest[0] === '/' ? rest.slice(2) : rest.slice(1)
  return rest.join(' ') || undefined
}

/** The font families a page sets, the most used first, up to 5. A family counts each time a rule sets it, directly or through a
 *  custom property: studio.example writes font-family:var(--font-display) 30 times and "Season Mix" once, inside --font-display.
 *  The families an @font-face rule declares are not uses. */
function readFonts(css: string, html: string, all: { selector: string; body: string }[]): Font[] {
  const faces = all.filter(rule => /^@font-face$/i.test(rule.selector)), rules = all.filter(rule => !/^@/.test(rule.selector) || /^@(media|supports|layer|container)/i.test(rule.selector))
  // Custom properties that hold a font stack (--font-body: "Season Sans", ui-sans-serif, sans-serif)
  const stacks = new Map<string, string>()
  for (const { body } of rules) for (const decl of declarations(body)) {
    if (decl.prop.startsWith('--') && /font|family|typeface/i.test(decl.prop) && !/size|weight|feature|variation|leading|tracking|line|style|smooth|optical|stretch/i.test(decl.prop) && !stacks.has(decl.prop)) stacks.set(decl.prop, decl.value)
  }
  // A stack read through its custom properties, a few levels deep; the property that names the family is its source
  const resolve = (stack: string, depth = 0): { stack: string; via?: string } => {
    const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^]*))?\)\s*(,[^]*)?$/i.exec(stack.trim())
    if (!m || depth > 3) return { stack }
    const inner = stacks.get(m[1])
    const found = inner ? resolve(inner, depth + 1) : m[2] ? resolve(m[2], depth + 1) : { stack: '' }
    return { stack: found.stack, via: found.via ?? (inner ? m[1] : undefined) }
  }
  const found = new Map<string, Font>(), byName = new Set<string>()
  const use = (rawStack: string, where: string, shorthand = false) => {
    // A font shorthand: the family follows the size, written out (font: 500 16px/1.5 var(--font-body)) or held in a custom
    // property (GitHub's --text-body-shorthand-small); a var() that holds only a family list (font: var(--font-display)) is that list
    const written = shorthand ? shorthandFamily(rawStack) : undefined
    const resolved = resolve(written ?? rawStack), via = resolved.via
    const stack = shorthand && !written ? shorthandFamily(resolved.stack) ?? (via ? resolved.stack : '') : resolved.stack
    const listed = familiesOf(stack)[0], first = listed && systemUi.test(listed) ? 'system-ui' : listed
    if (!first || /^var\(|[<>\\]/i.test(first) || keywords.test(first) || iconFont.test(first)) return
    const name = openFont(first) ?? first, key = name.toLowerCase()
    const font = found.get(key) ?? { name, uses: 0 }
    font.uses++
    // A custom property's name says the role better than the first rule that happens to set the family
    const role = via ? roleOf(via) : /^(html|body|:root|p|h[1-6]|code|pre|kbd|samp)$/i.test(where) ? roleOf(where) : undefined
    if (role && (!font.role || (via && !byName.has(key)))) { font.role = role; if (via) byName.add(key) }
    font.generic ??= genericOf(stack)
    font.source ??= (via ?? where).slice(0, 60)
    found.set(key, font)
  }
  for (const { selector, body } of rules) {
    // KaTeX and MathJax set their own math fonts: a library's, not the site's
    if (decoration.test(selector) || /katex|mathjax|mjx-/i.test(selector)) continue
    const where = selector.split(',')[0].trim().slice(0, 200)
    for (const { prop, value } of declarations(body)) {
      const name = prop.toLowerCase()
      if (name === 'font-family') use(value, where)
      // The font shorthand: the family follows the size (font: 500 16px/1.5 "Inter", sans-serif), or it is one var()
      else if (name === 'font') use(value, where, true)
    }
  }
  // Google Fonts links name their families in the URL: css2 repeats family= for each one, the old css API joins them with |
  for (const m of (html + '\n' + css).matchAll(/fonts\.googleapis\.com\/css2?\?[^"'\s)>]+/gi)) {
    for (const param of m[0].replaceAll('&amp;', '&').split(/[?&]/).filter(part => /^family=/i.test(part))) {
      for (const family of decodeURIComponent(param.slice(7)).split('|')) {
        const name = openFont(family.split(':')[0].replace(/\+/g, ' ')) ?? family.split(':')[0].replace(/\+/g, ' ')
        if (name && !found.has(name.toLowerCase())) found.set(name.toLowerCase(), { name, uses: 1, source: 'Google Fonts link' })
      }
    }
  }
  // Open to use: a family Google Fonts publishes under an open license (Linear self-hosts "Inter Variable", which is Inter), or one
  // an @font-face loads from an open host. Any other family is the site's own or licensed privately (Adobe Fonts, a foundry).
  const openServed = new Set(faces.filter(face => openHost.test(/src\s*:([^;]*)/i.exec(face.body)?.[1] ?? '')).map(face => familiesOf(/font-family\s*:\s*([^;]+)/i.exec(face.body)?.[1] ?? '')[0]?.toLowerCase()))
  return [...found.values()].sort((a, b) => b.uses - a.uses).slice(0, 5)
    .map(font => ({ name: font.name, uses: font.uses, ...(!openFont(font.name) && !openServed.has(font.name.toLowerCase()) && !systemFonts.test(font.name) ? { own: true as const } : {}), ...(font.role ? { role: font.role } : {}), ...(font.generic ? { generic: font.generic } : {}), ...(font.source ? { source: font.source } : {}) }))
}

const openByName = new Map(Object.keys(openFonts.fonts).map(name => [name.toLowerCase(), name]))
/** The Google Fonts family a site's font name is (case-insensitive), with a Variable, VF or Display suffix taken off only when
 *  the name itself isn't a family and the base is: "Inter Variable" is Inter, "Inter Tight" stays Inter Tight. */
export function openFont(name: string): string | undefined {
  let current = name.trim().replace(/^["']|["']$/g, '')
  for (;;) {
    // Adobe Fonts and some sites write the family in kebab case: source-code-pro is Source Code Pro
    // and some in camel case: SourceCodePro is Source Code Pro (only when that is a family: polySans is not Poly)
    const found = openByName.get(current.toLowerCase()) ?? openByName.get(current.toLowerCase().replace(/[-_]+/g, ' ')) ?? openByName.get(current.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    if (found) return found
    const base = current.replace(/[\s_-]+(variable|vf|display)$/i, '')
    if (base === current) return undefined
    current = base
  }
}

/** A page's tags of one kind, found in one pass: a page can hold any number that never close */
export function tagsOf(html: string, name: 'link' | 'meta') {
  const start = new RegExp('<' + name + '\\b', 'gi'), out: string[] = []
  for (let found = start.exec(html); found; found = start.exec(html)) {
    const end = html.indexOf('>', found.index)
    if (end < 0) break
    out.push(html.slice(found.index, end + 1)); start.lastIndex = end + 1
  }
  return out
}

const closed = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) closed.addSubnet(net, bits, 'ipv4')
// This computer, the local networks, and the ranges that carry an IPv4 address inside, which could be any of the above
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) closed.addSubnet(net, bits, 'ipv6')
export const privateAddress = (address: string) => closed.check(address.replace(/%.*$/, ''), isIP(address) === 6 ? 'ipv6' : 'ipv4')

/** A link is read only if it is a public web address: Declar runs on the person's computer, so it never reaches into their network. */
export async function publicUrl(text: string) {
  const url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : 'https://' + text.trim())
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https links can be read.')
  if (url.username || url.password) throw new Error('Remove the sign-in from this link.')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map(entry => entry.address)
  if (!addresses.length || addresses.some(privateAddress)) throw new Error('Declar reads public web pages only.')
  return url
}

async function get(text: string, limit: number, signal: AbortSignal, hops = 0): Promise<{ url: URL; body: string }> {
  // Tests only (the safe env): a site's pages from a folder, so no test ever reaches the network. <host><path>.html or .css, or
  // <host>.status with the code the page answers (openai.com.status holding 403)
  if (process.env.DECLAR_SAFE_ENV && process.env.DECLAR_SITES) return standIn(text, limit)
  const url = await publicUrl(text)
  const res = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'Declar (design system drafts)', Accept: 'text/html,text/css,*/*' } })
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (hops >= 3) throw new Error('This link redirects too many times.')
    return get(new URL(res.headers.get('location')!, url).href, limit, signal, hops + 1)
  }
  if (!res.ok) throw new Error('The page answered ' + res.status + '.')
  const reader = res.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (reader) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.length
    if (size > limit) { await reader.cancel(); break }
    chunks.push(part.value)
  }
  return { url, body: Buffer.concat(chunks).toString('utf8') }
}

/** Reads one link: the page, then up to three of its stylesheets. Failing to read a stylesheet is not a failure; the page's own styles still count. */
// A site splits its CSS into many sheets and declares its colors in any of them: linear.app links 51 and declares --color-accent and
// --color-brand-bg in the 39th (465 KB in all, read once on 13 Dec with OK). Reading only the first 3 found no colors at all.
// So every linked sheet is read, up to 80, 1 MB each and 6 MB together, 6 at a time, within 20 seconds; what doesn't fit is skipped.
export const sheetLimits = { count: 80, each: 1_000_000, total: 6_000_000, together: 6, seconds: 20 }
export const stylesheetHrefs = (html: string) => tagsOf(html, 'link').filter(tag => /rel=["']?stylesheet/i.test(tag)).map(tag => /href=["']([^"']+)["']/i.exec(tag)?.[1]).filter((href): href is string => !!href)
/** The page's stylesheets in their order, read within the limits; a sheet that fails or doesn't fit is left out */
export async function readSheets(hrefs: string[], read: (href: string, limit: number, signal: AbortSignal) => Promise<string>, signal: AbortSignal) {
  const within = AbortSignal.any([signal, AbortSignal.timeout(sheetLimits.seconds * 1000)])
  const list = hrefs.slice(0, sheetLimits.count), out: (string | undefined)[] = new Array(list.length)
  let next = 0, total = 0
  const worker = async () => {
    while (next < list.length && !within.aborted) {
      const at = next++
      try {
        const body = await read(list[at], sheetLimits.each, within)
        if (total + body.length > sheetLimits.total) continue
        total += body.length; out[at] = body
      } catch { /* This stylesheet could not be read; the others still count. */ }
    }
  }
  await Promise.all(Array.from({ length: sheetLimits.together }, worker))
  return out.filter((body): body is string => body !== undefined)
}
async function standIn(text: string, limit: number) {
  const { existsSync, readFileSync } = await import('node:fs')
  const url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : 'https://' + text.trim())
  const base = process.env.DECLAR_SITES + '/' + url.hostname, path = url.pathname.replace(/\/$/, '').replace(/[^\w.-]/g, '_')
  if (existsSync(base + '.status')) throw new Error('The page answered ' + readFileSync(base + '.status', 'utf8').trim() + '.')
  const file = [base + path, base + path + '.html', base + '.html'].find(f => existsSync(f) && !f.endsWith('/'))
  if (!file) throw new Error('The page answered 404.')
  return { url, body: readFileSync(file, 'utf8').slice(0, limit) }
}

export async function readLink(link: string, signal: AbortSignal): Promise<LinkFacts> {
  const page = await get(link, 1_500_000, signal)
  const sheets = await readSheets(stylesheetHrefs(page.body), async (href, limit, within) => (await get(new URL(href, page.url).href, limit, within)).body, signal)
  const facts = { ...extractFacts(page.url.href, page.body, sheets), read: new Date().toISOString().slice(0, 10) }
  if (!facts.colors.length && !Object.keys(facts.variables).length) facts.note = 'No colors were written out in this page’s HTML or stylesheets (it may draw them with scripts).'
  return facts
}

export const label = (reference: Reference) => reference.kind === 'link' ? reference.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : reference.name
