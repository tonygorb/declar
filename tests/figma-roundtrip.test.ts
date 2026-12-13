// D072 round trip per Figma importer (design §2): import the fixture, write it back in the
// source's own format, and compare value by value in every mode exactly (D072 §2, exact means exact):
// 0 differences, and every variable in is a token or a value kept as written.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { readFigma, readTokensFile, summary, writeFigmaVariables, type TokenFile } from '../shared/figma.ts'
import { figmaRestToResolver, writeFigmaRest } from '../shared/figma-rest.ts'
import { describe } from '../shared/changes.ts'
import { applyChanges, cssValue, emptySystem, importPlan, keptWhole, importTokens, validateSystem, writeCss, type Change, type System } from '../shared/system.ts'

const dir = join(import.meta.dirname, 'fixtures', 'figma')
const text = (path: string) => readFileSync(join(dir, path), 'utf8')
type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** Every variable of a document, by its Figma name */
function variables(doc: Json) {
  const out = new Map<string, Json>()
  const walk = (node: Json, path: string[]) => {
    if ('$value' in node) { out.set(path.join('/'), node); return }
    for (const [key, child] of Object.entries(node)) if (!key.startsWith('$') && isObject(child)) walk(child, [...path, key])
  }
  walk(doc, [])
  return out
}
/** One value as a comparable string, exactly: an alias by the collection and name it names; a color by its own components and
 *  alpha (its hex is written from them); anything else as written */
function normal(node: Json, collection: string) {
  const ext = isObject(node.$extensions) ? node.$extensions : {}
  const alias = ext['com.figma.aliasData']
  if (isObject(alias)) return 'alias ' + alias.targetVariableSetName + ' ' + alias.targetVariableName
  const value = node.$value
  if (typeof value === 'string' && /^\{[^{}]+\}$/.test(value)) return 'alias ' + collection + ' ' + value.slice(1, -1).split('.').join('/')
  if (isObject(value) && Array.isArray(value.components)) return 'color ' + value.colorSpace + ' ' + JSON.stringify(value.components) + ' ' + (value.alpha ?? 1)
  return JSON.stringify(value)
}
/** The variables of each collection and mode, side by side; returns the differences */
function compare(source: TokenFile[], written: TokenFile[]) {
  const differences: string[] = []
  const modeOf = (file: TokenFile) => { const doc = JSON.parse(file.text); return [file.collection + '/' + (doc.$extensions?.['com.figma.modeName'] ?? file.name.replace(/\.tokens\.json$/, '')), doc] as const }
  const back = new Map(written.map(modeOf))
  let values = 0
  for (const file of source) {
    const [key, doc] = modeOf(file)
    const other = back.get(key)
    if (!other) { differences.push(key + ' is missing'); continue }
    const theirs = variables(other)
    for (const [name, node] of variables(doc)) {
      values++
      const mine = theirs.get(name)
      if (!mine) { differences.push(key + ' ' + name + ' is missing'); continue }
      const [a, b] = [normal(node, file.collection!), normal(mine, file.collection!)]
      if (a !== b) differences.push(`${key} ${name}: ${a} ≠ ${b}`)
    }
  }
  return { differences, values }
}
const system = (read: { tokens: System['tokens']; unread?: System['unread']; settings?: System['settings']; meta?: System['groups']; modes: string[] }) => {
  const changes: Change[] = [
    ...(read.modes.length ? [{ kind: 'modes' as const, id: 'modes' as const, value: read.modes }] : []),
    ...Object.entries(read.tokens).map(([id, value]) => ({ kind: 'token' as const, id, value })),
    ...Object.entries(read.unread ?? {}).map(([id, value]) => ({ kind: 'unread' as const, id, value })),
    ...Object.entries(read.meta ?? {}).map(([id, value]) => ({ kind: 'group' as const, id, value })),
    ...Object.entries(read.settings ?? {}).map(([id, value]) => ({ kind: 'setting' as const, id, value }))
  ]
  return validateSystem(applyChanges(emptySystem('Round trip'), changes))
}

