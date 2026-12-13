// D067: the shape of a reply before it renders (reply.tsx): inline code marked as a token pill, hex values written in the
// reply split out for their swatch, nested lists flattened to one level, and a list whose items are only names turned into blocks.
type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] }
const el = (tagName: string, properties: Record<string, unknown>, children: Node[]): Node => ({ type: 'element', tagName, properties, children })
const text = (value: string): Node => ({ type: 'text', value })
const isEl = (node: Node | undefined, ...tags: string[]): boolean => !!node && node.type === 'element' && tags.includes(node.tagName!)
const blank = (node: Node) => node.type === 'text' && !node.value!.trim()
const textOf = (node: Node): string => node.type === 'text' ? node.value! : (node.children ?? []).map(textOf).join('')

// A hex color written in the reply: 6 or 8 digits, or 3 with a letter in them (#fff, not an issue number such as #208)
export const hexRe = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|(?=[0-9]*[a-f])[0-9a-f]{3})(?![0-9a-z])/gi

function splitHex(nodes: Node[]): Node[] {
  return nodes.flatMap(node => {
    if (node.type !== 'text') return [node]
    const value = node.value!
    const out: Node[] = []
    let at = 0
    for (const match of value.matchAll(hexRe)) {
      // The punctuation touching the chip stays on its line with it ("(#f5f1f0)" never breaks after the parenthesis:
      // usability b1-redo-return-96dfbe0), as one unbreakable span
      const start = match.index!, end = start + match[0].length
      const before = /[^\s]*$/.exec(value.slice(at, start))![0], after = /^[^\s#]*/.exec(value.slice(end))![0]
      if (start - before.length > at) out.push(text(value.slice(at, start - before.length)))
      const chip = el('span', { className: ['d-hex'], dataHex: match[0] }, [text(match[0])])
      out.push(before || after ? el('span', { className: ['d-nw'] }, [...(before ? [text(before)] : []), chip, ...(after ? [text(after)] : [])]) : chip)
      at = end + after.length
    }
    if (!out.length) return [node]
    if (at < value.length) out.push(text(value.slice(at)))
    return out
  })
}

// A web address written out in a reply becomes a link, as GitHub Markdown's autolink literals do: one that starts with http://,
// https:// or www. (usability rerun b1-02fd62c: "www.are.na/about" showed as bare text). Trailing punctuation stays text.
export const linkRe = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+[^\s<>"'`.,;:!?)\]]/gi
export const hrefOf = (written: string) => /^https?:\/\//i.test(written) ? written : 'https://' + written
function splitLinks(nodes: Node[]): Node[] {
  return nodes.flatMap(node => {
    if (node.type !== 'text') return [node]
    const out: Node[] = []
    let at = 0
    for (const match of node.value!.matchAll(linkRe)) {
      if (match.index! > at) out.push(text(node.value!.slice(at, match.index)))
      out.push(el('a', { href: hrefOf(match[0]) }, [text(match[0])]))
      at = match.index! + match[0].length
    }
    if (!out.length) return [node]
    if (at < node.value!.length) out.push(text(node.value!.slice(at)))
    return out
  })
}

// The block for a list item that is only names: **Label** (a short description): `a.b.c`, `a.b.d`, `a.e` (three or more)
function group(item: Node): Node | undefined {
  let parts = (item.children ?? []).filter(node => !blank(node))
  if (parts.length === 1 && isEl(parts[0], 'p')) parts = parts[0].children ?? []
  const [label, ...rest] = parts
  if (!isEl(label, 'strong')) return undefined
  const names = rest.filter(node => isEl(node, 'code')).map(textOf)
  if (names.length < 3) return undefined
  const first = rest.findIndex(node => isEl(node, 'code'))
  const between = rest.slice(first).filter(node => !isEl(node, 'code'))
  if (between.some(node => node.type !== 'text' || !/^[\s,;.]*(?:and|or)?[\s,;.]*$/i.test(node.value!))) return undefined
  const lead = rest.slice(0, first)
  if (lead.some(node => node.type !== 'text')) return undefined
  const note = lead.map(textOf).join('').replace(/^[\s:—–(-]+|[\s:—–)-]+$/g, '').replace(/^[(]|[)]$/g, '').trim()
  // The shared prefix is said once, at the right of the header; the pills carry only what differs (#208)
  const split = names.map(name => name.split('.'))
  let common = 0
  while (split.every(segments => segments.length > common + 1 && segments[common] === split[0][common])) common++
  const prefix = split[0].slice(0, common).join('.')
  const pill = (name: string) => el('code', { dataInline: true, dataFull: name }, [text(prefix ? name.slice(prefix.length + 1) : name)])
  return el('div', { className: ['d-grp'] }, [
    el('div', { className: ['gh'] }, [el('b', {}, label!.children ?? []), ...(note ? [el('small', {}, [text(note)])] : []), ...(prefix ? [el('span', { className: ['n'] }, [text(prefix + '.')])] : [])]),
    el('div', { className: ['d-chips'] }, names.map(pill))
  ])
}

function shape(node: Node, parent?: Node) {
  if (isEl(node, 'pre')) return
  if (isEl(node, 'code') && !isEl(parent, 'pre')) { node.properties = { ...node.properties, dataInline: true }; return }
  // Lists are one level deep: a nested list's items follow the item they were under
  if (isEl(node, 'ul', 'ol')) {
    const items: Node[] = []
    for (const child of node.children ?? []) {
      if (!isEl(child, 'li')) { items.push(child); continue }
      const nested = (child.children ?? []).filter(inner => isEl(inner, 'ul', 'ol'))
      child.children = (child.children ?? []).filter(inner => !isEl(inner, 'ul', 'ol'))
      if (nested.length) while (child.children.length && blank(child.children[child.children.length - 1])) child.children.pop()
      items.push(child, ...nested.flatMap(list => list.children ?? []))
    }
    node.children = items
  }
  if (isEl(node, 'a')) return
  for (const child of node.children ?? []) shape(child, node)
  if (node.children && !isEl(node, 'code')) node.children = splitHex(splitLinks(node.children))
}

function blocks(node: Node) {
  node.children = (node.children ?? []).flatMap(child => {
    if (isEl(child, 'ul')) {
      const items = (child.children ?? []).filter(item => isEl(item, 'li'))
      const groups = items.map(group)
      if (items.length && groups.every(Boolean)) return groups as Node[]
    }
    if (child.children) blocks(child)
    return [child]
  })
}

export const rehypeReply = () => (tree: Node) => { shape(tree); blocks(tree) }


/** Only a web address is ever a link's target (never javascript:, data: or a file) */
export const webHref = (href: string) => /^https?:\/\//i.test(href)
/** Plain text cut at each reference's shown name, the name carrying its address (the opening "Start from linear.app and are.na.") */
export function linkParts(text: string, links: { label: string; href: string }[]): { text: string; href?: string }[] {
  const usable = links.filter(link => link.label && webHref(link.href)).sort((a, b) => b.label.length - a.label.length)
  if (!usable.length) return [{ text }]
  const pattern = new RegExp('(' + usable.map(link => link.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')')
  return text.split(pattern).filter(Boolean).map(part => { const link = usable.find(item => item.label === part); return link ? { text: part, href: link.href } : { text: part } })
}
