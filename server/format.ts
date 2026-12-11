// Writes JSON in the layout of an existing file so rewrites only show real changes.
// Keeps the template's key order, number and string spelling (such as 1.0), indent and final newline.

type Entry = { keyRaw: string; node: Layout }
type Layout =
  | { kind: 'object'; entries: Map<string, Entry> }
  | { kind: 'array'; items: Layout[] }
  | { kind: 'scalar'; raw: string; value: unknown }

const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y

function parseLayout(text: string): Layout {
  let at = 0
  const space = () => { while (at < text.length && ' \t\r\n'.includes(text[at])) at++ }
  const fail = (): never => { throw new SyntaxError('Unexpected JSON at ' + at) }
  const string = () => {
    const start = at++
    while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1
    if (text[at++] !== '"') fail()
    const raw = text.slice(start, at)
    return { raw, value: JSON.parse(raw) as string }
  }
  const value = (): Layout => {
    space()
    const char = text[at]
    if (char === '{') {
      at++
      const entries = new Map<string, Entry>()
      space()
      if (text[at] === '}') { at++; return { kind: 'object', entries } }
      for (;;) {
        space()
        if (text[at] !== '"') fail()
        const key = string()
        space()
        if (text[at++] !== ':') fail()
        entries.set(key.value, { keyRaw: key.raw, node: value() })
        space()
        if (text[at] === ',') { at++; continue }
        if (text[at++] !== '}') fail()
        return { kind: 'object', entries }
      }
    }
    if (char === '[') {
      at++
      const items: Layout[] = []
      space()
      if (text[at] === ']') { at++; return { kind: 'array', items } }
      for (;;) {
        items.push(value())
        space()
        if (text[at] === ',') { at++; continue }
        if (text[at++] !== ']') fail()
        return { kind: 'array', items }
      }
    }
    if (char === '"') return { kind: 'scalar', ...string() }
    for (const [raw, literal] of [['true', true], ['false', false], ['null', null]] as const) {
      if (text.startsWith(raw, at)) { at += raw.length; return { kind: 'scalar', raw, value: literal } }
    }
    numberPattern.lastIndex = at
    const match = numberPattern.exec(text)
    if (!match) fail()
    at += match![0].length
    return { kind: 'scalar', raw: match![0], value: Number(match![0]) }
  }
  const root = value()
  space()
  if (at !== text.length) fail()
  return root
}

// The first object entry of a map serves as the key-order hint for entries the template lacks.
function siblingHint(layout?: Layout) {
  if (layout?.kind !== 'object') return undefined
  for (const { node } of layout.entries.values()) if (node.kind === 'object') return node
  return undefined
}

function render(value: unknown, layout: Layout | undefined, hint: Layout | undefined, indent: string, depth: number): string | undefined {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return undefined
  if (value === null || typeof value !== 'object') {
    if (layout?.kind === 'scalar' && Object.is(layout.value, value)) return layout.raw
    return JSON.stringify(value)
  }
  const inner = '\n' + indent.repeat(depth + 1)
  const close = '\n' + indent.repeat(depth)
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    const items = layout?.kind === 'array' ? layout.items : []
    return '[' + value.map((item, index) => inner + (render(item, items[index], undefined, indent, depth + 1) ?? 'null')).join(',') + close + ']'
  }
  const record = value as Record<string, unknown>
  const own = layout?.kind === 'object' ? layout : undefined
  const order = own ?? (hint?.kind === 'object' ? hint : undefined)
  const known = order ? [...order.entries.keys()].filter(key => Object.hasOwn(record, key)) : []
  const keys = [...known, ...Object.keys(record).filter(key => !known.includes(key))]
  const sibling = siblingHint(own)
  const parts: string[] = []
  for (const key of keys) {
    const entry = own?.entries.get(key)
    const childHint = entry ? undefined : order?.entries.get(key)?.node ?? sibling
    const text = render(record[key], entry?.node, childHint, indent, depth + 1)
    if (text !== undefined) parts.push(inner + (entry?.keyRaw ?? JSON.stringify(key)) + ': ' + text)
  }
  return parts.length ? '{' + parts.join(',') + close + '}' : '{}'
}

export function formatLike(data: unknown, template?: string) {
  let layout: Layout | undefined
  let indent = '  '
  let newline = '\n'
  let lineBreak = '\n'
  if (template !== undefined) {
    try {
      layout = parseLayout(template)
      indent = /^[{[]\r?\n([ \t]+)\S/.exec(template.trimStart())?.[1] ?? indent
      newline = /\r?\n$/.exec(template)?.[0] ?? ''
      if (template.includes('\r\n')) lineBreak = '\r\n'
    } catch { layout = undefined }
  }
  const text = render(data, layout, undefined, indent, 0) ?? 'null'
  return (lineBreak === '\r\n' ? text.replaceAll('\n', '\r\n') : text) + newline
}
