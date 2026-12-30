// D118 (design sc-std-change, sc-std-change-applied; research/declar-standard.md section 6): "Make tokens from them" for the colors
// an app writes only in its Tailwind classes. Declar's agent names each color's role from how the app uses it; this turns its
// names into one change, keeping every value exact:
// - a token per role, with the palette's own value (Tailwind's theme.css), in every mode;
// - the stylesheet lines shadcn's theming docs give a new token: --name under :root and .dark, --color-name in @theme inline;
// - every color class in a page file, pointed at the role (text-orange-500 → text-brand); a color anywhere else is left alone.
// A color used once or twice stays a class (Check lists it). A color whose uses disagree is a question for the person, and the
// change can't be applied until every question is answered.
import { readValue } from './css-tokens.ts'
import type { LeftBy, Rest } from './left-colors.ts'
import { literalsIn } from './mess.ts'
import { cssName, type Change, type Draft, type Token } from './system.ts'
import type { CodeValue } from './standard.ts'

/** Two color values that paint the same: the same channels, or the same hex */
export const sameColor = (a: unknown, b: unknown) => {
  const hex = (v: unknown) => { const c = v as { colorSpace?: string; components?: (number | 'none')[]; alpha?: number }; return c?.colorSpace === 'srgb' && c.components ? [...c.components, c.alpha ?? 1].map(n => Math.round(Number(n) * 255)).join() : undefined }
  return hex(a) !== undefined && hex(a) === hex(b)
}
/** Places that still type a value that got a name, and why. joined: other classes can join them that Declar can't see; unread: in text it
 *  doesn't read as classes; beside: another class there sets the same thing; other: it could have been changed and was left, as asked */
export type Stay = { why: 'joined' | 'unread' | 'beside' | 'other'; /** src/app/page.tsx:12 */ places: string[] }
/** How many places typed the value before the change: named ones and the ones that stay */
export const typedPlaces = (named: number, stays: Stay[] = []) => stays.reduce((n, s) => n + s.places.length, named)
/** The value it repeats most, as the report says it: 11px text, 10px corners, 3px rings */
export const valueSaid = (v: TypedName) => v.value + ' ' + (v.kind === 'text' ? 'text' : v.kind === 'space' ? 'spacing' : v.kind === 'leading' ? 'line height' : v.kind === 'shadow' ? 'shadows' : v.kind === 'corner' ? 'corners' : /^ring/.test(v.name) ? 'rings' : /^outline/.test(v.name) ? 'outlines' : 'borders')
export type ColorRole = { stays?: Stay[]; name: string; value: string; uses: string; classes: number; /** The palette's own value, for its swatch */ css: string; /** D124: a color typed out in a class, bg-[#9BDF26] */ typed?: true; /** The system had this color: only its classes change */ had?: true; /** Its token, when that isn't called what the class is (color.brand, held by a Tailwind 3 config) */ id?: string }
/** A color typed by hand in classes, and in how many places */
export type TypedColor = { value: string; places: number }
export type ColorQuestion = { value: string; text: string; css?: string }
/** Values a cleanup would name, in an app no copy of can be run here: they stay typed, and why. install: its packages are missing */
export type HeldValues = { names: TypedName[]; why: string; install?: true }
export type ColorRoles = { kind: 'color-roles'; thread?: string; held?: HeldValues; roles: ColorRole[]; /** Classes that read a token of another shade, as the person asked: these places change on screen */ merged?: { value: string; into: string; classes: number; /** Both colors, before and after (none on a change drafted before 22 Dec) */ css?: string; intoCss?: string }[]; /** The stylesheet's blocks this change adds lines to */ blocks?: string[]; /** The Tailwind 3 config this change adds the names to */ config?: string; questions: ColorQuestion[]; stay: string[]; kept?: string[]
  /** D124 Clean up, colors only (23 Dec) */ clean?: true; /** Colors typed out elsewhere in the code, left as they are */ left?: number; /** Merged colors whose classes keep Tailwind's name and follow the token through a line in the stylesheet */ lined?: { value: string; into: string; places: string[] }[]; /** Classes that still type out a color this change names, by file and line */ still?: { value: string; places: string[] }[]
  /** Colors asked for that couldn't get a name, and why */ out?: { value: string; why: string }[]; /** How many do different jobs, left as they are */ jobs?: number; leftBy?: LeftBy; /** The typed colors it left, with the places each had: Check leaves them out while this change is applied */ leftColors?: TypedColor[]; /** Where a color it names is still written out */ rest?: Rest[]
  /** The other kinds of typed values a cleanup names. They join the change only once the app was built and opened with them */ values?: TypedValues
  /** An outside agent's draft (D119, sc-agent-draft): who, and the calls it made before proposing */ agent?: string; calls?: string[] }
export type TypedKind = 'text' | 'leading' | 'space' | 'corner' | 'shadow' | 'line'
/** The kinds in the order the page lists them (D124) */
export const typedKinds: TypedKind[] = ['text', 'leading', 'space', 'corner', 'shadow', 'line']
/** The kinds of size that can be merged, in the words an agent gives them (server/size-merge.ts) */
export const mergeKinds = ['text size', 'line height', 'spacing', 'corner', 'shadow'] as const
export type MergeKind = typeof mergeKinds[number]
/** One value typed in classes and the name it gets: 11px, text-2xs. places: how many classes type it. id: the token it adds; own: a
 *  name the app or Tailwind has already, so nothing is added */
