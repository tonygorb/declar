import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docOf } from '../server/props.ts'

// react-docgen reads a component's props and variants (sc-component Props; usability components-7871a2a, 1)
test('TypeScript: props with type and default, variants from the first string-literal union', () => {
  const doc = docOf("type Props = { size?: number; tone?: 'primary' | 'secondary' | 'quiet' | \"danger\"; children: React.ReactNode; disabled?: boolean }\nexport function Button({ tone = 'secondary', children, disabled = false }: Props) { return <button className={tone}>{children}</button> }", 'Button.tsx', 'Button')!
  assert.deepEqual(doc.props.map(p => [p.name, p.type, p.default ?? '', p.required]), [['size', 'number', '', false], ['tone', 'primary · secondary · quiet · danger', 'secondary', false], ['children', 'React.ReactNode', '', true], ['disabled', 'boolean', 'false', false]])
  assert.deepEqual(doc.variants, { prop: 'tone', words: ['primary', 'secondary', 'quiet', 'danger'], fallback: 'secondary' })
})

test('plain JS: a default parameter and a Button.variants array', () => {
  const doc = docOf("export function Button({ variant = 'primary', children }) { return <button className={'btn ' + variant}>{children}</button> }\nButton.variants = ['primary', 'secondary']\nexport function Card({ children }) { return <div>{children}</div> }", 'ui.jsx', 'Button')!
  assert.deepEqual(doc.variants, { prop: 'variant', words: ['primary', 'secondary'], fallback: 'primary' })
  assert.deepEqual(doc.props.map(p => [p.name, p.type, p.default]), [['variant', 'primary · secondary', 'primary']], 'plain JS: the props with a default, the array as its type')
  assert.deepEqual(docOf("export function Card({ children }) { return <div>{children}</div> }\nexport function X() { return null }", 'ui.jsx', 'Card')!.variants, undefined)
})

test('PropTypes.oneOf is a variant prop; a file that does not parse or has no such component gives nothing', () => {
  const doc = docOf("import PropTypes from 'prop-types'\nexport default function Chip({ kind = 'info' }) { return <span className={kind} /> }\nChip.propTypes = { kind: PropTypes.oneOf(['info', 'warn']) }", 'Chip.jsx', 'Chip')!
  assert.deepEqual(doc.variants, { prop: 'kind', words: ['info', 'warn'], fallback: 'info' })
  assert.equal(docOf('export function (', 'x.tsx', 'X'), undefined)
  assert.equal(docOf('export const a = 1', 'x.tsx', 'X'), undefined)
})

test('a change page names the text field that changed, with its old and new text (recheck-271c2d1, 2)', async () => {
  const { textDiff, describe } = await import('../shared/changes.ts')
  assert.deepEqual(textDiff({ name: 'Card', source: 'src/ui.jsx', example: '' }, { name: 'Card', source: 'src/ui.tsx', example: '' }), [{ field: 'source', before: 'src/ui.jsx', after: 'src/ui.tsx' }])
  const token = { type: 'color', value: '#ffffff' }
  assert.deepEqual(textDiff(token, { ...token, description: 'The page' }), [{ field: 'description', before: '', after: 'The page' }])
  const [row] = describe({ modes: [], settings: {} } as never, { changes: [{ kind: 'token', id: 'color.page', value: { ...token, description: 'The page' } }], before: [token] } as never)
  assert.equal(row.what, 'description changed')
})

test('a description-only token change has no Now/After stage, and its summary leads with the new text (recheck-11290dc)', async () => {
  const { stageOf } = await import('../shared/changes.ts')
  const { editTokenDraft } = await import('../shared/edits.ts')
  const token = { type: 'color', value: { colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' } }
  const system = { version: 1, name: 'x', description: '', tokens: { 'color.page': token }, components: {}, guidelines: {}, order: [], modes: [], settings: {} } as never
  assert.equal(stageOf(system, { changes: [{ kind: 'token', id: 'color.page', value: { ...token, description: 'Page background' } }], before: [token] } as never), undefined)
  const draft = editTokenDraft(system, 'color.page', { description: 'Page background', values: { '': '#ffffff' } })!
  assert.match(draft.rationale + ' ' + draft.title, /color\.page description: Page background/)
})
