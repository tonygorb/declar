import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { rehypeReply } from '../src/app/reply-shape.ts'

type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] }
const shape = (markdown: string) => unified().use(remarkParse).use(remarkRehype).use(rehypeReply).runSync(unified().use(remarkParse).parse(markdown)) as Node
const all = (node: Node, tag: string): Node[] => [...(node.tagName === tag ? [node] : []), ...(node.children ?? []).flatMap(child => all(child, tag))]
const text = (node: Node): string => node.type === 'text' ? node.value! : (node.children ?? []).map(text).join('')
const classed = (node: Node, name: string): Node[] => [...((node.properties?.className as string[] | undefined)?.includes(name) ? [node] : []), ...(node.children ?? []).flatMap(child => classed(child, name))]

test('D067: a list of names becomes one block with the shared prefix once', () => {
  const tree = shape('- **Primitives** (raw values): `primitive.color.<hue>`, `primitive.space.1–16`, `primitive.radius.1–4`')
  const [block] = classed(tree, 'd-grp')
  assert.ok(block, 'a .d-grp block')
  assert.equal(all(tree, 'ul').length, 0, 'no list left')
  assert.equal(text(classed(block, 'gh')[0]), 'Primitivesraw valuesprimitive.')
  assert.deepEqual(all(block, 'code').map(text), ['color.<hue>', 'space.1–16', 'radius.1–4'])
  assert.ok(all(block, 'code').every(code => code.properties?.dataInline && String(code.properties.dataFull).startsWith('primitive.')))
})

test('D067: fewer than three names, or other words between them, stay a list', () => {
  assert.equal(classed(shape('- **Two**: `a.b`, `a.c`'), 'd-grp').length, 0)
  assert.equal(classed(shape('- **Mixed**: `a.b`, then `a.c` and `a.d`'), 'd-grp').length, 0)
})

test('D067: lists stay one level; hex values get a swatch; issue numbers do not', () => {
  const tree = shape('- one\n  - two\n- three\n\nBlue #0043D3 and #fff, not #208.')
  assert.equal(all(tree, 'ul').length, 1)
  assert.deepEqual(all(all(tree, 'ul')[0], 'li').map(text), ['one', 'two', 'three'])
  assert.deepEqual(classed(tree, 'd-hex').map(text), ['#0043D3', '#fff'])
})

test('D067: inline code is a pill, a code block is not', () => {
  const tree = shape('Use `ink.2`.\n\n```\nraw\n```')
  const codes = all(tree, 'code')
  assert.equal(codes.length, 2)
  assert.equal(codes[0].properties?.dataInline, true)
  assert.equal(codes[1].properties?.dataInline, undefined)
})

test('D067: a closing choice becomes next-step buttons, recommended first, and leaves the text', async () => {
  const { closingChoice } = await import('../server/composer.ts')
  const out = closingChoice('Rename every token so primitives sort first?\n\nOptions: Draft it this way | Drop the semantic. prefix')
  assert.equal(out?.text, 'Rename every token so primitives sort first?')
  assert.deepEqual(out?.next.map(step => [step.icon, step.label, step.action]), [['arrow-right', 'Draft it this way', 'ask:Draft it this way'], ['arrow-right', 'Drop the semantic. prefix', 'ask:Drop the semantic. prefix']])
  assert.equal(closingChoice('No options here.'), undefined)
  // Token names in a label lose their backticks: a button shows plain text
  assert.deepEqual(closingChoice('Pick one.\n\nOptions: Keep 8px | Lower `radius.control`')!.next.map(step => step.label), ['Keep 8px', 'Lower radius.control'])
  assert.equal(closingChoice('One only.\nOptions: Yes'), undefined)
})

test('a web address in a reply is a link (GitHub autolink literals); code and Markdown links stay as written', async () => {
  const tree = shape('I read www.are.na/about and https://linear.app/method. Not `www.inside.code`, and [Primer](https://primer.style) stays.')
  const links = all(tree, 'a')
  assert.deepEqual(links.map(a => [a.properties?.href, text(a)]), [['https://www.are.na/about', 'www.are.na/about'], ['https://linear.app/method', 'https://linear.app/method'], ['https://primer.style', 'Primer']])
  assert.equal(all(tree, 'code').map(text).join(), 'www.inside.code')
  // The rendered link opens in a new tab with no hold on Declar's window
  const source = (await import('node:fs')).readFileSync(new URL('../src/app/reply.tsx', import.meta.url), 'utf8')
  assert.ok(source.includes('target="_blank" rel="noopener noreferrer"'))
})

// b1-recheck-96dfbe0 item 3: the references dialog and the opening "Start from …" link each reference, the same safe way
test('reference names in the opening message are links; only web addresses ever are', async () => {
  const { linkParts, webHref } = await import('../src/app/reply-shape.ts')
  const links = [{ label: 'linear.app', href: 'https://linear.app/' }, { label: 'are.na', href: 'https://www.are.na/' }, { label: 'x.com', href: 'javascript:alert(1)' }]
  assert.deepEqual(linkParts('Start from linear.app, are.na and x.com.', links), [
    { text: 'Start from ' }, { text: 'linear.app', href: 'https://linear.app/' }, { text: ', ' }, { text: 'are.na', href: 'https://www.are.na/' }, { text: ' and x.com.' }
  ])
  assert.equal(webHref('javascript:alert(1)'), false)
  assert.equal(webHref('https://linear.app/'), true)
})

// b1-redo-return-96dfbe0: "warm off-white (\n#f5f1f0)": the chip and the punctuation touching it are one unbreakable span
test('a color chip keeps the punctuation it touches on its line', () => {
  const tree = shape('A warm off-white (#f5f1f0), and #fff alone.')
  assert.deepEqual(classed(tree, 'd-nw').map(text), ['(#f5f1f0),'])
  assert.deepEqual(classed(tree, 'd-hex').map(text), ['#f5f1f0', '#fff'])
})

test('Options stay buttons when Declar adds a line of its own under the reply, and that line names a few tokens, not twenty (test round 9, Vic)', async () => {
  const { closingChoice, contrastLine } = await import('../server/composer.ts')
  const line = contrastLine(Array.from({ length: 20 }, (_, i) => 'label.' + i))
  assert.equal(line, 'To keep text readable on it, the draft also changes `label.0`, `label.1`, `label.2` and 17 more.')
  const out = closingChoice('Still one change.\n\nOptions: Make green text darker | Leave it as is\n\n' + line)!
  assert.equal(out.text, 'Still one change.\n\n' + line)
  assert.deepEqual(out.next.map(step => step.label), ['Make green text darker', 'Leave it as is'])
})
