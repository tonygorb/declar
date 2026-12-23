// A system that moves into an app (D077): the tokens the app didn't have, written into its stylesheet, so its pages and the person's
// agent can use them. The first mode goes under :root, each other mode where the app keeps that mode. Nothing on a page changes:
// a name the code already sets or reads is left out, and so is a Tailwind name that a class already says.
import { lineEdits, linesIn, spotIn, tailwindTakes, utility, type Insert, type Source, type Spot } from './color-roles.ts'
import { cssName, declarations, modeSlug, modesOf, resolveToken, type System, type Token } from './system.ts'

type Edit = { line: number; before: string; after: string }
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** The stylesheet's edits with the added tokens' lines in them. `own` are the edits the change makes there already */
export function addTokens(sheet: Source, own: Edit[], system: System, added: string[], code: Source[]): Edit[] {
  const lines = sheet.text.split(/\r?\n/), after = new Map(own.map(edit => [edit.line, edit.after]))
  const mid = lines.map((line, i) => (after.get(i + 1) ?? line).replace(/\r\n/g, '\n')), css = mid.join('\n')
  const all = [...code.filter(file => file.path !== sheet.path).map(file => file.text), css]
  const says = (name: string) => all.some(text => new RegExp('(?<![\\w-])' + name + '(?![\\w-])').test(text))
  const sets = (name: string) => new RegExp('(?<![\\w-])' + name + '\\s*:').test(bare(css))
  const nameOf = (line: string) => line.slice(0, line.indexOf(':'))
  const written = (id: string, token: Token, mode?: string) => declarations({ ...system, tokens: { [id]: token } }, mode, true)
  const fresh = added.filter(id => Object.hasOwn(system.tokens, id) && !written(id, system.tokens[id]).some(line => says(nameOf(line))))
  const coming = new Set(fresh.flatMap(id => written(id, system.tokens[id]).map(nameOf)))
  // A line may only read a variable the stylesheet has: one that points at a token held elsewhere takes that token's own value
  const reads = (list: string[]) => list.every(line => [...line.matchAll(/var\(\s*(--[\w-]+)/g)].every(([, name]) => coming.has(name) || sets(name)))
  const linesOf = (id: string, mode?: string) => {
    const list = written(id, system.tokens[id], mode)
    if (reads(list)) return list
    try { const flat = written(id, { ...resolveToken(system.tokens, id, mode) } as Token); return reads(flat) ? flat : [] } catch { return [] }
  }
  const others = modesOf(system).slice(1), base = fresh.filter(id => linesOf(id).length)
  if (!base.length) return own
  const inserts: Insert[] = [], end: string[] = []
  const put = (spot: Spot | undefined, selector: string, list: string[], media?: string) => {
    if (!list.length) return
    if (spot) { inserts.push(...linesIn(spot, list)); return }
    const pad = media ? '  ' : ''
    end.push((media ? media + ' {\n' : '') + pad + selector + ' {\n' + list.map(line => pad + '  ' + line).join('\n') + '\n' + pad + '}' + (media ? '\n}' : ''))
  }
  const layers = /^@(layer(?!\s+base\b)|media)/, find = (match: (selector: string) => boolean) => spotIn(css, match, layers)
  const root = find(selector => selector === ':root')
  put(root, ':root', base.flatMap(id => linesOf(id)).map(line => line + ';'))
  for (const mode of others) {
    const slug = modeSlug(mode), dark = /(^|-)dark(-|$)/.test(slug)
    const list = base.filter(id => Object.hasOwn(system.tokens[id].modes ?? {}, mode)).flatMap(id => linesOf(id, mode)).map(line => line + ';')
    const at = find(selector => (dark && /^(?:html|:root)?\.dark$/.test(selector)) || new RegExp('^(?:html|:root)?\\[data-(?:theme|mode)=["\']?' + slug + '["\']?\\]$').test(selector))
    // A block before :root would lose to it, so its lines go after
    const spot = at && root && at.at > root.at ? at : undefined
    const follows = dark && !at && /@media[^{]*prefers-color-scheme:\s*dark/.test(bare(css))
    put(spot, follows ? ':root' : dark ? '.dark' : '[data-theme="' + slug + '"]', list, follows ? '@media (prefers-color-scheme: dark)' : undefined)
  }
  // Tailwind 4 reads a color by the name it has in the theme. A name Tailwind has, or a class the code already says, stays as it is
  if (code.some(file => /\.(css|pcss)$/.test(file.path) && /@import\s+["']tailwindcss|@theme\b/.test(bare(file.text)))) {
    const names = base.filter(id => system.tokens[id].type === 'color').map(id => cssName(id).slice(2))
      .filter(name => !name.startsWith('color-') && /^[a-z][\w-]*$/.test(name) && !tailwindTakes(name) && !says('--color-' + name) && !says(utility + '-' + name))
    put(find(selector => /^@theme\s+inline$/.test(selector)), '@theme inline', names.map(name => '--color-' + name + ': var(--' + name + ');'))
  }
  if (end.length) inserts.push({ at: css.trimEnd().length, text: '\n\n' + end.join('\n\n') })
  // Back to the lines the file has now: an edit made before may have put more lines into one
  const starts: number[] = []
  let row = 1
  for (const line of mid) { starts.push(row); row += line.split('\n').length }
  const more = new Map(lineEdits(css, inserts).map(edit => [edit.line, edit.after]))
  return lines.flatMap((before, i): Edit[] => {
    const now = mid[i].split('\n').map((line, j) => more.get(starts[i] + j) ?? line).join('\n')
    return now === before ? [] : [{ line: i + 1, before, after: now }]
  })
}