export type TypedName = { stays?: Stay[]; kind: TypedKind; name: string; value: string; places: number; id?: string; own?: 'app' | 'tailwind' }
const configKeys = { text: 'fontSize', radius: 'borderRadius', shadow: 'boxShadow', spacing: 'spacing', leading: 'lineHeight', 'border-width': 'borderWidth', 'ring-width': 'ringWidth', 'ring-offset-width': 'ringOffsetWidth', 'outline-width': 'outlineWidth' }
/** Where a Tailwind 3 config holds the names a cleanup adds: theme.extend.fontSize */
export const configPlaces = (names: TypedName[]) => Object.entries(configKeys).filter(([key]) => names.some(name => name.id && new RegExp('^' + key.replaceAll('-', '[-.]') + '[-.][^-.]+$').test(name.id))).map(([, key]) => 'theme.extend.' + key)
/** ask: Declar would like to check them in the app first. later, failed: only the colors are in the change. done: all of it is */
export type TypedValues = { names: TypedName[]; /** What each name in the change stands for, kept for a second check once it was edited (server/value-proof.ts) */ named?: { from: string; to: string; variable?: string; value?: string; written?: string }[]; /** The shadow names the agent gave, by purpose */ shadows?: { value: string; name: string }[]; /** Values of these kinds that stay typed */ left: number; /** Of those: widths, heights, letter spacing and the like, which a cleanup never names */ other?: number; /** Kinds that stay typed because the app's sizes grow with the screen */ grows?: TypedKind[]; /** Asked, run, and the check didn't come through with nothing else to apply (sc-clean-change-none-failed) */ tried?: true; state: 'ask' | 'later' | 'failed' | 'done' | /** Checked, then the change itself was edited: what was checked is no longer what it holds */ 'edited'; /** An edit changed a value, not only a name */ moved?: true; /** Its edit can't be checked and undoing one won't help: which changes, as a digest */ stuck?: string; /** What the check runs: "npm run build and npm run dev" */ runs: string; /** The question is open in the conversation */ asked?: true; proof?: { built?: true; /** Pages opened, and those that look the same */ pages: number; same: number; /** With the person's edit in it, before and after */ edited?: true; /** Names that showed on none of them, so they weren't compared */ unseen?: string[]; /** The changes it was made with, as a digest (store.ts) */ of?: string } }
/** Its names are in the change itself, not only listed */
export const namesIn = (values: TypedValues) => values.state === 'done' || values.state === 'edited'
/** Places that read a name once it is applied: "Applied in 103 places" */
export const placesNamed = (o: ColorRoles) => o.roles.reduce((n, r) => n + r.classes, 0) + (o.merged ?? []).reduce((n, m) => n + m.classes, 0) + (o.values && namesIn(o.values) ? o.values.names.reduce((n, v) => n + v.places, 0) : 0)
/** Why a cleanup names what it names: its colors alone, or every kind of value */
export const colorsWhy = 'Some of your colors are written by hand, so each new screen makes them up again. This gives them names and one home, at the same values.'
/** Said when a cleanup was edited after its check, or while it ran (sc-clean-change-edited) */
export const editedLine = (who: string) => 'This cleanup was edited, so ' + (who === 'I' ? 'I need' : who + ' needs') + ' to check it again before you apply it.'
/** The same, when the edit can't be checked and undoing it isn't enough (sc-clean-change-edited-stuck) */
export const stuckLine = 'Declar can’t check this edited cleanup, so it can’t be applied.'
export const valuesWhy = 'Some of your values are typed by hand, so each new screen makes them up again. This gives them names, and the values stay the same.'
/** 23 Dec: a color that does different jobs is left, not asked about (D124) */
export const jobsLine = (n: number) => n === 1 ? '1 color does different jobs in different places, so it was left as it is.' : n.toLocaleString('en-US') + ' colors do different jobs in different places, so they were left as they are.'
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
export type Spot = { at: number; indent: string; /** The last declaration has no semicolon yet: it goes here */ semicolon?: number; /** The block closes on this line: its brace moves to a line of its own, without the spaces before it */ closes?: { spaces: number } }
export function spotIn(css: string, match: (selector: string) => boolean, apart = /^@(layer|media)/): Spot | undefined {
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
      if (!block || !match(block.selector) || stack.some(s => apart.test(s.selector))) continue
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
export type Insert = { at: number; text: string; /** Characters after `at` the text replaces */ drop?: number }
export function lineEdits(css: string, inserts: Insert[]) {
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
export const linesIn = (spot: Spot, lines: string[]): Insert[] => {
  const outer = spot.indent.slice(0, Math.max(0, spot.indent.length - 2))
  return [...(spot.semicolon === undefined ? [] : [{ at: spot.semicolon, text: ';' }]),
    { at: spot.at, text: lines.map(line => '\n' + spot.indent + line).join('') + (spot.closes ? '\n' + outer : ''), ...(spot.closes ? { drop: spot.closes.spaces } : {}) }]
}

/** The one change: tokens, the stylesheet's new lines and the class swaps. Throws, in words the agent can act on, when a name breaks the rules. */
export type CodeEdit = { path: string; line: number; before: string; after: string }
export type CleanupInput = {
  /** The app's main color, which Declar finds itself (mainColor in server/standard.ts) */ main?: string
  clean?: true
  /** Colors typed out in classes (bg-[#9BDF26]), each with its role, its uses in words, and files left as they are */
  typed?: { value: string; name: string; uses: string; keep?: string[] }[]
  /** Shadows typed out in classes, each with a name for what it is for */
  shadows?: { value: string; name: string }[]
}
/** How a color's classes read. light, dark: how many show in that mode only (bg-white dark:bg-gray-900 is one of each) */
export type Read = { classes: number; kinds: Record<string, number>; light?: number; dark?: number }
/** The jobs a color does: a fill, a text color, a line. A hover is the same job as what it is a hover of */
export const jobsOf = (kinds: Record<string, number> = {}) => [...new Set(Object.keys(kinds).map(kind => kind.replace('hover ', '').replace('placeholder', 'text')))]
/** Used often enough for a name, but for more than one job: a cleanup leaves it as it is and counts it (D124). One used once or twice
 *  is left for that reason, whatever its jobs */
export const manyJobs = (color: { uses: number; kinds?: Record<string, number> }) => color.uses >= 3 && jobsOf(color.kinds).length > 1
/** Why a cleanup leaves a color out, or undefined: a name has to be true in Light and in Dark, and a color half renamed isn't cleaner
 *  (23 Dec). Declar decides, so the agent doesn't have to guess */
export function leftFor(uses: number, { classes, light = 0, dark = 0 }: Read) {
  return classes > 0 && dark === classes ? 'Dark' as const : classes > 0 && light === classes ? 'Light' as const : classes * 2 < uses ? 'half' as const : undefined
}
export function leftWhy(value: string, uses: number, read: Read) {
  const { classes } = read, why = leftFor(uses, read), one = why !== 'half' && why
  if (one) return value + ' shows only in ' + one + ' where it could be named: ' + (one === 'Dark' ? 'Light' : 'Dark') + ' has another color in each of those places. A name would show it in both, so it was left as it is.'
  if (why) return 'Only ' + classes + ' of the ' + uses + ' places that use ' + value + ' can take a name, and a color with half a new name isn’t cleaner, so it was left as it is.'
}
/** What a color's name says it paints, when it says: muted-foreground is text, border is a line. Any other name can paint anything */
/** What shadcn calls a background: its text is the same name with -foreground. primary and destructive are used as text too, so they
 *  aren't here (Validate, 23 Dec: a gray used only as text was named muted) */
const fillName = /^(?:sidebar|(?:sidebar-)?(?:background|card|popover|muted|secondary|accent))$/
export const jobOf = (name: string) => /(^|-)(foreground|text|ink|fg)(-|$)/.test(name) ? 'text' : /(^|-)(border|input|ring|line|outline|divider|stroke)(-|$)/.test(name) ? 'line' : fillName.test(name) ? 'fill' : undefined
/** Points the color classes of one file at their names (server/class-colors.ts): only where a class is a class */
export type Swap = ((source: Source, names: Map<string, string>, /** A place to leave as it is */ skip?: (value: string, line: number) => boolean) => { text: string; swapped: Map<string, Read> }) & { /** The colors typed in a page's drawings, as #hex to the variable each one reads */ draw?: (source: Source, names: Map<string, string>, skip?: (value: string, line: number) => boolean) => { text: string; painted: Map<string, number> } }
/** Where a Tailwind 3 app keeps its names: its config (server/tailwind-colors.ts). Tailwind 3 skips @theme */
export type ConfigHome = Source & {
  /** The config reads its colors from the stylesheet's variables, so a new one is a variable too; otherwise its value goes in the config */ variables: boolean
  /** The config or a plugin list says this name already, as a color or anything else */ has: (name: string) => boolean
  /** The class name that reads a token the system has, or undefined */ classOf: (id: string) => string | undefined
  /** The config with these names added, as line edits. Throws when that can't be done safely */ add: (colors: { name: string; value: string }[]) => { line: number; before: string; after: string }[]
}
/** Names Tailwind already uses after bg-, text-, border- and the rest, or for a variable of its own: a color with one would change
 *  or lose what those classes do (bg-center, text-sm, border-solid, --spacing) */
const tailwindOwn = new Set(('inherit current transparent black white auto none hidden inset inner initial unset revert '
  + 'xs sm md lg xl base left center right top bottom start end justify wrap nowrap balance pretty ellipsis clip '
  + 'cover contain fixed local scroll repeat radial conic solid dashed dotted double wavy collapse separate slice clone x y t r b l s e '
  + 'color font text spacing radius shadow breakpoint container leading tracking ease animate blur perspective aspect').split(' '))
const tailwindFamily = /^(?:\d|(?:origin|clip|blend|gradient|linear|radial|conic|opacity|spacing|offset|repeat|no|from|x|y|t|r|b|l|s|e|top|bottom|left|right|default|tw)-)|^(?:slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+$/
/** A color name Tailwind already uses, or reads as something else */
export const tailwindTakes = (name: string) => tailwindOwn.has(name) || tailwindFamily.test(name)
/** What a class says after bg-, text- and the rest, when it isn't a color: text-sm, bg-center, border-2 */
export const notColor = (name: string) => !/^(?:white|black|transparent|current|inherit)$/.test(name) && (tailwindOwn.has(name) || /^\d|^\[(?:-?[\d.]|length:|calc|clamp|min\(|max\(|url|position:|percentage:|size:)/.test(name) || /^(?:origin|clip|blend|gradient|linear|radial|conic|opacity|spacing|offset|repeat|no|from)-/.test(name))
/** A line without the lists it asks about something else: on.includes(id) ? 'bg-[#1ecc6b]' : '' picks a class, it doesn't look for one.
 *  A call stays when it is about classes, or names the class itself or a variable the same line sets */
const otherLists = (line: string, has: RegExp) => line.replace(/(?<![\w$.\])'"`])([\w$]+(?:\??\.[\w$]+)*)\??\.(?:includes|indexOf)\(([^()]*)\)/g, (call, list: string, item: string) =>
  /class/i.test(list + ' ' + item) || has.test(item) || (list + ' ' + item).match(/[\w$]+/g)!.some(name => new RegExp('(?:const|let|var)\\s+' + name.replace(/\$/g, '\\$&') + '(?![\\w$])').test(line)) ? call : '')
/** Other code that looks for a class by name: renamed in the page, it would find nothing */
export const looksFor = (text: string, cls: string) => {
  const has = new RegExp('(?<![\\w-])' + cls.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'i')
  // As a selector writes it, .bg-\[\#9BDF26\], in a stylesheet or in a string
  return text.replace(/\\/g, '').split('\n').some(line => has.test(line) && (new RegExp('\\.' + cls.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'i').test(line)
    || /classList|querySelector|closest\(|matches\(|getElementsByClassName|hasClass|addClass|removeClass|toggleClass|toHaveClass|includes\(|indexOf\(/.test(otherLists(line, has))
    // An attribute selector counts when it asks for this class or a piece of it: shadcn's [class*='size-'] asks for another
    || [...line.matchAll(/\[class[*~^$|]?=\s*(["']?)(.+?)\1\s*(?:i\s*)?\](?!\])/g)].some(m => m[2].toLowerCase().includes(cls.toLowerCase()) || cls.toLowerCase().includes(m[2].toLowerCase()))))
}
/** A color that would read the same at rest and on hover, when it didn't before: orange-600 with an orange-700 hover, both made
 *  brand-hover (test round 9, Gus and Theo: the login button lost its hover while the answer said it got lighter) */
export function hoverLost(before: string, after: string) {
  const pairs = (line: string) => [...line.matchAll(/(?<![\w:-])(bg|text|border)-([\w-]+|\[#[\da-f]+\])(?![\w-])/gi)].flatMap(rest => new RegExp('(?<![\\w-])hover:' + rest[0].replace(/[[\]]/g, '\\$&') + '(?![\\w-])', 'i').test(line) ? [rest[0]] : [])
  const was = pairs(before), now = pairs(after)
  return now.length > was.length ? now.find(name => !was.includes(name)) : undefined
}
export function colorRolesDraft(swapClasses: Swap, input: { names: { value: string; name: string; keep?: string[] }[]; merge?: { value: string; into: string }[]; questions: ColorQuestion[]; title?: string; why?: string } & CleanupInput, colors: CodeValue[], sources: Source[], stylesheet: Source | undefined, modes: string[], taken: (name: string) => boolean, colorOf: (name: string, mode?: string) => string | undefined = () => undefined, config?: ConfigHome, /** The system has this color under this name, the same in every mode */ holds: (name: string, css: string) => boolean = () => false): { draft: Draft; origin: ColorRoles; /** Colors to merge that stay as they are, and why */ unmerged: { value: string; why: string }[] } {
  const byKey = new Map(colors.map(c => [c.key, c]))
  const hexOf = (value: string) => { const v = value.trim().toLowerCase(); if (!/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(v)) throw new Error(value + ' isn’t a color typed out as hex, such as #9BDF26.'); return v }
  // `key` is how a class writes the color: [#9bdf26], or blue-600. On Tailwind 3 one of Tailwind's own gets its name the same way a
  // typed one does, in the config or as a variable
  const has = (n: { value: string; name: string }) => !config && byKey.has(n.value) && holds(n.name, byKey.get(n.value)!.value)
  const typedIn: { value: string; name: string; uses: string; keep?: string[]; key: string; css: string; own?: true }[] = [
    ...(input.typed ?? []).map(t => ({ ...t, key: '[' + hexOf(t.value) + ']', css: hexOf(t.value) })),
    ...(config ? input.names : []).map(n => ({ ...n, uses: '', key: n.value, css: byKey.has(n.value) ? hexOf(byKey.get(n.value)!.value) : '', own: true as const })),
    // Tailwind 4: a color the app has a name for already only gets that name in its classes
    ...input.names.filter(has).map(n => ({ ...n, uses: '', key: n.value, css: byKey.get(n.value)!.value, own: true as const }))]
  // Every name that can't be used is said at once: one at a time, an agent drafted the same change five times (26 Dec)
  const wrong: string[] = []
  const naming = (name: string) => { try { named(name) } catch (error) { wrong.push((error as Error).message) } }
  const seen = new Set<string>(), reused = new Set<string>()
  const classOf = (id: string) => config ? config.classOf(id) : cssName(id).slice(2)
  const named = (name: string) => {
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) throw new Error(name + ' isn’t a name a class can use: lowercase words joined by hyphens, such as ink-muted.')
    if (tailwindOwn.has(name) || tailwindFamily.test(name)) throw new Error(name + ' is a word Tailwind uses itself. Pick another name.')
    if (seen.has(name) || taken(name)) throw new Error(name + ' is taken. Pick another name.')
    // A variable the code already sets or reads holds a look of its own: setting it here would repaint those places (22 Dec)
    if (sources.some(f => new RegExp('(?<![\\w-])' + cssName(name) + '(?![\\w-])').test(f.text))) throw new Error('The code already uses ' + cssName(name) + '. Pick another name.')
    // A class with that name that the app already writes or defines would change its look
    if (sources.some(f => new RegExp('(?<![\\w-])' + utility + '-' + name + '(?![\\w-])|--(?:color|text|shadow|background-image)-' + name + '(?![\\w-])').test(f.text)) || config?.has(name)) throw new Error('The code already has a class named ' + name + '. Pick another name.')
    // shadcn's own meaning, which its next user will go by: text that sits on that fill. Only muted-foreground is quiet text anywhere
    const on = /^(.+)-foreground$/.exec(name)?.[1]
    if (on && on !== 'muted' && (input.clean || !(taken(on) || input.names.some(n => n.name === on)))) throw new Error(name + ' would say it is the text on a ' + on + ' fill, as shadcn uses it. Pick another name, such as ' + on + '.')
    seen.add(name)
  }
  for (const { value, name } of input.names) {
    const color = byKey.get(value)
    if (!color) throw new Error(value + ' isn’t one of Tailwind’s own colors in this app’s classes.')
    // Asked for by the person (a title says so), a color used once can have a name too: "no orange left" stopped at two classes
    // (test round 9, Priya)
    if (color.uses < 3 && !input.title) throw new Error(value + ' is used ' + color.uses + (color.uses === 1 ? ' time' : ' times') + ': a color used once or twice stays a class.')
    if (!config && !has({ value, name })) naming(name)
    if (input.names.filter(n => n.value === value).length > 1) throw new Error(value + ' has two names. Give it one, or ask the person.')
  }
  // Two shades made one, or a last stray class pointed at the brand, when the person asks for it (test round 9: Dana's grays, Theo's
  // and Priya's login button): the class reads a token that holds another color, so it changes on screen and the change says so
  let mergeIn = (input.merge ?? []).map(m => /^#/.test(m.value) ? { ...m, key: '[' + hexOf(m.value) + ']', css: hexOf(m.value) } : { ...m, key: m.value, css: byKey.get(m.value)?.value ?? '' })
  const givenHere = (into: string) => input.names.find(n => n.name === into) ?? typedIn.find(t => t.name === into)
  // The class a merged color reads: a name this change gives, or a token the system has
  // Named in Tailwind's own @theme (--color-accent), the token is color.accent and its class reads accent
  const inTheme = (into: string) => !config && cssName(into).startsWith('--color-') && new RegExp('(?:^|[\\s;{])' + cssName(into) + '\\s*:').test(stylesheet?.text ?? '')
  const classInto = (into: string) => givenHere(into) || !config ? cssName(into).slice(inTheme(into) ? 8 : 2) : config.classOf(into)
  // One that can't be merged stays as it is and is said, and never costs the others theirs
  const unmerged: { value: string; why: string }[] = []
  const merging = (why: (m: typeof mergeIn[number]) => string | undefined) => {
    mergeIn = mergeIn.filter(m => { const said = why(m); if (said) unmerged.push({ value: m.value, why: said }); return !said })
    if (unmerged.length && !mergeIn.length) throw new Error([...new Set(unmerged.map(m => m.why))].join(' '))
  }
  // A drawing takes no class, so it reads the variable itself: the token's own under :root, or the one Tailwind makes of its @theme
  const paintOf = (id: string) => {
    if (config) return undefined
    const own = cssName(id), says = (variable: string) => new RegExp('(?:^|[\\s;{])' + variable + '\\s*:\\s*([^;]+);').exec(stylesheet?.text ?? '')?.[1].trim()
    const value = says(own)
    if (value) return /^(?:#|rgb|hsl|oklch|var\()/i.test(value) ? own : undefined
    // One this change adds
    return says('--color-' + own.slice(2)) ? undefined : own
  }
  const drawn = (key: string) => { const hex = key.replace(/^\[|\]$/g, ''); return /^#/.test(hex) && sources.some(s => s.path !== stylesheet?.path && !!swapClasses.draw?.(s, new Map([[hex, '--x']])).painted.size) }
  const classesOf = (key: string) => [...new Set(sources.filter(s => s.path !== stylesheet?.path).flatMap(f => f.text.match(new RegExp(utility + '-' + key.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'gi')) ?? []))]
  // Tailwind 4 reads its own violet-500 from --color-violet-500, so a line in the stylesheet can point the classes no swap reaches at the
  // token: one kept in a list, one the code looks for by name. Not where the app has its own value for it, or two colors would meet
  const byLine = (m: { value: string; key: string }) => !config && m.key === m.value && byKey.has(m.value) && !!stylesheet && !new RegExp('--color-' + m.key + '\\s*:').test(stylesheet.text)
  const fixedName = new Set<string>()
  merging(({ value, key }) => {
    if (key === value ? !byKey.has(value) : !drawn(key) && !sources.some(s => s.path !== stylesheet?.path && swapClasses(s, new Map([[key, key]])).swapped.has(key))) return value + ' isn’t a color your classes use outside the system.'
    const cls = classesOf(key).find(cls => sources.some(f => looksFor(f.text, cls)))
    if (cls && byLine({ value, key })) { fixedName.add(key); return }
    return cls && 'The code looks for the class ' + cls + ' by name, so ' + value + ' stays.'
  })
  for (const { value, key, into } of mergeIn) {
    if (input.names.some(n => n.value === value) || typedIn.some(t => t.key === key)) throw new Error(value + ' has a name in this change already. Name it or merge it, not both.')
    if (!givenHere(into) && !colorOf(into)) throw new Error(into + ' isn’t a color token. Merge into a token the system has, or one this change names.')
    if (!classInto(into)) throw new Error('No class can read ' + into + ' yet. Merge into a name this change gives.')
    if (!input.title || !input.why) throw new Error('A merge changes colors on screen: give a title and a why that say which color becomes which.')
  }
  // D124: what the code writes by hand, read the way the swaps below read it
  const own = sources.filter(source => source.path !== stylesheet?.path)
  const inClasses = (value: string, files = own) => files.reduce((n, f) => n + (swapClasses(f, new Map([[value, value]])).swapped.get(value)?.classes ?? 0), 0)
  for (const t of typedIn) {
    const hex = t.css
    if (!inClasses(t.key, own.filter(f => !t.keep?.includes(f.path))) && !(colorOf(t.name) !== undefined && drawn(t.key))) throw new Error(t.value + ' isn’t written in a color class' + (t.keep?.length ? ' outside the files you keep' : '') + '. Leave it out: a color ' + (t.own ? 'used' : 'typed out') + ' anywhere else stays as it is.')
    // The system has this color already: its classes read that name, and nothing is added
    if (colorOf(t.name) !== undefined) {
      const same = t.own && !config || [undefined, ...modes].every(mode => { const has = readValue(colorOf(t.name, mode) ?? ''), own = readValue(hex); return has && own && !('issue' in has) && !('issue' in own) && sameColor(has.value, own.value) })
      if (!same) throw new Error(t.name + ' isn’t ' + t.value + ' in every mode, so the color would change. Give it a name of its own.')
      if (config ? !config.classOf(t.name) : !new RegExp('(?:^|[\\s;{])--color-' + cssName(t.name).slice(2) + '\\s*:').test(stylesheet!.text)) throw new Error('No class can read ' + t.name + ' yet. Give the color a name of its own.')
      if (seen.has(t.name)) throw new Error(t.name + ' is given twice.')
      seen.add(t.name); reused.add(t.name)
    } else naming(t.name)
  }
  if (wrong.length) throw new Error([...new Set(wrong)].join(' '))
  for (const q of input.questions) {
    if (byKey.get(q.value)) continue
    if (/^#/.test(q.value) && inClasses('[' + hexOf(q.value) + ']')) continue
    throw new Error(q.value + ' isn’t a color in the code only.')
  }
  if (!input.names.length && !mergeIn.length && !typedIn.length && !input.clean) throw new Error('Name at least one color.')
  const roles: ColorRole[] = (config ? [] : input.names.filter(n => !has(n))).map(({ value, name }) => ({ name, value, uses: usesText(byKey.get(value)!.kinds), classes: byKey.get(value)!.uses, css: byKey.get(value)!.value }))
  const asked = new Set(input.questions.map(q => q.value)), namedValues = new Set(input.names.map(n => n.value))
  // Only a color used once or twice stays a class by the rule; one this change doesn't name is just left for later
  const stay = colors.filter(c => !asked.has(c.key) && !namedValues.has(c.key) && !mergeIn.some(m => m.value === c.key) && c.uses < 3).map(c => c.key)
  // The swaps: every class that writes a named color, and nothing else
  const names = new Map([...roles.map(r => [r.value, r.name] as const), ...mergeIn.filter(m => !fixedName.has(m.key)).map(m => [m.key, classInto(m.into)!] as const)])
  const counted = new Map<string, Read>(), paintedKeys = new Map<string, number>()
  const swaps: Change[] = []
  let classEdits = 0
  for (const source of own) {
    const typedHere = typedIn.filter(t => !t.keep?.includes(source.path)).map(t => [t.key, reused.has(t.name) ? classOf(t.name)! : cssName(t.name).slice(2)] as const)
    const keptLines = new Map([...input.names, ...typedIn.map(t => ({ ...t, value: t.key }))].map(n => [n.value, new Set(n.keep)] as const))
    const swap = (rest = new Set<number>()) => swapClasses(source, new Map([...[...names].filter(([value]) => !input.names.some(n => n.value === value && n.keep?.includes(source.path))), ...typedHere]), (value, line) => !!keptLines.get(value)?.has(source.path + ':' + line) || rest.has(line) && mergeIn.some(m => m.key === value))
    // A shade merged into the color it is the hover of would stop showing: on that line it stays as it is
    const were = source.text.split(/\r?\n/), lostOn = mergeIn.length ? swap().text.split(/\r?\n/).flatMap((line, i) => hoverLost(were[i], line) ? [i + 1] : []) : []
    const { text: classed, swapped } = swap(new Set(lostOn))
    // The same colors in the page's drawings
    const inDrawings = new Map([...typedIn.filter(t => !t.keep?.includes(source.path)).map(t => [t.css, paintOf(t.name)] as const), ...mergeIn.map(m => [m.css, paintOf(m.into)] as const)].flatMap(([hex, variable]) => hex && variable ? [[hex, variable] as const] : []))
    const { text, painted } = swapClasses.draw?.({ ...source, text: classed }, inDrawings, (hex, line) => !!keptLines.get('[' + hex + ']')?.has(source.path + ':' + line)) ?? { text: classed, painted: new Map<string, number>() }
    for (const [hex, n] of painted) paintedKeys.set('[' + hex + ']', (paintedKeys.get('[' + hex + ']') ?? 0) + n)
    for (const [value, n] of swapped) { const was = counted.get(value); counted.set(value, { classes: (was?.classes ?? 0) + n.classes, kinds: Object.entries(n.kinds).reduce((all, [k, c]) => ({ ...all, [k]: (all[k] ?? 0) + c }), was?.kinds ?? {}), light: (was?.light ?? 0) + (n.light ?? 0), dark: (was?.dark ?? 0) + (n.dark ?? 0) }) }
    const lines = source.text.split(/\r?\n/), next = text.split(/\r?\n/)
    const edits = lines.flatMap((before, i) => before === next[i] ? [] : [{ line: i + 1, before, after: next[i] }])
    for (const { line, before, after } of edits) {
      const lost = hoverLost(before, after)
      if (lost) throw new Error(source.path + ' line ' + line + ' would read ' + lost + ' both at rest and on hover, so its hover would stop showing. Give the hover color a name of its own.')
    }
    classEdits += edits.length
    if (edits.length) swaps.push({ kind: 'code', id: source.path, value: { edits } })
  }
  // Where a class still types it out, so the agent can say which places stay (Validate, 23 Dec: a reply said it named them all)
  const typedAt = (value: string) => own.flatMap(f => {
    const has = new RegExp('-' + value.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'i')
    const lines = f.text.split(/\r?\n/)
    for (const c of swaps) if (c.kind === 'code' && c.id === f.path && c.value) for (const e of c.value.edits) lines[e.line - 1] = e.after
    return lines.flatMap((line, i) => has.test(line) ? [f.path + ':' + (i + 1)] : [])
  })
  const stillTyped = [...typedIn, ...input.names.filter(n => !typedIn.some(t => t.key === n.value)).map(n => ({ ...n, key: n.value }))].flatMap(t => { const places = typedAt(t.key).filter(place => !t.keep?.some(kept => place === kept || place.startsWith(kept + ':'))); return places.length ? [{ value: t.value, key: t.key, places }] : [] })
  // The merged colors' classes no swap reached, and the ones a line in the stylesheet points at the token. Not where a hover would stop
  // showing: those stay as they are, and are said
  const mergedAt = mergeIn.map(m => ({ ...m, places: typedAt(m.key) })).filter(m => m.places.length)
  const flat = new Set(own.flatMap(f => f.text.split(/\r?\n/).flatMap(line => {
    const here = mergeIn.filter(m => new RegExp('-' + m.key.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'i').test(line))
    return here.length && hoverLost(line, here.reduce((text, m) => text.replace(new RegExp('-' + m.key.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'gi'), '-' + classInto(m.into)), line)) ? here.map(m => m.key) : []
  })))
  const lined = mergedAt.filter(m => byLine(m) && !flat.has(m.key)), isLined = new Set(lined.map(m => m.key))
  stillTyped.push(...mergedAt.filter(m => !isLined.has(m.key) && counted.has(m.key)))
  merging(m => counted.has(m.key) || paintedKeys.has(m.key) || isLined.has(m.key) ? undefined : m.value + ' is used only where a merge could change more than its color: in code outside a page’s classes, or beside another color on the same element.')
  const unread = [...roles.map(r => r.value), ...typedIn.map(t => t.key)].filter(value => !counted.has(value) && !paintedKeys.has(value))
  if (unread.length) throw new Error(unread.join(', ') + (unread.length === 1 ? ' is' : ' are') + ' used only where a new name could change what shows: in code outside a page’s classes, or beside another color on the same element. ' + (stillTyped.some(t => unread.includes(t.key)) ? 'The classes: ' + stillTyped.filter(t => unread.includes(t.key)).map(t => t.value + ' at ' + t.places.join(', ')).join('; ') + '. ' : '') + 'Leave ' + (unread.length === 1 ? 'it' : 'them') + ' out, or for the second, try a name that sorts next to the color it replaces.')
  if (input.clean) for (const [value, read] of counted) {
    const color = byKey.get(value), shown = value.replace(/^\[|\]$/g, ''), name = names.get(value) ?? typedIn.find(t => t.key === value)!.name
    // A brand color typed out can be a fill and text and still be the brand; one of Tailwind's own says nothing about why
    if (color && value === input.main) {
      // One job across fills, text and lines: what a person clicks (23 Dec)
      if (/^(info|success|warning|danger|error|destructive|status)(-|$)/.test(name)) throw new Error(name + ' says it is a status, and ' + shown + ' is the app’s main color, on its buttons and links. Pick another name, such as brand.')
    } else if (color && manyJobs(color)) throw new Error(shown + ' is used for different jobs: ' + usesText(color.kinds) + '. One name can’t say what it is for, so it was left as it is.')
    const why = leftWhy(shown, color?.uses ?? own.reduce((n, f) => n + (f.text.match(new RegExp(shown + '(?![\\w-])', 'gi'))?.length ?? 0), 0), read)
    if (why) throw new Error(why)
    // A name the app has already may be used another way there: a class of its own shows it
    const said = reused.has(name) ? classOf(name) ?? name : name, usedAs = (kind: string) => sources.some(f => new RegExp('(?<![\\w-])' + kind + '-' + said + '(?![\\w-])').test(f.text))
    const job = /(^|-)foreground$/.test(said) || fillName.test(said) || /(^|-)(border|input|ring)$/.test(said) && !reused.has(name) ? jobOf(said) : undefined
    if (job && !jobsOf(read.kinds).includes(job) && !(reused.has(name) && usedAs(job === 'text' ? 'bg' : 'text'))) throw new Error(said + ' says it is a ' + (job === 'text' ? 'text color' : job) + ', and ' + shown + ' is used as ' + usesText(read.kinds) + '. Pick another name.')
  }
  for (const value of counted.keys()) if (!mergeIn.some(m => m.key === value)) for (const cls of classesOf(value))
    if (sources.some(f => looksFor(f.text, cls))) throw new Error('The code looks for the class ' + cls + ' by name. Leave ' + value.replace(/^\[|\]$/g, '') + ' out.')
  for (const role of roles) { const read = counted.get(role.value)!; role.classes = read.classes; role.uses = usesText(read.kinds) }
  // Tailwind 3: a color is a variable where the app keeps its colors in variables. One with its own transparency can't be, because
  // the class adds its transparency to the variable's three numbers
  const css = stylesheet?.text ?? '', layers = config ? /^@(layer(?!\s+base\b)|media)/ : undefined
  const root = spotIn(css, s => s === ':root', layers), dark = spotIn(css, s => s === '.dark', layers), theme = spotIn(css, s => /^@theme\s+inline$/.test(s))
  const inConfig = (hex: string) => !!config && !(config.variables && root && /^#(?:.{3}|.{6})$/.test(hex))
  const idOf = (name: string, hex: string) => inConfig(hex) ? 'color.' + name : name
  // Tokens: the exact value, the same in every mode
  const changes: Change[] = []
  const colorToken = (name: string, css: string, description: string, place?: string) => {
    const read = readValue(css)
    if (!read || 'issue' in read || read.type !== 'color') throw new Error(css + ' can’t be read as a color.')
    changes.push({ kind: 'token', id: name, value: { type: 'color', value: read.value, description, ...(place ? { extensions: { 'org.declar.code': { theme: 'colors.' + place, file: config!.path } } } : modes.length > 1 ? { modes: Object.fromEntries(modes.slice(1).map(m => [m, read.value])) } : {}) } as Token })
  }
  const usesOf = (t: typeof typedIn[number]) => t.uses || usesText(counted.get(t.key)!.kinds)
  for (const role of roles) colorToken(role.name, byKey.get(role.value)!.value, 'Tailwind’s ' + role.value + ', named by its role: ' + role.uses + '.')
  for (const t of typedIn) if (!reused.has(t.name)) colorToken(idOf(t.name, t.css), t.css, t.own ? 'Tailwind’s ' + t.value + ', named by its role: ' + usesText(counted.get(t.key)!.kinds) + '.' : t.value.toUpperCase() + ', typed out in classes, named by its role: ' + usesOf(t) + '.', inConfig(t.css) ? t.name : undefined)
  // The stylesheet: one new line per name under :root (and .dark for a color), and its Tailwind name in @theme inline
  const tokened = [...roles.map(r => ({ name: r.name, css: byKey.get(r.value)!.value, ns: 'color' })), ...typedIn.filter(t => !reused.has(t.name)).map(t => ({ name: t.name, css: t.css.toUpperCase(), ns: 'color' }))]
  // A class can read a token only through its Tailwind name in the stylesheet: a class that names nothing paints nothing (test round
  // 9, Ines: an invisible button). Missing, it is added beside the others
  const fresh: string[] = [], blocks = new Set<string>()
  const mapped = [...new Set(mergeIn.map(m => m.into))].filter(into => !config && !givenHere(into) && !inTheme(into)).flatMap(into => {
    const name = cssName(into).slice(2), at = (variable: string) => new RegExp('(?:^|[\\s;{])' + variable + '\\s*:\\s*([^;]+);').exec(css)?.[1].trim()
    if (at('--color-' + name)) return []
    const value = at('--' + name)
    // A token only the system holds (a look drafted from references) comes into the stylesheet with its value, so the pages can read it
    // (test round 9, Leo: every page lost its color)
    if (!value) fresh.push(into)
    return ['--color-' + name + ': ' + (value && /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%/.test(value) ? 'hsl(var(--' + name + '))' : 'var(--' + name + ')') + ';']
  })
  // Tailwind's own names for the lined colors, beside the app's: in @theme inline a class takes what the line says, so it says what the
  // token's own line there does
  const linedAs = lined.map(m => {
    const name = classInto(m.into)!, said = new RegExp('(?:^|[\\s;{])--color-' + name + '\\s*:\\s*([^;]+);').exec(css)?.[1].trim()
    return '--color-' + m.key + ': ' + (theme && said && /var\(/.test(said) ? said : said ? 'var(--color-' + name + ')' : 'var(--' + name + ')') + ';'
  })
  mapped.push(...linedAs)
  const plain = theme ?? spotIn(css, s => s === '@theme')
  // The same colors in the stylesheet's own rules, such as body { color: #0b2016 }: never in a variable, a comment or a rule for dark
  const ruled: Insert[] = []
  if (!config && stylesheet && /\.css$/.test(stylesheet.path)) {
    const bare = css.replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)|"[^"\n]*"|'[^'\n]*'/g, text => text.replace(/[^\n]/g, ' '))
    const reads = new Map([...typedIn.map(t => [t.css.toLowerCase(), paintOf(t.name), t.keep] as const), ...mergeIn.map(m => [m.css.toLowerCase(), paintOf(m.into), undefined] as const)].map(([hex, variable, keep]) => [hex, { variable, keep }] as const))
    for (const m of bare.matchAll(/(?<=[\s:,(])#[\da-f]{3,8}(?![\w-])/gi)) {
      const to = reads.get(m[0].toLowerCase()), start = Math.max(...[';', '{', '}'].map(end => bare.lastIndexOf(end, m.index))) + 1
      if (!to?.variable || to.keep?.some(kept => kept === stylesheet.path || kept === stylesheet.path + ':' + css.slice(0, m.index).split('\n').length)) continue
      if (!/^\s*(?!--)[a-z-]+\s*:/.test(bare.slice(start, m.index))) continue
      // Every block the line is in
      let depth = 0, dark = false
      for (let i = m.index; i >= 0; i--) if (bare[i] === '}') depth++; else if (bare[i] === '{' && depth-- === 0) { depth = 0; const from = Math.max(...[';', '{', '}'].map(end => bare.lastIndexOf(end, i - 1))) + 1; if (/dark/i.test(css.slice(from, i))) dark = true }
      if (!dark) ruled.push({ at: m.index, drop: m[0].length, text: 'var(' + to.variable + ')' })
    }
  }
  // Beside the app's own values in a plain @theme, the line is a token as well: left out, the next look at the code would list it as new
  for (const m of lined) if (inTheme(m.into)) changes.push({ kind: 'token', id: 'color.' + m.key, value: { type: 'color', value: '{' + m.into + '}', description: 'Tailwind’s ' + m.key + ', kept as the name of classes that read ' + m.into + '.' } as Token })
  if (config && tokened.length) {
    // The names go in the config. A variable holds three numbers, so bg-brand/50 and bg-opacity-50 work as they do on a typed color
    const channels = (hex: string) => { const v = hex.slice(1), full = v.length === 3 ? [...v].map(c => c + c).join('') : v; return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)).join(' ') }
    const lines = tokened.filter(t => !inConfig(t.css)).map(t => cssName(t.name) + ': ' + channels(t.css) + ';')
    if (lines.length) {
      blocks.add(':root')
      const inserts = linesIn(root!, lines)
      if (dark) { blocks.add('.dark'); inserts.push(...linesIn(dark, lines)) }
      changes.push({ kind: 'code', id: stylesheet!.path, value: { edits: lineEdits(css, inserts) } })
    }
    changes.push({ kind: 'code', id: config.path, value: { edits: config.add(tokened.map(t => ({ name: t.name, value: inConfig(t.css) ? t.css : 'rgb(var(' + cssName(t.name) + ') / <alpha-value>)' }))) } })
  } else if (mapped.length && !tokened.length && !fresh.length) {
    blocks.add(theme || !plain ? '@theme inline' : '@theme')
    changes.push({ kind: 'code', id: stylesheet!.path, value: { edits: lineEdits(css, [...ruled, ...(plain ? linesIn(plain, mapped) : [{ at: css.trimEnd().length, text: '\n\n@theme inline {\n' + mapped.map(l => '  ' + l).join('\n') + '\n}' }])]) } })
  }
  else if (tokened.length || fresh.length) {
    const inserts: Insert[] = [...ruled]
    // A stylesheet that keeps its names in a plain @theme, or has none yet, gets the block
    const add = (block: string, spot: Spot | undefined, lines: string[]) => { blocks.add(block); inserts.push(...(spot ? linesIn(spot, lines) : [{ at: css.trimEnd().length, text: '\n\n' + block + ' {\n' + lines.map(l => '  ' + l).join('\n') + '\n}' }])) }
    add(':root', root, [...tokened.map(t => cssName(t.name) + ': ' + t.css + ';'), ...fresh.map(name => cssName(name) + ': ' + colorOf(name) + ';')])
    const colored = tokened.filter(t => t.ns === 'color')
    const darkMode = modes.find(m => /dark/i.test(m))
    if (dark && (colored.length || fresh.length)) add('.dark', dark, [...colored.map(t => cssName(t.name) + ': ' + t.css + ';'), ...fresh.map(name => cssName(name) + ': ' + (colorOf(name, darkMode) ?? colorOf(name)) + ';')])
    if (theme) add('@theme inline', theme, [...tokened.map(t => '--' + t.ns + '-' + t.name + ': var(' + cssName(t.name) + ');'), ...mapped])
    // @theme inline is Tailwind's: an app without it reads var(--name), and a browser would skip the block (22 Dec)
    const tailwind = roles.length > 0 || typedIn.length > 0 || mapped.length > 0 || sources.some(f => /\.(css|pcss)$/.test(f.path) && /@import\s+["']tailwindcss|@tailwind\b|@theme\b/.test(f.text))
    if (!theme && tailwind) blocks.add('@theme inline')
    if (!theme && tailwind) inserts.push({ at: css.trimEnd().length, text: '\n\n@theme inline {\n' + [...tokened.map(t => '--' + t.ns + '-' + t.name + ': var(' + cssName(t.name) + ');'), ...mapped].map(l => '  ' + l).join('\n') + '\n}' })
    changes.push({ kind: 'code', id: stylesheet!.path, value: { edits: lineEdits(css, inserts) } })
  }
  else if (ruled.length) changes.push({ kind: 'code', id: stylesheet!.path, value: { edits: lineEdits(css, ruled) } })
  changes.push(...swaps)
  for (const [key, n] of paintedKeys) if (!counted.has(key)) counted.set(key, { classes: n, kinds: {} })
  const typedRoles: ColorRole[] = typedIn.map(t => ({ name: reused.has(t.name) && config ? classOf(t.name)! : t.name, ...(config && (reused.has(t.name) ? classOf(t.name) !== t.name : inConfig(t.css)) ? { id: reused.has(t.name) ? t.name : idOf(t.name, t.css) } : {}), value: t.own ? t.value : t.css.toUpperCase(), uses: usesOf(t), classes: counted.get(t.key)!.classes, css: t.css, ...(t.own ? {} : { typed: true as const }), ...(reused.has(t.name) ? { had: true as const } : {}) }))
  const files = swaps.length
  const rationale = input.clean
    ? colorsWhy
    : 'These colors live only in classes, so a new page has no name to reach for. A role says what each one is for. The values stay the same. '
      + (roles.length + typedRoles.length) + (roles.length + typedRoles.length === 1 ? ' color gets a role' : ' colors get a role') + '; ' + classEdits + (classEdits === 1 ? ' class in ' : ' classes in ') + files + (files === 1 ? ' file' : ' files') + (classEdits === 1 ? ' reads' : ' read') + (roles.length + typedRoles.length === 1 ? ' it.' : ' them.')
      + (input.questions.length ? ' ' + input.questions.length + (input.questions.length === 1 ? ' question' : ' questions') + ' before it can be applied.' : '')
  // Colors still typed out in the code once this is applied, said in one line on the page
  const after = new Map(changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))
  const left = input.clean ? new Set(own.filter(f => !/\.(css|scss)$/.test(f.path)).flatMap(f => { const lines = f.text.split(/\r?\n/); for (const e of after.get(f.path) ?? []) lines[e.line - 1] = e.after; return literalsIn(lines.join('\n')) }).map(v => v.toLowerCase())).size : 0
  const questions = input.questions.map(q => ({ ...q, ...(byKey.get(q.value) ? { css: byKey.get(q.value)!.value } : /^#/.test(q.value) ? { css: hexOf(q.value) } : {}) }))
  return { unmerged, draft: { title: input.title?.trim() || 'Colors as tokens', rationale: input.why?.trim() || rationale, changes },
    origin: { kind: 'color-roles', roles: [...roles, ...typedRoles], ...(mergeIn.length ? { merged: mergeIn.map(m => ({ value: m.value, into: m.into, classes: isLined.has(m.key) ? byKey.get(m.key)!.uses : counted.get(m.key)!.classes, css: m.css, intoCss: byKey.get(input.names.find(n => n.name === m.into)?.value ?? '')?.value ?? typedIn.find(t => t.name === m.into)?.css ?? colorOf(m.into) })) } : {}), ...(blocks.size ? { blocks: [...blocks] } : {}), ...(config && tokened.length ? { config: config.path } : {}), questions, stay, ...(input.clean ? { clean: true as const, ...(left ? { left } : {}) } : {}), ...(lined.length ? { lined: lined.map(({ value, into, places }) => ({ value, into, places })) } : {}), ...(stillTyped.length ? { still: stillTyped.map(({ value, places }) => ({ value, places })) } : {}) } }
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
    const change = proposal.changes.find(c => c.kind === 'token' && c.id === (role.id ?? role.name)), read = role.css ? readValue(role.css) : undefined
    const token = change?.kind === 'token' ? change.value : undefined
    if (!token || !read || 'issue' in read) return true
    // Or it points at Tailwind's own color, which the system has too and this change leaves alone (Tailwind 3 on a Bolt app, 23 Dec)
    const own = 'color.' + role.value, points = proposal.changes.some(c => c.kind === 'token' && c.id === own) ? undefined : '{' + own + '}'
    return [token.value, ...Object.values(token.modes ?? {})].every(value => value === points || JSON.stringify(value) === JSON.stringify(read.value))
  })
}
