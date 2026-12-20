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

export type ColorRole = { name: string; value: string; uses: string; classes: number; /** The palette's own value, for its swatch */ css: string }
export type ColorQuestion = { value: string; text: string; css?: string }
export type ColorRoles = { kind: 'color-roles'; thread?: string; roles: ColorRole[]; questions: ColorQuestion[]; stay: string[]; kept?: string[]
  /** An outside agent's draft (D119, sc-agent-draft): who, and the calls it made before proposing */ agent?: string; calls?: string[] }
export type Source = { path: string; text: string }

const utility = '(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow|inset-shadow|inset-ring)'
const markup = /\.(tsx|jsx|mdx|html|vue|svelte|astro)$/
/** How a color's uses read, in words: "fills 6, text 6, lines 7" */
export const usesText = (kinds: Record<string, number> = {}) => Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
  const word = k === 'fill' ? 'fills' : k === 'line' ? 'lines' : k === 'placeholder' ? 'placeholders' : k === 'hover fill' ? 'hover fills' : k === 'hover text' ? 'hover text' : k === 'hover line' ? 'hover lines' : k
  // One of a kind reads as a count first, as the frame writes it: "text 19, 1 fill"
  return n === 1 ? '1 ' + k : word + ' ' + n }).join(', ')

/** Where a block's last declaration sits, to add a line after it: the first block whose selector matches, outside @layer and @media */
function lastLineOf(css: string, match: (selector: string) => boolean) {
  const lines = css.split(/\r?\n/)
  const stack: { selector: string; last: number }[] = []
  let start = 0, line = 1
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '\n') line++
    if (c === '{') { stack.push({ selector: css.slice(start, i).trim().split('\n').pop()!.trim(), last: 0 }); start = i + 1 }
    else if (c === ';') { if (stack.length) stack[stack.length - 1].last = line; start = i + 1 }
    else if (c === '}') {
      const block = stack.pop()
      if (block && block.last && match(block.selector) && !stack.some(s => /^@(layer|media)/.test(s.selector))) return { line: block.last, text: lines[block.last - 1] }
      start = i + 1
    }
  }
  return undefined
}
const indent = (text: string) => /^\s*/.exec(text)![0]

