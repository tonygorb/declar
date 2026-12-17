import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyChanges, emptySystem, importChanges, importPlan, importTokens, modesOf, type Token, resolveToken, tokenValue, validateSystem, writeCss, writeDtcg, writeResolver, type System } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'

const rgb = (r: number, g: number, b: number, alpha?: number) => ({ colorSpace: 'srgb' as const, components: [r, g, b] as [number, number, number], ...(alpha === undefined ? {} : { alpha }) })
const px = (value: number) => ({ value, unit: 'px' as const })

const themed: System = validateSystem({
  ...emptySystem('Themed'),
  modes: ['Light', 'Dark'],
  tokens: {
    'gray.0': { type: 'color', value: rgb(1, 1, 1) },
    'gray.9': { type: 'color', value: rgb(0.1, 0.1, 0.1) },
    'surface.page': { type: 'color', value: '{gray.0}', modes: { Dark: '{gray.9}' } },
    'ink.primary': { type: 'color', value: '{gray.9}', modes: { Dark: '{gray.0}' } }
  }
})

const plain = validateSystem({ version: 1, name: 'Plain', tokens: { 'gray.0': { type: 'color', value: rgb(1, 1, 1) } }, components: {}, guidelines: {} })

test('a version 1 file stays version 1 with no modes', () => {
  assert.equal(plain.version, 1)
  assert.equal(plain.modes, undefined)
  assert.equal(themed.version, 2)
})

test('a token holds one value per mode and aliases resolve in that mode', () => {
  assert.equal(tokenValue(resolveToken(themed.tokens, 'surface.page')), '#ffffff')
  assert.equal(tokenValue(resolveToken(themed.tokens, 'surface.page', 'Dark')), '#1a1a1a')
  assert.equal(tokenValue(themed.tokens['surface.page'], 'Dark'), '{gray.9}')
})

test('CSS writes the first mode on :root and each other mode on its own selector', () => {
  const css = writeCss(themed)
  assert.match(css, /^:root \{\n[^}]*--surface-page: var\(--gray-0\);/)
  assert.match(css, /\[data-theme="dark"\] \{\n  --ink-primary: var\(--gray-0\);\n  --surface-page: var\(--gray-9\);\n\}/)
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\n  :root:not\(\[data-theme\]\), \[data-theme="system"\] \{\n    --ink-primary: var\(--gray-0\);/)
  assert.doesNotMatch(writeCss(plain), /data-theme/)
})

test('rejects a mode value of the wrong type, an unknown mode and a repeated first mode', () => {
  assert.throws(() => applyChanges(themed, [{ kind: 'token', id: 'ink.primary', value: { type: 'color', value: '{gray.9}', modes: { Dark: px(4) }, description: '' } } as never]))
  assert.throws(() => applyChanges(themed, [{ kind: 'token', id: 'ink.primary', value: { type: 'color', value: '{gray.9}', modes: { Dim: '{gray.0}' }, description: '' } }]), /not a mode/)
  assert.throws(() => applyChanges(themed, [{ kind: 'token', id: 'ink.primary', value: { type: 'color', value: '{gray.9}', modes: { Light: '{gray.0}' }, description: '' } }]), /repeats/)
  assert.throws(() => validateSystem({ ...themed, modes: ['Dark', 'dark'] }), /share the name/)
})

const everyType = {
  'font.sans': { $type: 'fontFamily', $value: ['Onest', 'sans-serif'] },
  'font.weight.bold': { $type: 'fontWeight', $value: 'semi-bold' },
  'font.size.body': { $type: 'dimension', $value: { value: 15, unit: 'px' } },
  'line.body': { $type: 'number', $value: 1.6 },
  'ink': { $type: 'color', $value: '#18181b' },
  'p3': { $type: 'color', $value: { colorSpace: 'display-p3', components: [1, 0.2, 0.1], alpha: 0.5 } },
  'dur.fast': { $type: 'duration', $value: { value: 120, unit: 'ms' } },
  'ease.out': { $type: 'cubicBezier', $value: [0.2, 0, 0, 1] },
  'stroke': { $type: 'strokeStyle', $value: 'dashed' },
  'border.focus': { $type: 'border', $value: { color: '{ink}', width: { value: 2, unit: 'px' }, style: 'solid' } },
  'motion.press': { $type: 'transition', $value: { duration: '{dur.fast}', delay: { value: 0, unit: 'ms' }, timingFunction: '{ease.out}' } },
  'elev.card': { $type: 'shadow', $value: [
    { color: '#0000000f', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 1, unit: 'px' }, blur: { value: 2, unit: 'px' }, spread: { value: 0, unit: 'px' } },
    { color: '{ink}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 0, unit: 'px' }, blur: { value: 0, unit: 'px' }, spread: { value: 1, unit: 'px' }, inset: true }
  ] },
  'fade': { $type: 'gradient', $value: [{ color: '#ffffff', position: 0 }, { color: '{ink}', position: 1 }] },
  'type.body': { $type: 'typography', $value: { fontFamily: '{font.sans}', fontSize: '{font.size.body}', fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: '{line.body}' } }
}

