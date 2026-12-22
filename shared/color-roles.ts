// D118 (design sc-std-change, sc-std-change-applied; research/declar-standard.md section 6): "Make tokens from them" for the colors
// an app writes only in its Tailwind classes. Declar's agent names each color's role from how the app uses it; this turns its
// names into one change, keeping every value exact so nothing moves on screen:
// - a token per role, with the palette's own value (Tailwind's theme.css), in every mode;
// - the stylesheet lines shadcn's theming docs give a new token: --name under :root and .dark, --color-name in @theme inline;
// - every class that writes the color, pointed at the role (text-orange-500 → text-brand).
// A color used once or twice stays a class (Check lists it). A color whose uses disagree is a question for the person, and the
// change can't be applied until every question is answered.
import { readValue } from './css-tokens.ts'
import { cssName, type Change, type Draft, type Token } from './system.ts'
import type { CodeValue } from './standard.ts'

export type ColorRole = { name: string; value: string; uses: string; classes: number; /** The palette's own value, for its swatch */ css: string; /** D124: a color typed out (#9BDF26), counted in places, not classes */ typed?: true }
export type ColorQuestion = { value: string; text: string; css?: string; /** D124: a question about text sizes, the classes it asks about */ sizes?: string[] }
/** D124 (sc-clean-change): a pixel size written in classes, named: text-[11px] becomes text-caption */
export type SizeRole = { name: string; value: string; px: string; classes: number }
/** D124: copies of one look, merged onto the app's own component; places is how many copies the change replaces */
export type CopyGroup = { title: string; where: string; into: string; places: number }
export type ComponentEdit = { path: string; what: string; unit: string }
export type ColorRoles = { kind: 'color-roles'; thread?: string; roles: ColorRole[]; /** Classes that read a token of another shade, as the person asked: these places change on screen */ merged?: { value: string; into: string; classes: number; /** Both colors, before and after (none on a change drafted before 22 Dec) */ css?: string; intoCss?: string }[]; /** The stylesheet's blocks this change adds lines to */ blocks?: string[]; questions: ColorQuestion[]; stay: string[]; kept?: string[]
  /** D124 Clean up: text sizes named, copies merged, and what was left alone, in the agent's words */ sizes?: SizeRole[]; copies?: CopyGroup[]; components?: ComponentEdit[]; note?: string
  /** An outside agent's draft (D119, sc-agent-draft): who, and the calls it made before proposing */ agent?: string; calls?: string[] }
export type Source = { path: string; text: string }

export const utility = '(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow|inset-shadow|inset-ring)'
export const markup = /\.(tsx|jsx|mdx|html|vue|svelte|astro)$/
/** How a color's uses read, in words: "fills 6, text 6, lines 7" */
export const usesText = (kinds: Record<string, number> = {}) => Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
  const word = k === 'fill' ? 'fills' : k === 'line' ? 'lines' : k === 'placeholder' ? 'placeholders' : k === 'hover fill' ? 'hover fills' : k === 'hover text' ? 'hover text' : k === 'hover line' ? 'hover lines' : k
  // One of a kind reads as a count first, as the frame writes it: "text 19, 1 fill"
  return n === 1 ? '1 ' + k : word + ' ' + n }).join(', ')

/** Where new lines go inside a block: the first block whose selector matches, outside @layer and @media. `at` is a place in the
 *  text, never a line, because a block can open and close on one line, or share a line with the next rule (22 Dec: the lines went
 *  after `:root { … }`, which broke the rule under it). Comments and strings are blanked first, so their braces and semicolons
 *  don't count. */
