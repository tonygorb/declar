// Writes a component from repeated markup, and points its copies at it (component cleanup, 23 Dec). Only the look is taken out of a
// place: its tag, and the attributes the component now holds. Everything else there stays letter for letter. What this writes is
// never trusted for having been written here: part-proof.ts reads the result back.
import { attrsOf, classList, fixed, parseCode, tagOf, walk, type Node, type Source } from './parts.ts'

export type Variant = { name?: string; className: string; style?: Record<string, unknown>; places: { file: string; line: number; at?: number }[] }
export type PartPlan = {
  name: string; tag: string; variants: Variant[]
  /** One line on what it is for, kept above it */ purpose?: string
  /** The file the component goes in, or is in already */ file: string; exists?: { exported: 'named' | 'default'; prop?: string; fixed: Record<string, unknown> }
  /** How a file names the component's file in an import */ specifier: (from: string) => string
  /** The app turns JSX into React.createElement, so a file with JSX needs React by name */ classic?: boolean
}
export type Span = { start: number; end: number; text: string }

/** How a file is written: its quotes, and whether its lines end in a semicolon */
export function styleOf(text: string) {
  const semis = (text.match(/;[ \t]*\r?$/gm) ?? []).length, imports = (text.match(/^import .*$/gm) ?? [])
  return { semi: imports.length ? imports.filter(l => /;\s*$/.test(l)).length > imports.length / 2 : semis > 3, quote: (text.match(/from\s+"/g) ?? []).length >= (text.match(/from\s+'/g) ?? []).length ? '"' : "'" }
}
export const applySpans = (text: string, spans: Span[]) => [...spans].sort((a, b) => b.start - a.start || b.end - a.end).reduce((t, s) => t.slice(0, s.start) + s.text + t.slice(s.end), text)

const code = (value: unknown, q: string): string => typeof value === 'string' ? (value.includes(q) || /[\n\\]/.test(value) ? JSON.stringify(value) : q + value + q)
  : Array.isArray(value) ? '[' + value.map(v => code(v, q)).join(', ') + ']'
  : value && typeof value === 'object' ? '{ ' + Object.entries(value).map(([k, v]) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : code(k, q)) + ': ' + code(v, q)).join(', ') + ' }' : String(value)
/** Classes, letter for letter: Tailwind reads the file as text, so nothing in them may be escaped */
const letters = (value: string, quotes = ['"', "'"]) => { const q = quotes.find(q => !value.includes(q)); if (!q || /\n|&[#\w]+;/.test(value)) throw new Error('A class here can’t be written the same way in another file. Leave these as they are.'); return q + value + q }
/** One attribute, written the short way when it can be */
const attr = (name: string, value: unknown) => value === true ? name : name === 'className' && typeof value === 'string' ? 'className=' + letters(value) : typeof value === 'string' && !/["\n]|&[#\w]+;/.test(value) ? name + '="' + value + '"' : name + '={' + code(value, "'") + '}'

export type Written = { file?: { path: string; text: string }; edits: Map<string, Span[]>; prop?: string }

export function writePart(plan: PartPlan, sources: Source[]): Written {
  const byPath = new Map(sources.map(s => [s.path, s])), edits = new Map<string, Span[]>()
  const files = new Map<string, { ast: Node; places: { node: Node; attrs: Map<string, Node | null>; variant: Variant; written: Map<string, Node> }[] }>()
  for (const variant of plan.variants) for (const place of variant.places) {
    const source = byPath.get(place.file)
    if (!source) throw new Error(place.file + ' isn’t a file Declar reads.')
    let entry = files.get(place.file)
    if (!entry) { const ast = parseCode(source.path, source.text); if (!ast) throw new Error(place.file + ' can’t be read.'); files.set(place.file, entry = { ast, places: [] }) }
    const found: Node[] = []
    walk(entry.ast, n => {
      if (n.type !== 'JSXElement' || n.loc.start.line !== place.line || place.at !== undefined && n.start !== place.at || tagOf(n.openingElement.name) !== plan.tag || entry!.places.some(p => p.node === n)) return
      const attrs = attrsOf(n.openingElement), cls = attrs?.has('className') ? fixed(attrs.get('className')) : '', style = attrs?.has('style') ? fixed(attrs.get('style')) : undefined
      if (typeof cls === 'string' && classList(cls) === variant.className && JSON.stringify(style ?? null) === JSON.stringify(variant.style ?? null)) found.push(n)
    })
    if (!found.length) throw new Error(place.file + ' line ' + place.line + ' changed. Read the parts again.')
    const node = found[0], attrs = attrsOf(node.openingElement)!
    entry.places.push({ node, attrs, variant, written: new Map((node.openingElement.attributes as Node[]).filter(a => a.type === 'JSXAttribute').map(a => [tagOf(a.name), a])) })
  }
  const all = [...files.values()].flatMap(f => f.places)
  // Its type and its role are the component's when every place writes the same ones. Everything else is the place's own: where a link
  // goes, what it is called. A spread comes after them, as it does now
  const shared = new Map<string, unknown>()
  const host = /^[a-z]/.test(plan.tag) && !plan.tag.includes('.')
  // Only an element's own: a prop another component needs is asked for at each place, so it stays there
  if (!plan.exists && host) for (const [name, value] of all[0].attrs) {
    const v = fixed(value)
    if (!/^(type|role)$/.test(name) || v === undefined) continue
    if (all.every(p => p.attrs.has(name) && JSON.stringify(fixed(p.attrs.get(name))) === JSON.stringify(v)) && all.every(p => { const list = p.node.openingElement.attributes as Node[], spread = list.findIndex(a => a.type !== 'JSXAttribute'); return spread < 0 || list.indexOf(p.written.get(name)!) < spread })) shared.set(name, v)
  }
  const many = plan.variants.length > 1
  if (many && new Set(plan.variants.map(v => JSON.stringify(v.style ?? null))).size > 1) throw new Error('These have different styles, so they can’t be one component.')
  // A JavaScript string writes a backslash twice, and Tailwind reads the source as text: it would be another class there
  if (many && plan.variants.some(v => v.className.includes('\\'))) throw new Error('A class with a backslash can’t go in a table of looks. Make one look at a time.')
  const prop = plan.exists ? plan.exists.prop : many ? ['variant', 'look', 'kind'].find(p => !all.some(place => place.attrs.has(p))) : undefined
  const takes = plan.exists ? plan.exists.fixed : Object.fromEntries(shared)
  const base = plan.tag.split('.')[0]
  for (const [path, { ast, places }] of files) {
    const text = byPath.get(path)!.text, spans: Span[] = [], style = styleOf(text)
    for (const { node, written, variant, attrs } of places) {
      const open = node.openingElement as Node
      spans.push({ start: open.name.start, end: open.name.end, text: plan.name })
      if (node.closingElement) spans.push({ start: node.closingElement.name.start, end: node.closingElement.name.end, text: plan.name })
      let said = prop && variant.name ? prop + '="' + variant.name + '"' : ''
      const gone = new Set<Node>()
      for (const [name, a] of written) if (name === 'className' || name === 'style' || Object.hasOwn(takes, name) && JSON.stringify(fixed(attrs.get(name))) === JSON.stringify(takes[name])) {
        gone.add(a)
        // The variant takes the place of the classes it stands for
        if (said && name !== 'type') { spans.push({ start: a.start, end: a.end, text: said }); said = ''; continue }
        let start = a.start
        while (/\s/.test(text[start - 1])) start--
        spans.push({ start, end: a.end, text: '' })
      }
      // Nothing left on the tag: it closes on its first line
      const last = (open.attributes as Node[]).at(-1)
      if (last && !(prop && variant.name) && (open.attributes as Node[]).every(a => gone.has(a))) { const end = open.end - (open.selfClosing ? 2 : 1); if (end > last.end) spans.push({ start: last.end, end, text: open.selfClosing ? ' ' : '' }) }
    }
    const body = ast.program.body as Node[], imports = body.filter(n => n.type === 'ImportDeclaration')
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    // The tag's own import, once nothing in the file reads it
    if (!host) {
      const mine = new Set(places.flatMap(p => [p.node.openingElement.name, ...(p.node.closingElement ? [p.node.closingElement.name] : [])]).flatMap(n => { let r = n as Node; while (r.type === 'JSXMemberExpression') r = r.object; return [r.start] }))
      let read = false
      for (const n of body) if (n.type !== 'ImportDeclaration') walk(n, x => { if ((x.type === 'Identifier' || x.type === 'JSXIdentifier') && x.name === base && !mine.has(x.start)) read = true })
      const from = imports.find(n => (n.specifiers as Node[]).some(s => s.local.name === base))
      // A comment for TypeScript above the import would fall on the next line
      if (!read && from && !/@ts-[^\n]*\n\s*$/.test(text.slice(0, from.start))) {
        const specs = from.specifiers as Node[], at = specs.findIndex(s => s.local.name === base)
        if (specs.length === 1) { let end = from.end; if (text.slice(end).startsWith('\r\n')) end += 2; else if (text[end] === '\n') end++; spans.push({ start: from.start, end, text: '' }) }
        else if (specs[at].type === 'ImportSpecifier' && specs.filter(s => s.type === 'ImportSpecifier').length > 1) spans.push(at < specs.length - 1 && specs[at + 1].type === 'ImportSpecifier' ? { start: specs[at].start, end: specs[at + 1].start, text: '' } : { start: specs[at - 1].end, end: specs[at].end, text: '' })
        // import Button, { size }: the default goes with its comma; import x, { Button }: the braces go with it
        else if (at === 0) spans.push({ start: specs[0].start, end: specs[0].end + /^\s*,\s*/.exec(text.slice(specs[0].end))![0].length, text: '' })
        else spans.push({ start: specs[at - 1].end, end: specs[at].type === 'ImportSpecifier' ? text.indexOf('}', specs[at].end) + 1 : specs[at].end, text: '' })
      }
    }
    const held = imports.some(n => (n.specifiers as Node[]).some(s => s.local.name === plan.name))
    if (!held) {
      const line = 'import ' + (plan.exists?.exported === 'default' ? plan.name : '{ ' + plan.name + ' }') + ' from ' + style.quote + plan.specifier(path) + style.quote + (style.semi ? ';' : '')
      const last = imports.at(-1), directive = (ast.program.directives as Node[]).at(-1)
      if (last) spans.push({ start: last.end, end: last.end, text: eol + line }); else if (directive) spans.push({ start: directive.end, end: directive.end, text: eol + line }); else {
        // Comments that hold for the whole file stay first
        const whole = ((ast.comments ?? []) as Node[]).filter(c => c.end <= (body[0]?.start ?? 0) && /@ts-|@jsx|eslint-|@license|copyright|@flow|@format/i.test(c.value)).at(-1), at = whole ? whole.end : (ast.program.interpreter as Node | null)?.end
        spans.push(at === undefined ? { start: 0, end: 0, text: line + eol } : { start: at, end: at, text: eol + line })
      }
    }
    edits.set(path, spans)
  }
  if (plan.exists) return { edits, prop }
  // The component itself, written the way the file that uses it most is
  const first = [...files].sort((a, b) => b[1].places.length - a[1].places.length)[0], source = byPath.get(first[0])!
  const { semi, quote } = styleOf(source.text), end = semi ? ';' : '', typed = /\.tsx$/.test(plan.file)
  const asWritten = (v: Variant) => { const p = all.find(p => p.variant === v)!, cls = fixed(p.attrs.get('className')); return p.attrs.has('className') && typeof cls === 'string' ? cls.trim().replace(/\s+/g, ' ') : '' }
  const from = host ? undefined : (first[1].ast.program.body as Node[]).find(n => n.type === 'ImportDeclaration' && (n.specifiers as Node[]).some(s => s.local.name === base))
  const spec = from && (from.specifiers as Node[]).find(s => s.local.name === base)!
  const out: string[] = []
  if (plan.classic) out.push('import * as React from ' + quote + 'react' + quote + end)
  if (typed) out.push('import type { ComponentProps } from ' + quote + 'react' + quote + end)
  if (from && spec) {
    const imported = spec.imported?.name ?? spec.imported?.value
    const what = spec.type === 'ImportDefaultSpecifier' ? base : spec.type === 'ImportNamespaceSpecifier' ? '* as ' + base : '{ ' + (imported === base ? base : imported + ' as ' + base) + ' }'
    const name = from.source.value as string
    // A path beside the file that wrote it means another place from here
    out.push('import ' + what + ' from ' + quote + (/^\.\.?\//.test(name) ? relative(plan.file, join(first[0], name)) : name) + quote + end)
  }
  if (out.length) out.push('')
  const styled = plan.variants[0].style, fixedAttrs = [...shared].map(([n, v]) => attr(n, v))
  if (many) out.push('const looks = {', ...plan.variants.map((v, i) => '  ' + code(v.name!, quote).replace(/^(["'])([A-Za-z_$][\w$]*)\1$/, '$2') + ': ' + letters(asWritten(v), quote === '"' ? undefined : ["'", '"']) + (i < plan.variants.length - 1 ? ',' : '')), '}' + end, '')
  if (plan.purpose) out.push('/** ' + plan.purpose.replace(/[*/]+/g, ' ').replace(/\s+/g, ' ').trim() + ' */')
  const cls = many ? ['className={looks[' + prop + ']}'] : asWritten(plan.variants[0]) ? [attr('className', asWritten(plan.variants[0]))] : []
  const args = many ? '{ ' + prop + ' = ' + code(plan.variants[0].name!, quote) + ', ...props }' : 'props'
  const base2 = host ? "ComponentProps<'" + plan.tag + "'>".replace(/'/g, "'") : many ? 'Omit<ComponentProps<typeof ' + plan.tag + ">, '" + prop + "'>" : 'ComponentProps<typeof ' + plan.tag + '>'
  const type = typed ? ': ' + base2.replace(/'/g, quote) + (many ? ' & { ' + prop + '?: keyof typeof looks }' : '') : ''
  const param = many ? args : '{ ...props }'
  out.push('export function ' + plan.name + '(' + param + type + ') {', '  return <' + [plan.tag, ...fixedAttrs, ...cls, ...(styled ? [attr('style', styled)] : []), '{...props}'].join(' ') + ' />' + end, '}', '')
  const eol = source.text.includes('\r\n') ? '\r\n' : '\n'
  return { file: { path: plan.file, text: out.join('\n').replace(/\n/g, eol) }, edits, prop }
}

// ---------- Paths, as an import writes them
const norm = (path: string) => { const out: string[] = []; for (const part of path.split('/')) if (part === '..') out.pop(); else if (part !== '.' && part) out.push(part); return out.join('/') }
export const join = (from: string, name: string) => norm(from.replace(/[^/]*$/, '') + name)
export function relative(from: string, to: string) {
  const a = from.split('/').slice(0, -1), b = to.split('/')
  while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift() }
  return (a.length ? '../'.repeat(a.length) : './') + b.join('/')
}

/** The lines a file's edits change, as a change keeps them: the lines as they are, and as they will read */
export function lineEditsOf(text: string, spans: Span[]): { line: number; before: string; after: string }[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  const lineAt = (at: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1 } return lo }
  const endOf = (line: number) => { const next = starts[line + 1]; if (next === undefined) return text.length; return text[next - 2] === '\r' ? next - 2 : next - 1 }
  const blocks: { from: number; to: number; spans: Span[] }[] = []
  for (const s of [...spans].sort((a, b) => a.start - b.start || a.end - b.end)) {
    // A line taken out whole goes with the line after it, so no empty line is left in its place
    const from = lineAt(s.start), to = lineAt(s.end), last = blocks.at(-1)
    if (last && from <= last.to) { last.to = Math.max(last.to, to); last.spans.push(s) } else blocks.push({ from, to, spans: [s] })
  }
  return blocks.map(b => {
    const start = starts[b.from], end = endOf(b.to), before = text.slice(start, end)
    const after = applySpans(before, b.spans.map(s => ({ ...s, start: s.start - start, end: s.end - start })))
    return { line: b.from + 1, before: before.replace(/\r\n/g, '\n'), after: after.replace(/\r\n/g, '\n') }
  }).filter(e => e.before !== e.after)
}