const exports: [string, TokenFile[]][] = [
  ['usds: two collections that both have modes', [
    { name: 'Light Mode.tokens.json', text: text('usds/alias/Light Mode.tokens.json'), collection: 'alias' },
    { name: 'Dark Mode.tokens.json', text: text('usds/alias/Dark Mode.tokens.json'), collection: 'alias' },
    { name: 'desktop.tokens.json', text: text('usds/responsive/desktop.tokens.json'), collection: 'responsive' },
    { name: 'mobile.tokens.json', text: text('usds/responsive/mobile.tokens.json'), collection: 'responsive' },
    { name: 'base.tokens.json', text: text('usds/base.tokens.json'), collection: 'base' }]],
  ['lightspark: aliases into another collection', [
    { name: 'Light.tokens.json', text: text('lightspark-origin/origin/Light.tokens.json'), collection: 'origin' },
    { name: 'Dark.tokens.json', text: text('lightspark-origin/origin/Dark.tokens.json'), collection: 'origin' },
    { name: 'Value.tokens.json', text: text('lightspark-origin/primitives/Value.tokens.json'), collection: 'primitives' },
    { name: 'Value.tokens.json', text: text('lightspark-origin/baseline/Value.tokens.json'), collection: 'baseline' }]],
  ['dosu: same-collection aliases', [
    { name: 'Light.tokens.json', text: text('dosu-decant/Light.tokens.json'), collection: 'decant' },
    { name: 'Dark.tokens.json', text: text('dosu-decant/Dark.tokens.json'), collection: 'decant' }]],
  ['wttj: strings that hold CSS', [{ name: 'primitives.json', text: text('wttj/primitives.json'), collection: 'primitives' }]]
]
for (const [title, files] of exports) test(`Figma’s variables export round trip, ${title}: 0 differences in every mode`, () => {
  const read = readFigma(files)
  const kept = Object.keys(read.tokens).length + Object.keys(read.unread ?? {}).length
  assert.equal(kept, read.variables, 'every variable is a token or kept as written')
  const { differences, values } = compare(files, writeFigmaVariables(system(read)))
  assert.deepEqual(differences, [])
  assert.ok(values >= read.variables)
})

test('usds: the second collection with modes is a setting; text variables and scopes are kept', () => {
  const read = readFigma(exports[0][1])
  assert.deepEqual(read.modes, ['Light Mode', 'Dark Mode'])
  assert.deepEqual(Object.keys(read.settings ?? {}), ['responsive'])
  const responsive = read.settings!.responsive
  assert.equal(responsive.default, 'Desktop')
  assert.deepEqual(Object.keys(responsive.contexts), ['Desktop', 'Mobile'])
  assert.equal(Object.keys(responsive.contexts.Mobile.values).length, 42)
  assert.equal(read.unread!['base.typography.font-weight.bold'].value, 'bold')
  assert.equal(read.unread!['base.typography.font-weight.bold'].type, 'string')
  assert.deepEqual(read.tokens['responsive.spacing.3xs'].extensions?.['com.figma.scopes'], ['ALL_SCOPES'])
  assert.equal(read.tokens['responsive.spacing.3xs'].name, 'spacing/3xs')
  assert.deepEqual(read.issues, [])
  assert.match(summary(read), /It has two settings: alias \(Light Mode, Dark Mode\) and responsive \(Desktop, Mobile\)\./)
})

test('figma/sds tokens.json (the REST/plugin exporter): 337 variables, 3 color modes, written back as the exporter writes it', () => {
  const source = text('sds/tokens.json')
  const read = readTokensFile({ name: 'tokens.json', text: source })
  assert.equal(read.format, 'Figma variables (REST export)')
  assert.deepEqual(read.modes, ['sds_light', 'sds_dark', 'brand_b_light'])
  assert.equal(Object.keys(read.tokens).length + Object.keys(keptWhole(read)).length, 337)
  assert.deepEqual(Object.keys(read.settings ?? {}), ['responsive'])
  // A token from a collection with one mode is never missing a mode's value (usability rerun 9e13670)
  assert.deepEqual(importPlan(importTokens(figmaRestToResolver(JSON.parse(source), 'tokens.json').document), emptySystem()).missing, [])
  assert.match(summary(read), /It has two settings: responsive \(desktop, mobile, tablet\) and color \(sds_light, sds_dark, brand_b_light\)\./)
  // An alias names its target the way Figma does; the target shows its Figma name
  assert.equal(read.tokens['color_primitives.white.1000'].name, 'White/1000')
  const back = JSON.parse(writeFigmaRest(system(read)))
  const before = JSON.parse(source)
  let differences = 0, values = 0
  for (const [collection, group] of Object.entries(before)) {
    const theirs = variables(back[collection] as Json)
    for (const [name, node] of variables(group as Json)) {
      values++
      if (JSON.stringify(node) !== JSON.stringify(theirs.get(name))) differences++
    }
  }
  assert.equal(values, 337)
  assert.equal(differences, 0)
})

