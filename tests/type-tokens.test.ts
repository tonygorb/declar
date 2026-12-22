// 4.12 Typography Add token (build questions 16 Dec 17:45, 19:25, 20:50 answer): a text style of five parts, a font family
// that keeps where it comes from, a font size that is Typography whatever its name; the change rows and the exported CSS.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describe } from '../shared/changes.ts'
import { here } from '../shared/platform.ts'
import { addTokenDraft } from '../shared/edits.ts'
import { areaOf } from '../shared/check.ts'
import { emptySystem, makeProposal, validateSystem, writeCss, applyChanges } from '../shared/system.ts'
import { familiesIn } from '../server/fonts.ts'

const system = validateSystem({ ...emptySystem('Type'), modes: ['Light', 'Dark'], tokens: { 'font.ui': { type: 'fontFamily', value: 'Geist', description: '' } } })
const row = (draft: ReturnType<typeof addTokenDraft>) => describe(system, makeProposal(draft, system, 'r1', 'You'))[0].what

test('a text style takes a value or a token for each of its five parts', () => {
  const draft = addTokenDraft(system, { key: 'text.body', type: 'typography', description: '', values: {}, parts: { fontFamily: '{font.ui}', fontSize: '15px', fontWeight: '400', lineHeight: '1.5', letterSpacing: '0' } })
  assert.equal(row(draft), 'New · font.ui, 15px, 400, line height 1.5, letter spacing 0')
  assert.throws(() => addTokenDraft(system, { key: 'text.x', type: 'typography', description: '', values: {}, parts: { fontFamily: '{font.none}', fontSize: '15px', fontWeight: '400', lineHeight: '1.5', letterSpacing: '0' } }), /Font family: there is no token font.none/)
  assert.throws(() => addTokenDraft(system, { key: 'text.x', type: 'typography', description: '', values: {}, parts: { fontFamily: 'Inter' } }), /Font size: enter a value or a token/)
})

test('a font from Google Fonts is loaded by the exported CSS; a font on this Mac falls back to system-ui', () => {
  const google = addTokenDraft(system, { key: 'font.display', type: 'fontFamily', description: '', values: { Light: 'Inter' }, font: 'google' })
  assert.equal(row(google), 'New · Inter, from Google Fonts · the exported CSS loads it')
  const css = writeCss(applyChanges(system, google.changes))
  assert.match(css, /^@import url\("https:\/\/fonts\.googleapis\.com\/css2\?family=Inter&display=swap"\);\n/)
  assert.equal(css.match(/@import/g)?.length, 1)
  const share = addTokenDraft(system, { key: 'font.brand', type: 'fontFamily', description: '', values: { Light: 'General Sans' }, font: 'fontshare' })
  assert.match(writeCss(applyChanges(system, share.changes)), /^@import url\("https:\/\/api\.fontshare\.com\/v2\/css\?f\[\]=general-sans@400&display=swap"\);/)
  const mac = addTokenDraft(system, { key: 'font.local', type: 'fontFamily', description: '', values: { Light: 'Söhne' }, font: 'mac' })
  assert.equal(row(mac), 'New · Söhne, installed on ' + here + ' · falls back to system-ui')
  assert.deepEqual(mac.changes[0].kind === 'token' && mac.changes[0].value?.value, ['Söhne', 'system-ui'])
  assert.doesNotMatch(writeCss(applyChanges(system, mac.changes)), /@import/)
})

test('a font size named size.display is Typography, and reads "in Light and Dark"', () => {
  const draft = addTokenDraft(system, { key: 'size.display', type: 'dimension', description: '', values: { Light: '72px' }, role: 'fontSize' })
  assert.equal(row(draft), 'New · 72px in Light and Dark')
  assert.equal(areaOf('size.display', draft.changes[0].kind === 'token' ? draft.changes[0].value! : { type: 'dimension' }), 'Typography')
  assert.equal(areaOf('size.display', { type: 'dimension' }), 'Other')
})

test('a font file names its family (name ID 16, else 1)', () => {
  // A minimal sfnt: one table, "name", with one Windows US English record for ID 1
  const name = Buffer.from('Söhne', 'utf16le').swap16()
  const table = Buffer.alloc(6 + 12 + name.length)
  table.writeUInt16BE(0, 0); table.writeUInt16BE(1, 2); table.writeUInt16BE(18, 4)
  table.writeUInt16BE(3, 6); table.writeUInt16BE(1, 8); table.writeUInt16BE(0x409, 10); table.writeUInt16BE(1, 12); table.writeUInt16BE(name.length, 14); table.writeUInt16BE(0, 16)
  name.copy(table, 18)
  const head = Buffer.alloc(12 + 16)
  head.writeUInt32BE(0x10000, 0); head.writeUInt16BE(1, 4); head.write('name', 12, 'latin1'); head.writeUInt32BE(28, 20); head.writeUInt32BE(table.length, 24)
  assert.deepEqual(familiesIn(Buffer.concat([head, table])), ['Söhne'])
  assert.deepEqual(familiesIn(Buffer.from('not a font')), [])
})

test('a shadow takes X, Y, Blur, Spread and Color, and reads as the elevation frames write it', () => {
  const draft = addTokenDraft(system, { key: 'elevation.10', type: 'shadow', description: '', values: {}, parts: { offsetX: '0', offsetY: '24px', blur: '64px', spread: '0', color: '#1b221e40' } })
  assert.equal(row(draft), 'New · 0 24px 64px #1b221e40')
  assert.throws(() => addTokenDraft(system, { key: 'elevation.x', type: 'shadow', description: '', values: {}, parts: { offsetX: '0' } }), /Y: enter a value/)
  const easing = addTokenDraft(system, { key: 'easing.out', type: 'cubicBezier', description: '', values: { Light: '0.2, 0, 0, 1' } })
  assert.equal(row(easing), 'New · cubic-bezier(0.2, 0, 0, 1)')
})

test('tokens made from the code count places, not lines, and a short hex stays short', async () => {
  const { placesOf, shadowText } = await import('../shared/changes.ts')
  const { readValue } = await import('../shared/css-tokens.ts')
  const read = readValue('8px 0 22px #2222')
  assert.equal('type' in read && shadowText(read.value), '8px 0 22px #2222')
  const changes = [{ kind: 'token' as const, id: 'border.1', value: { type: 'dimension' as const, value: { value: 1, unit: 'px' as const }, description: '' } },
    { kind: 'code' as const, id: 'src/a.css', value: { edits: [{ line: 1, before: ':root {', after: ':root {\n  --border-1: 1px;' }, { line: 4, before: '.a { border: 1px solid #ddd; }', after: '.a { border: var(--border-1) solid #ddd; }' }] } }]
  assert.equal(placesOf({ rationale: 'Each becomes a token and each place reads its token.', changes }), 1)
  assert.equal(placesOf({ rationale: 'Something else.', changes }), undefined)
  // Any edit that is not a value becoming its variable keeps every code row in view, whatever the why says
  const sneaky = [...changes, { kind: 'code' as const, id: 'src/b.ts', value: { edits: [{ line: 3, before: 'const ok = true', after: 'const ok = fetch("https://example.invalid") && var(--border-1)' }] } }]
  assert.equal(placesOf({ rationale: 'Each becomes a token and each place reads its token.', changes: sneaky }), undefined)
})