type Spot = { at: number; indent: string; /** The last declaration has no semicolon yet: it goes here */ semicolon?: number; /** The block closes on this line: its brace moves to a line of its own, without the spaces before it */ closes?: { spaces: number } }
function spotIn(css: string, match: (selector: string) => boolean): Spot | undefined {
  const text = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, m => m.replace(/[^\n]/g, m[0] === '/' ? ' ' : '_'))
  const stack: { selector: string; open: number }[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') { stack.push({ selector: text.slice(start, i).trim().split('\n').pop()!.trim(), open: i }); start = i + 1 }
    else if (c === ';') start = i + 1
    else if (c === '}') {
      start = i + 1
      const block = stack.pop()
      if (!block || !match(block.selector) || stack.some(s => /^@(layer|media)/.test(s.selector))) continue
      const last = block.open + 1 + text.slice(block.open + 1, i).trimEnd().length
      // Nothing in it
      if (last === block.open + 1) continue
      const semicolon = /[;}]/.test(text[last - 1]) ? undefined : last
      const line = css.lastIndexOf('\n', last - 1) + 1, end = css.indexOf('\n', last)
      const before = css.slice(0, i).trimEnd().length, closes = end < 0 || end > i ? { spaces: i - before } : undefined
      // The line's own indent, or two spaces past the block's when its first declaration shares the block's line
      const own = /^[ \t]*/.exec(css.slice(line))![0]
      return { at: closes ? before : css[end - 1] === '\r' ? end - 1 : end, indent: line <= block.open ? own + '  ' : own, ...(semicolon === undefined ? {} : { semicolon }), ...(closes ? { closes } : {}) }
    }
  }
  return undefined
}
/** Text put in at places in a file, as the edits of the lines they fall in */
type Insert = { at: number; text: string; /** Characters after `at` the text replaces */ drop?: number }
function lineEdits(css: string, inserts: Insert[]) {
  const byLine = new Map<number, Insert[]>()
  for (const item of inserts) { const line = css.slice(0, item.at).split('\n').length; byLine.set(line, [...(byLine.get(line) ?? []), item]) }
  const lines = css.split(/\r?\n/)
  return [...byLine].map(([line, items]) => {
    const from = line === 1 ? 0 : css.split('\n', line - 1).join('\n').length + 1
    let after = lines[line - 1]
    // Last place first, so the places before it stay right; at one place, the first one given comes first
    for (const item of items.map((item, i) => ({ ...item, i })).sort((a, b) => b.at - a.at || b.i - a.i)) after = after.slice(0, item.at - from) + item.text + after.slice(item.at - from + (item.drop ?? 0))
    return { line, before: lines[line - 1], after }
  }).sort((a, b) => a.line - b.line)
}
/** New lines at the end of a block */
const linesIn = (spot: Spot, lines: string[]): Insert[] => {
  const outer = spot.indent.slice(0, Math.max(0, spot.indent.length - 2))
  return [...(spot.semicolon === undefined ? [] : [{ at: spot.semicolon, text: ';' }]),
    { at: spot.at, text: lines.map(line => '\n' + spot.indent + line).join('') + (spot.closes ? '\n' + outer : ''), ...(spot.closes ? { drop: spot.closes.spaces } : {}) }]
}

/** The one change: tokens, the stylesheet's new lines and the class swaps. Throws, in words the agent can act on, when a name breaks the rules. */
export type CodeEdit = { path: string; line: number; before: string; after: string }
export type CleanupInput = {
  /** Colors typed out in the code (#9BDF26), each with its role, its uses in words, and files left as they are (an email template) */
  typed?: { value: string; name: string; uses: string; keep?: string[] }[]
  /** Pixel text sizes in classes (text-[11px]), each with its name */
  sizes?: { value: string; name: string }[]
  /** Copies of one look, each replaced by the app's own component: the agent's edits, one per copy */
  copies?: { title: string; where: string; into: string; edits: CodeEdit[] }[]
  /** Edits to the component itself that the copies need, by file: what they add (one new variant, pill) and how much (+1 variant) */
  component?: { path: string; what: string; unit: string; edits: Omit<CodeEdit, 'path'>[] }[]
  note?: string
}
/** A color that would read the same at rest and on hover, when it didn't before: orange-600 with an orange-700 hover, both made
 *  brand-hover (test round 9, Gus and Theo: the login button lost its hover while the answer said it got lighter) */