/** The one change: tokens, the stylesheet's new lines and the class swaps. Throws, in words the agent can act on, when a name breaks the rules. */
export function colorRolesDraft(input: { names: { value: string; name: string }[]; questions: ColorQuestion[]; title?: string; why?: string }, colors: CodeValue[], sources: Source[], stylesheet: Source, modes: string[], taken: (name: string) => boolean): { draft: Draft; origin: ColorRoles } {
  const byKey = new Map(colors.map(c => [c.key, c]))
  const seen = new Set<string>()
  for (const { value, name } of input.names) {
    const color = byKey.get(value)
    if (!color) throw new Error(value + ' isn’t a color your classes use outside the system. Name only the colors in the code only.')
    if (color.uses < 3) throw new Error(value + ' is used ' + color.uses + (color.uses === 1 ? ' time' : ' times') + ': a color used once or twice stays a class.')
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) throw new Error(name + ' isn’t a name a class can use: lowercase words joined by hyphens, such as ink-muted.')
    if (seen.has(name) || taken(name)) throw new Error(name + ' is taken. Pick another name.')
    if (input.names.filter(n => n.value === value).length > 1) throw new Error(value + ' has two names. Give it one, or ask the person.')
    seen.add(name)
  }
  for (const q of input.questions) if (!byKey.get(q.value)) throw new Error(q.value + ' isn’t a color in the code only.')
  if (!input.names.length) throw new Error('Name at least one color.')
  const roles: ColorRole[] = input.names.map(({ value, name }) => ({ name, value, uses: usesText(byKey.get(value)!.kinds), classes: byKey.get(value)!.uses, css: byKey.get(value)!.value }))
  const asked = new Set(input.questions.map(q => q.value)), named = new Set(input.names.map(n => n.value))
  // Only a color used once or twice stays a class by the rule; one this change doesn't name is just left for later
  const stay = colors.filter(c => !asked.has(c.key) && !named.has(c.key) && c.uses < 3).map(c => c.key)
  // Tokens: the palette's value, the same in every mode (nothing moves on screen)
  const changes: Change[] = []
  for (const role of roles) {
    const read = readValue(byKey.get(role.value)!.value)
    if (!read || 'issue' in read || read.type !== 'color') throw new Error(role.value + '’s value can’t be read as a color.')
    const token = { type: 'color', value: read.value, description: 'Tailwind’s ' + role.value + ', named by its role: ' + role.uses + '.', ...(modes.length > 1 ? { modes: Object.fromEntries(modes.slice(1).map(m => [m, read.value])) } : {}) } as Token
    changes.push({ kind: 'token', id: role.name, value: token })
  }
  // The stylesheet: one new line per role under :root and .dark, and its --color- name in @theme inline
  const css = stylesheet.text
  const root = lastLineOf(css, s => s === ':root'), dark = lastLineOf(css, s => s === '.dark'), theme = lastLineOf(css, s => /^@theme\s+inline$/.test(s))
  if (!root) throw new Error(stylesheet.path + ' has no :root block to add the tokens to.')
  const edits = new Map<number, { before: string; after: string }>()
  const add = (at: { line: number; text: string }, lines: string[]) => { const was = edits.get(at.line); edits.set(at.line, { before: at.text, after: [was?.after ?? at.text, ...lines.map(l => indent(at.text) + l)].join('\n') }) }
  add(root, roles.map(r => cssName(r.name) + ': ' + byKey.get(r.value)!.value + ';'))
  if (dark) add(dark, roles.map(r => cssName(r.name) + ': ' + byKey.get(r.value)!.value + ';'))
  if (theme) add(theme, roles.map(r => '--color-' + r.name + ': var(' + cssName(r.name) + ');'))
  const cssEdits = [...edits].map(([line, e]) => ({ line, ...e }))
  if (!theme) { const lines = css.split(/\r?\n/); let last = lines.length; while (last > 1 && !lines[last - 1].trim()) last--; cssEdits.push({ line: last, before: lines[last - 1], after: lines[last - 1] + '\n\n@theme inline {\n' + roles.map(r => '  --color-' + r.name + ': var(' + cssName(r.name) + ');').join('\n') + '\n}' }) }
  changes.push({ kind: 'code', id: stylesheet.path, value: { edits: cssEdits.sort((a, b) => a.line - b.line) } })
  // The classes: every line that writes a named color, all of its colors swapped at once
  const names = new Map(roles.map(r => [r.value, r.name]))
  const swap = new RegExp('(?<![\\w-])((?:[\\w-]+:)*' + utility + ')-(' + [...names.keys()].sort((a, b) => b.length - a.length).map(v => v.replace(/-/g, '\\-')).join('|') + ')(\\/\\d+)?(?![\\w-])', 'g')
  let classEdits = 0
  for (const source of sources) {
    if (!markup.test(source.path)) continue
    const fileEdits: { line: number; before: string; after: string }[] = []
    source.text.split(/\r?\n/).forEach((text, i) => {
      const after = text.replace(swap, (_, prefix: string, value: string, alpha = '') => { classEdits++; return prefix + '-' + names.get(value) + alpha })
      if (after !== text) fileEdits.push({ line: i + 1, before: text, after })
    })
    if (fileEdits.length) changes.push({ kind: 'code', id: source.path, value: { edits: fileEdits } })
  }
  const files = changes.filter(c => c.kind === 'code').length - 1
  const rationale = 'These colors live only in classes, so a new page has no name to reach for. A role says what each one is for. The values stay exact, so nothing on your screens moves. '
    + roles.length + (roles.length === 1 ? ' color gets a role' : ' colors get a role') + '; ' + classEdits + ' classes in ' + files + (files === 1 ? ' file' : ' files') + ' read them.'
    + (input.questions.length ? ' ' + input.questions.length + (input.questions.length === 1 ? ' question' : ' questions') + ' before it can be applied.' : '')
  return { draft: { title: input.title?.trim() || 'Colors as tokens', rationale: input.why?.trim() || rationale, changes }, origin: { kind: 'color-roles', roles, questions: input.questions.map(q => ({ ...q, css: byKey.get(q.value)!.value })), stay } }
}
