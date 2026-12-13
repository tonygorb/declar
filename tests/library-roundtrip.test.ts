// D072: each Library system is checked against its published package. Source in (the converter's DTCG document, read
// from the package), Declar's export out, 0 differences in every mode and count in = kept; and every color Primer publishes
// for each of its themes comes out of Declar's system with the same value. The default suite reads the pinned package files
// in tests/fixtures/packages and never the network; npm run test:registry checks the same against the registry.
import assert from 'node:assert/strict'
if (!process.env.DECLAR_LIBRARY_REGISTRY) process.env.DECLAR_LIBRARY_OFFLINE = '1'
import { test } from 'node:test'
import { applyChanges, emptySystem, importChanges, importTokens, resolveToken, writeDtcg, writeResolver } from '../shared/system.ts'
import * as primer from '../scripts/library/primer.ts'
import * as tailwind from '../scripts/library/tailwind.ts'
import { flatten, modes } from './dtcg-compare.ts'

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
// Key order in a JSON object isn't data
const canon = (value: unknown): unknown => Array.isArray(value) ? value.map(canon) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])])) : value
const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
function hexOf(value: unknown): string {
  if (typeof value === 'string') return value.toLowerCase()
  const color = value as { hex?: string; colorSpace: string; components: number[]; alpha?: number }
  let hex = color.hex?.toLowerCase()
  if (!hex) {
    let [r, g, b] = color.components
    if (color.colorSpace === 'hsl') { const s = g / 100, l = b / 100, h = r, a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }; [r, g, b] = [f(0), f(8), f(4)] }
    hex = '#' + [r, g, b].map(hex2).join('')
  }
  return color.alpha === undefined || color.alpha === 1 ? hex : hex.slice(0, 7) + hex2(color.alpha)
}

test('Primer in full: its package round-trips with 0 differences in all 14 themes, and every published color matches', { timeout: 120000 }, () => {
  const { doc, published, count } = primer.source()
  const result = importTokens(doc)
  assert.deepEqual(result.issues, [], 'nothing is reported as lost')
  const system = applyChanges(emptySystem('Primer'), importChanges(result, emptySystem()))
  assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, count, 'count in = count kept')
  assert.equal(system.modes?.length, 14)
  const before = modes(doc), after = modes(JSON.parse(writeResolver(system)))
  assert.deepEqual(Object.keys(after), Object.keys(before))
  for (const mode of Object.keys(before)) {
    const differ = Object.keys(before[mode]).filter(key => JSON.stringify(canon(after[mode][key])) !== JSON.stringify(canon(before[mode][key])))
    assert.deepEqual(differ, [], mode + ': 0 differences')
  }
  // Against what the package publishes for each theme
  for (const [mode, colors] of Object.entries(published)) {
    const wrong = Object.entries(colors).filter(([id, value]) => { try { return hexOf(resolveToken(system.tokens, id, mode).value) !== value } catch { return true } })
    assert.deepEqual(wrong.slice(0, 5), [], mode + ': every published color matches')
  }
  assert.ok(Object.values(system.tokens).some(token => isObject(token.extensions) && 'org.primer.llm' in token.extensions), '$extensions kept verbatim')
  assert.ok(Object.values(system.tokens).some(token => token.deprecated !== undefined), '$deprecated kept')
})

test('Tailwind in full: every variable of theme.css round-trips with 0 differences, the neutral ramp included', { timeout: 120000 }, () => {
  const { doc, count } = tailwind.source()
  const result = importTokens(doc)
  assert.deepEqual(result.issues, [])
  const system = applyChanges(emptySystem('Tailwind CSS'), importChanges(result, emptySystem()))
  assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, count, 'count in = count kept')
  const before = flatten(doc), after = flatten(JSON.parse(writeDtcg(system)))
  assert.deepEqual(Object.keys(after), Object.keys(before), 'every variable, in theme.css order')
  assert.deepEqual(Object.keys(before).filter(key => JSON.stringify(canon(after[key])) !== JSON.stringify(canon(before[key]))), [], '0 differences')
  // oklch(98.5% 0 none) is a color (hue none), not a dropped value
  assert.equal(Object.keys(system.tokens).filter(id => id.startsWith('color.neutral-')).length, 11)
})