export function hoverLost(before: string, after: string) {
  const pairs = (line: string) => [...line.matchAll(/(?<![\w:-])(bg|text|border)-([\w-]+)(?![\w-])/g)].flatMap(rest => new RegExp('(?<![\\w-])hover:' + rest[0] + '(?![\\w-])').test(line) ? [rest[0]] : [])
  const was = pairs(before), now = pairs(after)
  return now.length > was.length ? now.find(name => !was.includes(name)) : undefined
}
export function colorRolesDraft(input: { names: { value: string; name: string }[]; merge?: { value: string; into: string }[]; questions: ColorQuestion[]; title?: string; why?: string } & CleanupInput, colors: CodeValue[], sources: Source[], stylesheet: Source, modes: string[], taken: (name: string) => boolean, colorOf: (name: string, mode?: string) => string | undefined = () => undefined): { draft: Draft; origin: ColorRoles } {
  const byKey = new Map(colors.map(c => [c.key, c]))
  const typedIn = input.typed ?? [], sizesIn = input.sizes ?? [], copiesIn = input.copies ?? []
  const seen = new Set<string>()
  const named = (name: string) => {
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) throw new Error(name + ' isn’t a name a class can use: lowercase words joined by hyphens, such as ink-muted.')
    if (seen.has(name) || taken(name)) throw new Error(name + ' is taken. Pick another name.')
    // A variable the code already sets or reads holds a look of its own: setting it here would repaint those places (22 Dec)
    if (sources.some(f => new RegExp('(?<![\\w-])' + cssName(name) + '(?![\\w-])').test(f.text))) throw new Error('The code already uses ' + cssName(name) + '. Pick another name.')
    seen.add(name)
  }
  for (const { value, name } of input.names) {
    const color = byKey.get(value)
    if (!color) throw new Error(value + ' isn’t a color your classes use outside the system. Name only the colors in the code only.')
    // Asked for by the person (a title says so), a color used once can have a name too: "no orange left" stopped at two classes
    // (test round 9, Priya)
    if (color.uses < 3 && !input.title) throw new Error(value + ' is used ' + color.uses + (color.uses === 1 ? ' time' : ' times') + ': a color used once or twice stays a class.')
    named(name)
    if (input.names.filter(n => n.value === value).length > 1) throw new Error(value + ' has two names. Give it one, or ask the person.')
  }
  // Two shades made one, or a last stray class pointed at the brand, when the person asks for it (test round 9: Dana's grays, Theo's
  // and Priya's login button): the class reads a token that holds another color, so it changes on screen and the change says so
  const mergeIn = input.merge ?? []
  for (const { value, into } of mergeIn) {
    if (!byKey.has(value)) throw new Error(value + ' isn’t a color your classes use outside the system.')
    if (input.names.some(n => n.value === value)) throw new Error(value + ' has a name in this change already. Name it or merge it, not both.')
    if (!input.names.some(n => n.name === into) && !colorOf(into)) throw new Error(into + ' isn’t a color token. Merge into a token the system has, or one this change names.')
    if (!input.title || !input.why) throw new Error('A merge changes colors on screen: give a title and a why that say which color becomes which.')
  }
  // D124: what the code writes by hand, read the way the swaps below read it
  const own = sources.filter(source => source.path !== stylesheet.path)
  const hexOf = (value: string) => { const v = value.trim().toLowerCase(); if (!/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(v)) throw new Error(value + ' isn’t a color typed out as hex, such as #9BDF26.'); return v }
  const hexIn = (hex: string) => new RegExp('(?<![\\w#])' + hex + '(?![0-9a-fA-F])', 'gi')
  const sizeIn = (cls: string) => new RegExp('(?<![\\w-])((?:[\\w-]+:)*!?)' + cls.replace(/[[\]]/g, '\\$&') + '(?![\\w-])', 'g')
  const count = (re: RegExp, files: Source[]) => files.reduce((n, f) => n + (f.text.match(re)?.length ?? 0), 0)
  for (const t of typedIn) {
    const hex = hexOf(t.value)
    if (!count(hexIn(hex), own)) throw new Error(t.value + ' isn’t typed out anywhere in the code.')
    named(t.name)
  }
  const sizeClass = /^text-\[(\d+(?:\.\d+)?)(px|rem)\]$/
  for (const z of sizesIn) {
    if (!sizeClass.test(z.value)) throw new Error(z.value + ' isn’t a pixel text size class, such as text-[11px].')
    const n = count(sizeIn(z.value), own.filter(f => markup.test(f.path)))
    if (n < 3) throw new Error(z.value + ' is used ' + n + (n === 1 ? ' time' : ' times') + ': a size used once or twice stays a class.')
    named(z.name)
  }
  for (const q of input.questions) {
    if (q.sizes?.length) { for (const cls of q.sizes) if (!sizeClass.test(cls) || !count(sizeIn(cls), own)) throw new Error(cls + ' isn’t a text size the code uses.'); continue }
    if (byKey.get(q.value)) continue
    if (/^#/.test(q.value) && count(hexIn(hexOf(q.value)), own)) continue
    throw new Error(q.value + ' isn’t a color in the code only.')
  }
  if (!input.names.length && !mergeIn.length && !typedIn.length && !sizesIn.length && !copiesIn.length) throw new Error('Name at least one color.')
  const roles: ColorRole[] = input.names.map(({ value, name }) => ({ name, value, uses: usesText(byKey.get(value)!.kinds), classes: byKey.get(value)!.uses, css: byKey.get(value)!.value }))
  const asked = new Set(input.questions.map(q => q.value)), namedValues = new Set(input.names.map(n => n.value))
  // Only a color used once or twice stays a class by the rule; one this change doesn't name is just left for later
  const stay = colors.filter(c => !asked.has(c.key) && !namedValues.has(c.key) && !mergeIn.some(m => m.value === c.key) && c.uses < 3).map(c => c.key)
  // Tokens: the exact value, the same in every mode (nothing moves on screen)
  const changes: Change[] = []
  const colorToken = (name: string, css: string, description: string) => {
    const read = readValue(css)
    if (!read || 'issue' in read || read.type !== 'color') throw new Error(css + ' can’t be read as a color.')
    changes.push({ kind: 'token', id: name, value: { type: 'color', value: read.value, description, ...(modes.length > 1 ? { modes: Object.fromEntries(modes.slice(1).map(m => [m, read.value])) } : {}) } as Token })
  }
  for (const role of roles) colorToken(role.name, byKey.get(role.value)!.value, 'Tailwind’s ' + role.value + ', named by its role: ' + role.uses + '.')
  for (const t of typedIn) colorToken(t.name, hexOf(t.value), t.value.toUpperCase() + ', typed out in the code, named by its role: ' + t.uses + '.')
  const sizes: SizeRole[] = sizesIn.map(z => { const [, n, unit] = sizeClass.exec(z.value)!; return { name: z.name, value: z.value, px: n + unit, classes: count(sizeIn(z.value), own.filter(f => markup.test(f.path))) } })
  for (const z of sizes) changes.push({ kind: 'token', id: z.name, value: { type: 'dimension', value: { value: parseFloat(z.px), unit: z.px.endsWith('rem') ? 'rem' : 'px' }, description: 'The text size ' + z.value + ' writes, named.' } as Token })
  // The stylesheet: one new line per name under :root (and .dark for a color), and its Tailwind name in @theme inline
  const css = stylesheet.text
  const root = spotIn(css, s => s === ':root'), dark = spotIn(css, s => s === '.dark'), theme = spotIn(css, s => /^@theme\s+inline$/.test(s))
  const tokened = [...roles.map(r => ({ name: r.name, css: byKey.get(r.value)!.value, ns: 'color' })), ...typedIn.map(t => ({ name: t.name, css: hexOf(t.value).toUpperCase(), ns: 'color' })), ...sizes.map(z => ({ name: z.name, css: z.px, ns: 'text' }))]
  // A class can read a token only through its Tailwind name in the stylesheet: a class that names nothing paints nothing (test round
  // 9, Ines: an invisible button). Missing, it is added beside the others
  const fresh: string[] = [], blocks = new Set<string>()
  const mapped = [...new Set(mergeIn.map(m => m.into))].filter(into => !input.names.some(n => n.name === into)).flatMap(into => {
    const name = cssName(into).slice(2), at = (variable: string) => new RegExp('(?:^|[\\s;{])' + variable + '\\s*:\\s*([^;]+);').exec(css)?.[1].trim()
    if (at('--color-' + name)) return []
    const value = at('--' + name)
    // A token only the system holds (a look drafted from references) comes into the stylesheet with its value, so the pages can read it
    // (test round 9, Leo: every page lost its color)
    if (!value) fresh.push(into)
    return ['--color-' + name + ': ' + (value && /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%/.test(value) ? 'hsl(var(--' + name + '))' : 'var(--' + name + ')') + ';']
  })
  if (mapped.length && !tokened.length && !fresh.length) {
    if (!theme) throw new Error(stylesheet.path + ' has no @theme inline block, so its classes can’t read ' + mergeIn[0].into + '. Name the color instead.')
    blocks.add('@theme inline')
    changes.push({ kind: 'code', id: stylesheet.path, value: { edits: lineEdits(css, linesIn(theme, mapped)) } })
  }
  if (tokened.length || fresh.length) {
    if (!root) throw new Error(stylesheet.path + ' has no :root block to add the tokens to.')
    const inserts: Insert[] = []
    const add = (block: string, spot: Spot, lines: string[]) => { blocks.add(block); inserts.push(...linesIn(spot, lines)) }
    add(':root', root, [...tokened.map(t => cssName(t.name) + ': ' + t.css + ';'), ...fresh.map(name => cssName(name) + ': ' + colorOf(name) + ';')])
    const colored = tokened.filter(t => t.ns === 'color')
    const darkMode = modes.find(m => /dark/i.test(m))
    if (dark && (colored.length || fresh.length)) add('.dark', dark, [...colored.map(t => cssName(t.name) + ': ' + t.css + ';'), ...fresh.map(name => cssName(name) + ': ' + (colorOf(name, darkMode) ?? colorOf(name)) + ';')])
    if (theme) add('@theme inline', theme, [...tokened.map(t => '--' + t.ns + '-' + t.name + ': var(' + cssName(t.name) + ');'), ...mapped])
    // @theme inline is Tailwind's: an app without it reads var(--name), and a browser would skip the block (22 Dec)
    const tailwind = roles.length > 0 || sizes.length > 0 || mapped.length > 0 || sources.some(f => /\.(css|pcss)$/.test(f.path) && /@import\s+["']tailwindcss|@tailwind\b|@theme\b/.test(f.text))
    if (!theme && tailwind) blocks.add('@theme inline')
    if (!theme && tailwind) inserts.push({ at: css.trimEnd().length, text: '\n\n@theme inline {\n' + [...tokened.map(t => '--' + t.ns + '-' + t.name + ': var(' + cssName(t.name) + ');'), ...mapped].map(l => '  ' + l).join('\n') + '\n}' })
    changes.push({ kind: 'code', id: stylesheet.path, value: { edits: lineEdits(css, inserts) } })
  }
  // The agent's edits for the copies and the component, checked against the code as it reads now
  const agentEdits = new Map<string, CodeEdit[]>()
  for (const edit of [...copiesIn.flatMap(c => c.edits), ...(input.component ?? []).flatMap(c => c.edits.map(e => ({ ...e, path: c.path })))]) {
    const source = sources.find(f => f.path === edit.path)
    if (!source || source.path === stylesheet.path) throw new Error(edit.path + ' isn’t a file of the app’s code Declar reads.')
    const lines = source.text.split(/\r?\n/), span = edit.before.split('\n').length
    if (lines.slice(edit.line - 1, edit.line - 1 + span).join('\n') !== edit.before) throw new Error(edit.path + ' line ' + edit.line + ' doesn’t read as before says. Read the file again and copy the lines exactly.')
    const others = agentEdits.get(edit.path) ?? []
    if (others.some(o => edit.line < o.line + o.before.split('\n').length && o.line < edit.line + span)) throw new Error(edit.path + ' line ' + edit.line + ' is in two edits. Make it one.')
    agentEdits.set(edit.path, [...others, edit])
  }
  for (const c of copiesIn) if (!c.edits.length) throw new Error(c.title + ' has no edits: one per copy it merges.')
  // A copy's edit only swaps the copy for the component it merges into (security review of 2dc1129): its new lines use that
  // component and stay as long as the copy was, so an edit can't slip other code past the page, which shows one copy's diff
  for (const c of copiesIn) {
    const tag = (/^\s*<?\s*([A-Z][\w.]*)/.exec(c.into) ?? [])[1]
    if (!tag) throw new Error(c.title + ': into must start with the component it merges into, as Button.')
    for (const e of c.edits) if (!new RegExp('<' + tag.replace('.', '\\.') + '[\\s>/]').test(e.after) || e.after.split('\n').length > e.before.split('\n').length)
      throw new Error(e.path + ' line ' + e.line + ': a copy’s edit only swaps the copy for <' + tag + '>, in no more lines than the copy.')
  }
  // The swaps: every class that writes a named color or size, and every typed-out color in a class or a quoted string
  const names = new Map([...roles.map(r => [r.value, r.name] as const), ...mergeIn.map(m => [m.value, cssName(m.into).slice(2)] as const)])
  const swap = names.size ? new RegExp('(?<![\\w-])((?:[\\w-]+:)*' + utility + ')-(' + [...names.keys()].sort((a, b) => b.length - a.length).map(v => v.replace(/-/g, '\\-')).join('|') + ')(\\/\\d+)?(?![\\w-])', 'g') : undefined
  const swapLine = (text: string, path: string) => {
    let out = swap && markup.test(path) ? text.replace(swap, (_, prefix: string, value: string, alpha = '') => prefix + '-' + names.get(value) + alpha) : text
    for (const t of typedIn) {
      if (t.keep?.includes(path)) continue
      const hex = hexOf(t.value).slice(1)
      out = out.replace(new RegExp('(?<![\\w-])((?:[\\w-]+:)*' + utility + ')-\\[#' + hex + '\\](\\/\\d+)?(?![\\w-])', 'gi'), (_, prefix: string, alpha = '') => prefix + '-' + t.name + alpha)
        .replace(new RegExp('([\'"`])#' + hex + '\\1', 'gi'), (_, quote: string) => quote + 'var(' + cssName(t.name) + ')' + quote)
    }
    if (markup.test(path)) for (const z of sizes) out = out.replace(sizeIn(z.value), (_, prefix: string) => prefix + 'text-' + z.name)
    return out
  }
  let classEdits = 0
  for (const source of own) {
    const fileEdits: CodeEdit[] = [], lines = source.text.split(/\r?\n/), mine = [...(agentEdits.get(source.path) ?? [])].sort((a, b) => a.line - b.line)
    for (let i = 0; i < lines.length; i++) {
      const edit = mine.find(e => e.line === i + 1)
      if (edit) { const after = swapLine(edit.after, source.path); fileEdits.push({ path: source.path, line: edit.line, before: edit.before, after }); i += edit.before.split('\n').length - 1; continue }
      const after = swapLine(lines[i], source.path)
      const lost = hoverLost(lines[i], after)
      if (lost) throw new Error(source.path + ' line ' + (i + 1) + ' would read ' + lost + ' both at rest and on hover, so its hover would stop showing. Give the hover color a name of its own.')
      if (after !== lines[i]) { fileEdits.push({ path: source.path, line: i + 1, before: lines[i], after }); classEdits++ }
    }
    if (fileEdits.length) changes.push({ kind: 'code', id: source.path, value: { edits: fileEdits.map(({ line, before, after }) => ({ line, before, after })) } })
  }
  const typedRoles: ColorRole[] = typedIn.map(t => ({ name: t.name, value: hexOf(t.value).toUpperCase(), uses: t.uses, classes: count(hexIn(hexOf(t.value)), own.filter(f => !t.keep?.includes(f.path))), css: hexOf(t.value), typed: true }))
  const copies: CopyGroup[] = copiesIn.map(c => ({ title: c.title, where: c.where, into: c.into, places: c.edits.length }))
  const files = changes.filter(c => c.kind === 'code').length - (tokened.length || mapped.length ? 1 : 0)
  const cleanup = typedIn.length || sizesIn.length || copiesIn.length
  const rationale = cleanup
    ? 'Your colors, text sizes and buttons are written by hand, so each new screen makes them up again. This gives them names and one home. Values stay exact, so nothing on your screens moves.'
    : 'These colors live only in classes, so a new page has no name to reach for. A role says what each one is for. The values stay exact, so nothing on your screens moves. '
      + roles.length + (roles.length === 1 ? ' color gets a role' : ' colors get a role') + '; ' + classEdits + (classEdits === 1 ? ' class in ' : ' classes in ') + files + (files === 1 ? ' file' : ' files') + (classEdits === 1 ? ' reads' : ' read') + (roles.length === 1 ? ' it.' : ' them.')
      + (input.questions.length ? ' ' + input.questions.length + (input.questions.length === 1 ? ' question' : ' questions') + ' before it can be applied.' : '')
  const questions = input.questions.map(q => ({ ...q, ...(byKey.get(q.value) ? { css: byKey.get(q.value)!.value } : /^#/.test(q.value) ? { css: hexOf(q.value) } : {}) }))
  return { draft: { title: input.title?.trim() || (cleanup ? 'Clean up the code' : 'Colors as tokens'), rationale: input.why?.trim() || rationale, changes },
    origin: { kind: 'color-roles', roles: [...roles, ...typedRoles], ...(mergeIn.length ? { merged: mergeIn.map(m => ({ ...m, classes: byKey.get(m.value)!.uses, css: byKey.get(m.value)!.value, intoCss: byKey.get(input.names.find(n => n.name === m.into)?.value ?? '')?.value ?? colorOf(m.into) })) } : {}), ...(blocks.size ? { blocks: [...blocks] } : {}), questions, stay, ...(cleanup ? { sizes, copies, components: (input.component ?? []).map(({ path, what, unit }) => ({ path, what, unit })), ...(input.note?.trim() ? { note: input.note.trim() } : {}) } : {}) } }
}

/** The stylesheet's blocks a colors change adds lines to. One drafted before they were kept is read from its edits: the Tailwind
 *  names go in @theme inline, the first other edit is :root's and a second one .dark's */
export const blocksOf = (origin: ColorRoles, edits: { before: string; after: string }[]) => {
  if (origin.blocks) return origin.blocks
  const added = edits.map(e => e.after.slice(e.before.length)), own = added.filter(t => /(^|\n)\s*--(?!color-|text-)[\w-]+\s*:/.test(t))
  return [...(own.length ? [':root'] : []), ...(own.length > 1 ? ['.dark'] : []), ...(added.some(t => /--(color|text)-[\w-]+\s*:\s*(var|hsl)\(/.test(t)) ? ['@theme inline'] : [])]
}
/** ":root, .dark and @theme inline" */
export const listed = (items: string[]) => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]

/** Whether each named color still holds the exact value its classes write: then the page lists the roles; once a follow-up (or the
 *  same answer) gave one another color, the page shows the change as any other, with its Preview */
export const holdsExact = (proposal: { origin?: { kind: string }; changes: Change[] }) => {
  if (proposal.origin?.kind !== 'color-roles') return false
  return (proposal.origin as ColorRoles).roles.every(role => {
    const change = proposal.changes.find(c => c.kind === 'token' && c.id === role.name), read = role.css ? readValue(role.css) : undefined
    const token = change?.kind === 'token' ? change.value : undefined
    if (!token || !read || 'issue' in read) return true
    return [token.value, ...Object.values(token.modes ?? {})].every(value => JSON.stringify(value) === JSON.stringify(read.value))
  })
}