test('imports every DTCG 2025.10 type and writes it as CSS', () => {
  const result = importTokens(everyType)
  assert.deepEqual(result.issues, [])
  const css = writeCss({ ...emptySystem(), tokens: result.tokens })
  for (const line of [
    '--font-sans: "Onest", sans-serif',
    '--font-weight-bold: 600',
    '--p3: color(display-p3 1 0.2 0.1 / 0.5)',
    '--dur-fast: 120ms',
    '--ease-out: cubic-bezier(0.2, 0, 0, 1)',
    '--border-focus: 2px solid var(--ink)',
    '--motion-press: var(--dur-fast) var(--ease-out) 0ms',
    '--elev-card: 0px 1px 2px 0px #0000000f, inset 0px 0px 0px 1px var(--ink)',
    '--fade: #ffffff 0%, var(--ink) 100%',
    '--type-body: 400 var(--font-size-body)/var(--line-body) var(--font-sans)',
    '--type-body-letter-spacing: 0px',
    '--type-body-font-family: var(--font-sans)'
  ]) assert.ok(css.includes(line + ';'), line)
  assert.equal(tokenValue(result.tokens['elev.card']), '0px 1px 2px 0px #0000000f, inset 0px 0px 0px 1px {ink}')
  const roundTrip = importTokens(JSON.parse(writeDtcg({ ...emptySystem(), tokens: result.tokens })))
  assert.deepEqual(roundTrip.tokens, result.tokens)
})

test('a reference inside a composite to no token keeps the token as written (D072)', () => {
  const result = importTokens({ border: { $type: 'border', $value: { color: '{missing}', width: { value: 1, unit: 'px' }, style: 'solid' } } })
  assert.equal(result.unread.border.reason, 'The value it points to isn’t in the file')
})

test('reads and writes modes as a DTCG resolver document', () => {
  const output = writeResolver(themed)
  const doc = JSON.parse(output)
  assert.equal(doc.version, '2025.10')
  assert.deepEqual(Object.keys(doc.modifiers.mode.contexts), ['Light', 'Dark'])
  const back = importTokens(doc)
  assert.deepEqual(back.issues, [])
  assert.deepEqual(back.modes, ['Light', 'Dark'])
  assert.deepEqual(back.tokens, themed.tokens)
})

test('a plain file imports into one mode of existing tokens', () => {
  const dark = { surface: { page: { $type: 'color', $value: '#000000' } } }
  const result = importTokens(dark, themed.tokens, { modes: ['Light', 'Dark'], mode: 'Dark' })
  assert.deepEqual(result.issues, [])
  assert.equal(tokenValue(result.tokens['surface.page'], 'Dark'), '#000000')
  assert.equal(tokenValue(result.tokens['surface.page']), '{gray.0}')
  const unknown = importTokens({ brand: { $type: 'color', $value: '#000000' } }, themed.tokens, { modes: ['Light', 'Dark'], mode: 'Dark' })
  assert.ok(unknown.issues.some(issue => issue.includes('no Light value')))
})

test('a modes change adds a mode, and removing a mode drops its values', () => {
  const added = applyChanges(themed, [{ kind: 'modes', id: 'modes', value: ['Light', 'Dark', 'Dim'] }, { kind: 'token', id: 'surface.page', value: { ...themed.tokens['surface.page'], modes: { Dark: '{gray.9}', Dim: '{gray.9}' } } as never }])
  assert.equal(tokenValue(added.tokens['surface.page'], 'Dim'), '{gray.9}')
  const removed = applyChanges(added, [{ kind: 'modes', id: 'modes', value: ['Light', 'Dark'] }])
  assert.deepEqual(Object.keys(removed.tokens['surface.page'].modes ?? {}), ['Dark'])
  const none = applyChanges(removed, [{ kind: 'modes', id: 'modes', value: null }])
  assert.equal(none.modes, undefined)
  assert.equal(none.tokens['surface.page'].modes, undefined)
})