test('exact means exact: a value Declar writes otherwise is kept as written and exported back as written (wttj 0.04 alpha)', () => {
  const made = system(readFigma(exports[3][1]))
  const shadow = made.tokens['primitives.elevation.elevation-10']
  assert.deepEqual((shadow.extensions?.['org.declar.source'] as Json).$value, '0px 1px 2px 0px rgba(0, 0, 0, 0.04)')
  assert.match(writeCss(made), /--primitives-elevation-elevation-10: 0px 1px 2px 0px rgba\(0, 0, 0, 0\.04\);/)
  // Once the value changes, Declar writes its own form
  const edited = { ...shadow, value: { ...(shadow.value as Json), blur: { value: 3, unit: 'px' } } } as typeof shadow
  assert.doesNotMatch(cssValue(edited), /0\.04\)/)
})

test('a kept source string goes into CSS only as one plain value', () => {
  const made = system(readFigma(exports[3][1]))
  const shadow = made.tokens['primitives.elevation.elevation-10']
  const src = shadow.extensions!['org.declar.source'] as Json
  for (const bad of ['0 0 0 red; } body { color: red', 'url(https://x.test/a.png)', '0 0 0 red /* x */', '0 0 0 rgba(0,0,0', '0 0 @import']) {
    const token = { ...shadow, extensions: { ...shadow.extensions, 'org.declar.source': { ...src, $value: bad } } } as typeof shadow
    assert.notEqual(cssValue(token), bad)
  }
})

test('sds rerun: a value pointing outside the file says so; the change lists every context of the second setting', () => {
  const read = readTokensFile({ name: 'tokens.json', text: text('sds/tokens.json') })
  assert.equal(read.unread!['color.background.brand.default'].reason, 'The value it points to isn’t in the file')
  assert.equal(read.unread!['color.background.brand.default'].modes!.brand_b_light, '{@color_primitives.Brand B.800}')
  const changes: Change[] = [
    { kind: 'modes', id: 'modes', value: read.modes },
    ...Object.entries(read.tokens).map(([id, value]) => ({ kind: 'token' as const, id, value })),
    ...Object.entries(read.settings ?? {}).map(([id, value]) => ({ kind: 'setting' as const, id, value }))
  ]
  const rows = describe(emptySystem(), { changes, before: changes.map(() => null) })
  assert.equal(rows.find(row => row.name === 'responsive.device-width')!.what, 'New · desktop 1200 · mobile 375 · tablet 768')
  assert.equal(rows.find(row => row.name === 'responsive.root-font-size')!.what, 'New · typography_primitives.scale-03')
})

test('figma/sds as a .fig (D019): the file’s own variables, as Figma’s Export modes reads them, written back exactly', async () => {
  const { readFig, figVariables } = await import('../server/fig.ts')
  const { readUpload } = await import('../server/figma.ts')
  const bytes = readFileSync(join(dir, 'sds-fig', 'simple-design-system-community.fig'))
  const { name, message } = readFig(new Uint8Array(bytes))
  assert.equal(name, 'Simple Design System (Community)')
  const files = figVariables(message)
  // Six local collections; deleted variables and a library's collections are not the file's
  assert.deepEqual([...new Set(files.map(file => file.collection))], ['Color Primitives', 'Color', 'Typography Primitives', 'Responsive', 'Size', 'Typography'])
  const read = readFigma(files)
  assert.equal(Object.keys(read.tokens).length + Object.keys(read.unread ?? {}).length, 347)
  assert.deepEqual(read.modes, ['SDS Light', 'SDS Dark'])
  assert.deepEqual(Object.keys(read.settings ?? {}), ['Responsive'])
  assert.deepEqual(read.issues, [])
  // Every variable of the REST export of figma/sds (tokens.json, 337) is in the .fig, by its Figma id
  const rest = readTokensFile({ name: 'tokens.json', text: text('sds/tokens.json') })
  const ids = new Set([...Object.values(read.tokens), ...Object.values(keptWhole(read))].map(item => String(item.extensions?.['com.figma.variableId']).replace('VariableID:', '')))
  const restIds = [...Object.values(rest.tokens), ...Object.values(keptWhole(rest))].map(item => String((item.extensions?.['com.figma.sds'] as { figmaId?: string } | undefined)?.figmaId).replace('VariableID:', ''))
  assert.equal(restIds.length, 337)
  assert.deepEqual(restIds.filter(id => !ids.has(id)), [])
  // Lossless: what Declar writes back holds every value of the file
  const { differences, values } = compare(files, writeFigmaVariables(system(read)))
  assert.deepEqual(differences, [])
  assert.equal(values, 347 + 136 + 4 * 2)
  // The drop reads it by its own name
  const shown = readUpload([{ name: 'simple-design-system-community.fig', data: bytes.toString('base64') }])
  assert.equal(shown.name, 'Simple Design System (Community)')
  assert.equal(shown.format, 'Figma file · 6 collections')
})