test('an import with new modes proposes the modes first', () => {
  const result = importTokens(JSON.parse(writeResolver(themed)), {}, {})
  const changes = importChanges(result, plain)
  assert.deepEqual(changes[0], { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] })
  // A token that already matches is not part of the change (importPlan)
  assert.equal(changes.length + importPlan(result, plain).matching, 1 + Object.keys(themed.tokens).length)
})

test('an import only adds modes: a one-mode source keeps Dark, and each token keeps its Dark value', () => {
  const light = JSON.parse(writeDtcg(themed))
  const result = importTokens(light, themed.tokens, { modes: modesOf(themed) })
  const plan = importPlan({ ...result, modes: ['Light'] }, themed)
  assert.ok(!plan.changes.some(change => change.kind === 'modes'))
  const after = applyChanges(themed, plan.changes)
  assert.deepEqual(after.modes, themed.modes)
  for (const [key, token] of Object.entries(themed.tokens)) assert.deepEqual(after.tokens[key].modes, token.modes)
  // A source with a mode of its own adds it after the system's
  const dim = importPlan({ tokens: { 'x.new': { type: 'color', value: '#111111', description: '', modes: { Dim: '#222222' } } as Token }, modes: ['Light', 'Dim'] }, themed)
  assert.deepEqual(dim.changes[0], { kind: 'modes', id: 'modes', value: ['Light', 'Dark', 'Dim'] })
  // A new token with no Dark value is listed
  assert.deepEqual(dim.missing, [{ key: 'x.new', mode: 'Dark' }])
})

test('an import replaces a different value, leaves the same value alone and never replaces a different type', () => {
  const [colorKey, colorToken] = Object.entries(themed.tokens).find(([, token]) => token.type === 'color' && !token.modes)!
  const plan = importPlan({ tokens: {
    [colorKey]: { ...colorToken, value: '#123456' } as Token,
    'brand.new': { type: 'color', value: '#abcdef', description: '' } as Token,
    ...Object.fromEntries(Object.entries(themed.tokens).filter(([key]) => key !== colorKey).slice(0, 1)),
    'clash': { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } as Token
  } }, { ...themed, tokens: { ...themed.tokens, clash: { type: 'color', value: '#000000', description: '' } as Token } })
  assert.deepEqual(plan.replaced, [colorKey])
  assert.deepEqual(plan.added, ['brand.new'])
  assert.equal(plan.matching, 1)
  assert.deepEqual(plan.clashes.map(c => [c.key, c.from, c.to.type]), [['clash', 'color', 'dimension']])
  // Replaced tokens lead the change
  assert.deepEqual(plan.changes.map(change => change.id), [colorKey, 'brand.new'])
})

test("Declar's own system holds the design's tokens in Light and Dark", () => {
  assert.deepEqual(starterSystem.modes, ['Light', 'Dark'])
  assert.equal(tokenValue(resolveToken(starterSystem.tokens, 'page', 'Dark')), '#121212')
  assert.equal(tokenValue(resolveToken(starterSystem.tokens, 'ink')), '#0a0a0a')
  assert.match(writeCss(starterSystem), /--type-heading-letter-spacing: -0.15px;/)
})

test('a draft’s reply names the pairs that fail contrast, lowest first, and nothing when all pass', async () => {
  const { contrastPairs } = await import('../shared/contrast.ts')
  const { draftContrastNote: contrastNote } = await import('../shared/check-run.ts')
  const failing = contrastPairs(starterSystem).filter(pair => Object.values(pair.modes).some(m => m && !m.pass))
  const note = contrastNote(starterSystem)
  if (failing.length) assert.match(note, /contrast findings?.* is \d\.\d, below (4\.5 for text|3 for a focus ring)\. Apply stays on; Color › Contrast lists them\.$/)
  const passing = { ...starterSystem, tokens: Object.fromEntries(Object.entries(starterSystem.tokens).filter(([key]) => !failing.some(p => p.fg === key))) }
  assert.equal(contrastNote(passing), '')
})
