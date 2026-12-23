// Import from Figma or a tokens file, on real files (tests/fixtures/figma/SOURCES.txt says where each comes from).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { deflateRawSync } from 'node:zlib'

const root = mkdtempSync(join(tmpdir(), 'declar-figma-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { decodeUploads, readUpload, startUpload, answerUpload, afterUpload, importDetail, pickUploadName } = await import('../server/figma.ts')
const { readDropped, readFigma, readTokensFile, summary, aliasCount } = await import('../shared/figma.ts')
const { validateSystem, writeResolver, emptySystem, keptWhole } = await import('../shared/system.ts')
const { unzip } = await import('../server/zip.ts')

const dir = join(import.meta.dirname, 'fixtures', 'figma')
const text = (path: string) => readFileSync(join(dir, path), 'utf8')
const upload = (path: string, as = path) => ({ name: path.split('/').pop()!, path: as, data: readFileSync(join(dir, path)).toString('base64') })
const lightspark = () => [
  { name: 'Light.tokens.json', text: text('lightspark-origin/origin/Light.tokens.json'), collection: 'origin' },
  { name: 'Dark.tokens.json', text: text('lightspark-origin/origin/Dark.tokens.json'), collection: 'origin' },
  { name: 'Value.tokens.json', text: text('lightspark-origin/primitives/Value.tokens.json'), collection: 'primitives' },
  { name: 'Value.tokens.json', text: text('lightspark-origin/baseline/Value.tokens.json'), collection: 'baseline' }
]
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  git(path, 'init', '-b', 'main')
  return store.getRepo(path)
}
after(() => rmSync(root, { recursive: true, force: true }))

test('Figma’s variables export: modes per file, collections, and aliases into another collection kept as aliases', () => {
  const read = readFigma(lightspark())
  assert.equal(read.format, 'Figma variables export')
  assert.deepEqual(read.modes, ['Light', 'Dark'])
  assert.deepEqual(read.collections.map(c => [c.name, c.modes.join('+'), c.variables]), [['origin', 'Light+Dark', 72], ['primitives', 'Value', 179], ['baseline', 'Value', 92]])
  assert.deepEqual(read.groups.map(([name, ids]) => [name, ids.length]), [['origin', 72], ['primitives', 179], ['baseline', 92]])
  // border/primary in origin is a literal plus com.figma.aliasData pointing at primitives' color/alpha/temp-black/10, in both modes
  const border = read.tokens['origin.border.primary']
  assert.equal(border.value, '{primitives.color.alpha.temp-black.10}')
  assert.equal(read.tokens['primitives.color.alpha.temp-black.10'].type, 'color')
  assert.equal(aliasCount(read.tokens), 72, 'every origin variable stays an alias')
  // Scopes decide sizes: GAP is a size, OPACITY stays a number; FONT_FAMILY strings are font families
  assert.equal(Object.entries(read.tokens).find(([id]) => id.startsWith('baseline.spacing.'))![1].type, 'dimension')
  assert.equal(Object.entries(read.tokens).find(([id]) => id.startsWith('baseline.opacity.'))![1].type, 'number')
  assert.equal(read.tokens['primitives.font.family.sans'].value, 'Suisse Intl')
  // font/style/italic and not-italic are text values Declar has no type for: kept as written (D072), never left out
  assert.deepEqual(read.skipped, [])
  assert.deepEqual(Object.keys(read.unread ?? {}), ['primitives.font.style.italic', 'primitives.font.style.not-italic'])
  assert.equal(read.unread!['primitives.font.style.italic'].reason, 'Declar can’t show this type yet')
  assert.deepEqual(read.issues, [])
  validateSystem({ ...emptySystem(), modes: read.modes, tokens: read.tokens })
  assert.equal(summary(read), '343 variables in 2 modes: 219 colors, 90 sizes, 21 numbers, 9 font weights and 2 font families. 2 values Declar can’t read yet come in as written. It has one setting: origin (Light, Dark). A variables export has no components.')
})

test('a collection Figma zipped (Export modes) is read from the zip, its name from the zip', () => {
  const { files } = decodeUploads([upload('lightspark-origin/origin.zip')])
  assert.deepEqual(files.map(f => [f.name, f.collection]), [['Light.tokens.json', 'origin'], ['Dark.tokens.json', 'origin']])
  // Without primitives the aliases can't be kept: the resolved values Figma wrote come in, and Declar says so
  const read = readDropped(files)
  assert.equal(Object.keys(read.tokens).length, 72)
  assert.equal(aliasCount(read.tokens), 0)
  assert.match(read.issues.join(' '), /144 values point to variables in a collection that isn’t in these files/)
  // The title names what was dropped: the zip, then a loose file beside it
  assert.equal(read.title, 'origin.zip')
  const mixed = decodeUploads([upload('lightspark-origin/origin.zip'), upload('lightspark-origin/primitives/Value.tokens.json', 'Value.tokens.json')])
  assert.equal(readDropped(mixed.files).title, 'origin.zip and Value.tokens.json')
})

test('same-collection aliases ({bg.primary}) and variables hidden from publishing', () => {
  const read = readDropped([{ name: 'Light.tokens.json', text: text('dosu-decant/Light.tokens.json') }, { name: 'Dark.tokens.json', text: text('dosu-decant/Dark.tokens.json') }])
  assert.deepEqual(read.modes, ['Light', 'Dark'])
  assert.equal(read.collections.length, 1, 'the two files share their variable ids, so they are one collection')
  assert.equal(read.tokens['bg.components.input.input'].value, '{bg.primary}')
  assert.equal(read.hidden.length, 29)
  assert.ok(read.hidden.includes('fg.inverted'))
})

test('string variables that hold CSS (shadows) and numbers by scope', () => {
  const read = readDropped([{ name: 'primitives.json', text: text('wttj/primitives.json') }])
  assert.deepEqual(read.modes, [])
  assert.equal(read.tokens['elevation.elevation-10'].type, 'shadow')
  assert.equal(read.tokens['font.size.12'].type, 'dimension')
  assert.equal(summary(read), '165 variables: 100 colors, 50 sizes, 9 shadows and 6 numbers. A variables export has no components.')
})

test('Adobe Spectrum’s color palette: 441 colors in Light, Dark and Wireframe', () => {
  const read = readTokensFile({ name: 'color-palette.json', text: text('spectrum/color-palette.json') })
  assert.equal(read.format, 'Spectrum token format')
  assert.deepEqual(read.modes, ['Light', 'Dark', 'Wireframe'])
  assert.equal(Object.keys(read.tokens).length, 441)
  assert.equal(summary(read), '441 colors in 3 modes: Light, Dark and Wireframe. 104 have one value for all three. 28 are marked deprecated.')
  assert.match(read.tokens.black.description, /^Deprecated: Replaced with transparent-static-black-1000/)
  assert.deepEqual(read.issues, [])
})

test('DTCG and Tokens Studio files read through the same import', () => {
  const system = validateSystem({ ...emptySystem(), modes: ['Light', 'Dark'], tokens: { 'ink.primary': { type: 'color', value: { colorSpace: 'srgb', components: [0, 0, 0] }, modes: { Dark: { colorSpace: 'srgb', components: [1, 1, 1] } }, description: '' }, 'ink.body': { type: 'color', value: '{ink.primary}', description: '' } } })
  const dtcg = readTokensFile({ name: 'tokens.resolver.json', text: writeResolver(system) })
  assert.equal(dtcg.format, 'DTCG resolver')
  assert.deepEqual(dtcg.modes, ['Light', 'Dark'])
  assert.equal(dtcg.tokens['ink.body'].value, '{ink.primary}')
  const studio = readTokensFile({ name: 'tokens.json', text: JSON.stringify({ global: { space: { s: { value: '8', type: 'spacing' } }, ink: { value: '#111111', type: 'color' } }, $metadata: { tokenSetOrder: ['global'] } }) })
  assert.equal(studio.format, 'Tokens Studio')
  assert.deepEqual(studio.tokens['space.s'].value, { value: 8, unit: 'px' })
})

test('a .fig with no document says so, whatever its name; FigJam is named, not read', () => {
  assert.throws(() => readUpload([{ name: 'Design.fig', data: Buffer.from('fig-kiwi....').toString('base64') }]), /This \.fig file has no document\./)
  assert.equal(readUpload([{ name: 'Board.jam', data: Buffer.from('fig-jam.').toString('base64') }]).kind, 'fig')
  // A .fig saved locally is a ZIP holding canvas.fig; recognized by its contents whatever its name
  const zip = (name: string, data: Buffer) => {
    const raw = deflateRawSync(data), n = Buffer.from(name)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(raw.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26)
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(raw.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28)
    const head = Buffer.concat([local, n, raw]), dirEntry = Buffer.concat([central, n])
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(dirEntry.length, 12); end.writeUInt32LE(head.length, 16)
    return Buffer.concat([head, dirEntry, end])
  }
  const fig = zip('canvas.fig', Buffer.from('fig-kiwi' + 'x'.repeat(100)))
  assert.equal(unzip(new Uint8Array(fig))[0].name, 'canvas.fig')
  assert.throws(() => readUpload([{ name: 'copy.zip', data: fig.toString('base64') }]), /This \.fig file has no document\./)
})

test('the import is one pending change: its questions, then Apply writes the system', () => {
  const r = repo('spectrum')
  const { proposal, thread, steps } = startUpload(r, [upload('spectrum/color-palette.json')], 'claude', 'Tom Green')
  assert.equal(proposal.title, 'Import color-palette.json')
  assert.deepEqual(proposal.origin, { kind: 'figma', thread: thread.id, asks: ['modes'], answers: {} })
  assert.deepEqual(steps, [{ label: 'Read the tokens', detail: '441 in 3 modes' }], 'no alias step when the file has no aliases')
  assert.equal(thread.messages[1].question?.text, 'color-palette.json has 3 modes. Bring all 3, or start with Light and Dark?')
  assert.equal(importDetail(r, proposal.id).groups.length > 10, true)
  assert.throws(() => store.decideProposal(r, proposal.id, 'apply'), /Answer the questions first/)
  const answered = answerUpload(r, proposal.id, 'modes', 'default')
  assert.deepEqual(answered.changes[0], { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] })
  // The answer, then what applying makes (sc-figma-proposal-ready); the question goes and the steps fold into the run line
  const said = store.threads(r)[0].messages
  assert.deepEqual(said.slice(-2).map(m => m.text), ['Light and Dark only.', 'Answered. Applying makes this version 1: 441 tokens in Light and Dark. The other mode stays in color-palette.json.'])
  assert.ok(!said.some(m => m.question) && said[1].log?.length && !said[1].steps, 'no question left; the steps are the run’s log')
  const done = store.decideProposal(r, proposal.id, 'apply')
  afterUpload(r, proposal.id)
  assert.equal(Object.keys(done.system.tokens).length, 441)
  assert.deepEqual(done.system.modes, ['Light', 'Dark'])
  assert.ok(!JSON.stringify(done.system).includes('Wireframe'))
  assert.match(store.threads(r)[0].messages.at(-1)!.text, /^Applied\. color-palette\.json is now in spectrum: 441 tokens in 2 modes, written to \.declar\/system\.json\.$/)
})

test('importing into a system that has modes keeps its modes first and its other tokens', () => {
  const r = repo('existing')
  store.initSystem(r, { mode: 'starter', name: 'Existing' })
  const before = store.workspace(r).system
  const { proposal } = startUpload(r, [upload('lightspark-origin/origin/Light.tokens.json', 'origin/Light.tokens.json'), upload('lightspark-origin/origin/Dark.tokens.json', 'origin/Dark.tokens.json'), upload('lightspark-origin/primitives/Value.tokens.json', 'primitives/Value.tokens.json')], 'claude', 'Tom Green')
  const done = store.decideProposal(r, proposal.id, 'apply')
  assert.deepEqual(done.system.modes?.slice(0, (before.modes ?? []).length), before.modes ?? [])
  for (const id of Object.keys(before.tokens)) assert.ok(done.system.tokens[id], id + ' is still there')
  assert.equal(done.system.tokens['origin.border.primary'].value, '{primitives.color.alpha.temp-black.10}')
})

test('leaving hidden variables out turns aliases to them into their values', () => {
  const r = repo('dosu')
  const { proposal } = startUpload(r, [upload('dosu-decant/Light.tokens.json'), upload('dosu-decant/Dark.tokens.json')], 'claude', 'Tom Green')
  assert.deepEqual(proposal.origin?.kind === 'figma' && proposal.origin.asks, ['hidden'])
  const read = readDropped([{ name: 'Light.tokens.json', text: text('dosu-decant/Light.tokens.json') }, { name: 'Dark.tokens.json', text: text('dosu-decant/Dark.tokens.json') }])
  const next = answerUpload(r, proposal.id, 'hidden', 'leave')
  const ids = next.changes.flatMap(change => change.kind === 'token' ? [change.id] : [])
  assert.equal(ids.length, 69 - 29)
  assert.ok(!ids.some(id => read.hidden.includes(id)))
  const system = store.decideProposal(r, proposal.id, 'apply').system
  for (const token of Object.values(system.tokens)) assert.ok(!read.hidden.some(id => JSON.stringify(token).includes('{' + id + '}')), 'no alias points at a variable that stayed out')
  assert.equal(system.tokens['dosu-decant.bg.components.input.input'].value, '{dosu-decant.bg.primary}', 'an alias to a variable that came in stays an alias')
})

test('D072: a tokens file with values Declar can’t read yet brings them in as written, counted in Declar’s message', () => {
  const r = repo('unread')
  const doc = { color: { $type: 'color', $description: 'Brand colors', bg: { $value: '#ffffff' }, ghost: { $value: '{color.gone}' } }, motion: { $type: 'fontStyle', $value: 'italic' } }
  const file = { name: 'odd.tokens.json', path: 'odd.tokens.json', data: Buffer.from(JSON.stringify(doc)).toString('base64') }
  const { proposal, thread } = startUpload(r, [file], 'claude', 'Tom Green')
  assert.match(thread.messages[1].text, /2 values Declar can’t read yet come in as written\./)
  const done = store.decideProposal(r, proposal.id, 'apply')
  assert.deepEqual(Object.keys(done.system.tokens), ['color.bg'])
  assert.deepEqual(Object.keys(done.system.unread ?? {}).sort(), ['color.ghost', 'motion'])
  assert.equal(done.system.groups?.color.description, 'Brand colors')
  // Edit a kept value as text, then remove one: each is an ordinary change
  const kept = done.system.unread!.motion
  const edit = store.draftProposal(r, { title: 'Edit motion', rationale: 'Edited.', changes: [{ kind: 'unread', id: 'motion', value: { ...kept, value: 'oblique' } }] }, 'Tom Green')
  assert.equal(store.decideProposal(r, edit.id, 'apply').system.unread!.motion.value, 'oblique')
  const remove = store.draftProposal(r, { title: 'Remove color.ghost', rationale: 'Removed.', changes: [{ kind: 'unread', id: 'color.ghost', value: null }] }, 'Tom Green')
  assert.deepEqual(Object.keys(store.decideProposal(r, remove.id, 'apply').system.unread!), ['motion'])
})

test('B3: figma/sds from code: scripts/tokens/tokens.json (the REST/plugin export) comes in whole, every mode kept', async () => {
  const { scan, codeSystem } = await import('../server/adopt.ts')
  const r = repo('sds')
  mkdirSync(join(r.path, 'scripts', 'tokens'), { recursive: true })
  writeFileSync(join(r.path, 'scripts', 'tokens', 'tokens.json'), text('sds/tokens.json'))
  const found = scan(r)
  assert.equal(found.file, 'scripts/tokens/tokens.json')
  assert.deepEqual(found.modes, ['sds_light', 'sds_dark', 'brand_b_light'])
  assert.ok(!found.issues.some(issue => /There is no token called/i.test(issue)), found.issues.join(' '))
  const made = codeSystem(r)!.system
  assert.equal(Object.keys(made.tokens).length + Object.keys(keptWhole(made)).length, 337)
  assert.deepEqual(Object.keys(made.settings ?? {}), ['responsive'])
  assert.equal(made.tokens['color_primitives.white.1000'].name, 'White/1000')
  assert.match(found.summary ?? '', /^scripts\/tokens\/tokens\.json holds 337 tokens/)
  // What the stylesheets add is never pinned on the file (usability rerun 86a9fb3), and the count is the one every path says
  // (Carbon walk): the file and the stylesheet hold 339
  writeFileSync(join(r.path, 'extra.css'), ':root { --sds-x: 1px; --sds-y: 2px; }\n')
  assert.match(scan(r).summary ?? '', /^scripts\/tokens\/tokens\.json and 1 more file hold 339 tokens/)
})

test('D072 §2: from code, the CSS generated from the tokens file is its code names, not a second set of tokens', async () => {
  const { codeSystem, scan } = await import('../server/adopt.ts')
  const r = repo('sds-generated')
  mkdirSync(join(r.path, 'scripts', 'tokens'), { recursive: true })
  mkdirSync(join(r.path, 'src'), { recursive: true })
  writeFileSync(join(r.path, 'scripts', 'tokens', 'tokens.json'), text('sds/tokens.json'))
  writeFileSync(join(r.path, 'src', 'theme.css'), text('sds/src/theme.css'))
  const found = scan(r)
  // The prefers-color-scheme block equals sds_dark: no Light or Dark mode comes in
  assert.deepEqual(found.modes, ['sds_light', 'sds_dark', 'brand_b_light'])
  const made = codeSystem(r)!.system
  const ids = [...Object.keys(made.tokens), ...Object.keys(keptWhole(made))]
  const extra = ids.filter(id => id.startsWith('sds.'))
  // Only what the tokens file doesn't hold, or holds otherwise, stays its own: the 12 shadows (the file has no effects) and
  // a font shorthand and the italics it names, each saying why
  assert.equal(ids.length - extra.length, 337)
  assert.deepEqual(extra.filter(id => !/effects-shadows|italic/.test(id)), ['sds.font-body-emphasis'], 'and a font shorthand naming an italic the file has no token for')
  assert.equal(extra.filter(id => /effects-shadows/.test(id)).length, 12)
  // A font family names the source's when its first family does, case aside (CSS Fonts 4): "inter", sans-serif is Inter; the
  // fallback list is kept as written on the code record only
  assert.deepEqual(made.tokens['typography_primitives.family-sans'].extensions?.['org.declar.code'], { variable: '--sds-typography-family-sans', file: 'src/theme.css', value: '"inter", sans-serif' })
  assert.equal(made.tokens['typography_primitives.family-sans'].value, 'Inter')
  assert.deepEqual(made.tokens['typography.body.font-family'].extensions?.['org.declar.code'], { variable: '--sds-typography-body-font-family', file: 'src/theme.css' })
  assert.match(found.issues.join('\n'), /--sds-effects-shadows-drop-shadow-100 stays its own token: no token in scripts\/tokens\/tokens\.json has its name\./)
  assert.doesNotMatch(found.issues.join('\n'), /family-sans stays its own/)
  // A matched variable is the token's code name
  assert.deepEqual(made.tokens['color.background.default.default'].extensions?.['org.declar.code'], { variable: '--sds-color-background-default-default', file: 'src/theme.css' })
  assert.equal(made.unread!['color.background.brand.default'].reason, 'The value it points to isn’t in the file')
  // A variable that stays its own points at the source token, not at a generated one
  assert.equal((made.unread!['sds.font-body-emphasis'].value as { color: string }).color, '{typography.body.font-family}')
})

test('No "dev" script: the scripts that start a dev server are listed, the app first and Storybook last (figma/sds)', async () => {
  const { devScripts, devScript } = await import('../server/capture.ts')
  const r = repo('sds-scripts')
  // figma/sds at 05525f7, package.json's scripts as written
  writeFileSync(join(r.path, 'package.json'), JSON.stringify({ scripts: { 'app:dev': 'vite', 'app:build': 'tsc && vite build', 'app:lint': 'eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0',
    'app:preview': 'vite preview', storybook: 'storybook dev -p 6006 --no-open', 'storybook:build': 'storybook build --output-dir dist/storybook', build: 'npm run app:build; npm run storybook:build',
    'script:tokens': 'cd scripts/tokens; node --env-file=../../.env app.mjs --skip-rest-api; cd -;' } }))
  assert.deepEqual(devScripts(r).map(({ script, line, storybook }) => [script, line, !!storybook]), [['app:dev', 'vite', false], ['storybook', 'storybook dev -p 6006 --no-open', true]])
  assert.equal(devScript(r)!.command, 'npm run app:dev')
  assert.equal(devScript(r, 'storybook')!.command, 'npm run storybook')
  // A "dev" script is the one, as before
  writeFileSync(join(r.path, 'package.json'), JSON.stringify({ scripts: { dev: 'next dev', storybook: 'storybook dev' } }))
  assert.deepEqual(devScripts(r).map(item => item.script), ['dev'])
})

test('D089: the same Figma file again (REST export, then the .fig) matches by Figma id, keeps the names, and Use renames', () => {
  const r = repo('d089')
  const rest = startUpload(r, [upload('sds/tokens.json')], 'claude', 'Tom Green').proposal
  for (const ask of rest.origin?.kind === 'figma' ? rest.origin.asks : []) answerUpload(r, rest.id, ask, ask === 'modes' ? 'all' : 'keep')
  store.decideProposal(r, rest.id, 'apply')
  const before = store.readSystem(r).system
  mkdirSync(join(r.path, 'src'))
  writeFileSync(join(r.path, 'src', 'app.css'), '.card { color: var(--color_primitives-brand-100); }\n')
  // The .fig on top: no refusal for "Two modes share the name SDS Light"
  const { proposal } = startUpload(r, [upload('sds-fig/simple-design-system-community.fig')], 'claude', 'Tom Green')
  const origin = proposal.origin?.kind === 'figma' ? proposal.origin : undefined
  const rows = origin?.names ?? []
  assert.deepEqual(rows.filter(row => row.kind === 'mode').map(row => [row.current, row.incoming, row.pick]), [['sds_light', 'SDS Light', 'keep'], ['sds_dark', 'SDS Dark', 'keep']])
  assert.ok(rows.some(row => row.kind === 'token' && row.current === 'color_primitives.brand.100' && row.incoming === 'Color-Primitives.Brand.100'))
  assert.ok(rows.every(row => row.pick === 'keep'))
  // On Keep nothing is renamed: no token's name goes, no mode list changes, the values come in under the system's names
  assert.ok(!proposal.changes.some(change => change.kind === 'token' && change.value === null))
  assert.ok(!proposal.changes.some(change => change.kind === 'modes'))
  assert.ok(!proposal.changes.some(change => change.kind === 'token' && change.id === 'Color-Primitives.Brand.100'))
  assert.ok(!proposal.changes.some(change => change.kind === 'code'))
  // Use on one row renames it, carries its alias and its CSS variable, and nothing else
  const used = pickUploadName(r, proposal.id, { row: 'color_primitives.brand.100', kind: 'token', pick: 'use' })
  assert.ok(used.changes.some(change => change.kind === 'token' && change.id === 'color_primitives.brand.100' && change.value === null))
  assert.ok(used.changes.some(change => change.kind === 'token' && change.id === 'Color-Primitives.Brand.100' && change.value))
  const code = used.changes.find(change => change.kind === 'code')
  assert.deepEqual(code && (code.value as { edits: unknown[] }).edits, [{ line: 1, before: '.card { color: var(--color_primitives-brand-100); }', after: '.card { color: var(--Color-Primitives-Brand-100); }' }])
  const pointing = Object.entries(before.tokens).filter(([, token]) => JSON.stringify(token).includes('{color_primitives.brand.100}')).map(([id]) => id)
  for (const id of pointing) {
    const change = used.changes.find(item => item.kind === 'token' && item.id === id)
    assert.ok(change && JSON.stringify(change.value).includes('{Color-Primitives.Brand.100}'), id)
  }
  // Back to Keep, every row (Set all to): the change is what it was
  // A collection's row (design answer, 13 Dec 18:00): its variables fold under the collection as the file names it
  assert.deepEqual([...new Set(rows.filter(row => row.kind === 'token').map(row => row.collection))].sort(), ['Color', 'Color Primitives', 'Responsive', 'Size', 'Typography', 'Typography Primitives'])
  const group = pickUploadName(r, proposal.id, { group: 'Color Primitives', pick: 'use' })
  const groupRows = (group.origin?.kind === 'figma' ? group.origin.names ?? [] : [])
  assert.ok(groupRows.filter(row => row.collection === 'Color Primitives').every(row => row.pick === 'use'))
  assert.ok(groupRows.filter(row => row.kind === 'token' && row.collection !== 'Color Primitives').every(row => row.pick === 'keep'))
  const back = pickUploadName(r, proposal.id, { pick: 'keep' })
  assert.deepEqual(back.changes, proposal.changes)
  for (const ask of origin!.asks) answerUpload(r, proposal.id, ask, ask === 'modes' ? 'all' : 'keep')
  const system = store.decideProposal(r, proposal.id, 'apply').system
  assert.deepEqual(system.modes, before.modes)
  assert.ok(system.tokens['color_primitives.brand.100'])
})

test('One Figma id scheme: the collection, then the variable’s own groups; two collections with the same path never collide', () => {
  const file = (collection: string, hex: string) => ({ name: 'Value.tokens.json', collection, text: JSON.stringify({ Brand: { 100: { $type: 'color', $value: { colorSpace: 'srgb', components: [0, 0, 0], hex }, $extensions: { 'com.figma.variableId': 'VariableID:' + collection + ':1' } } } }) })
  const read = readFigma([file('Color Primitives', '#111111'), file('Brand B', '#222222')])
  assert.deepEqual(Object.keys(read.tokens).sort(), ['Brand-B.Brand.100', 'Color-Primitives.Brand.100'])
  assert.equal(read.tokens['Color-Primitives.Brand.100'].name, 'Brand/100')
  assert.equal(read.tokens['Brand-B.Brand.100'].extensions?.['com.figma.variableId'], 'VariableID:Brand B:1')
})

test('The SDS .fig: its real counts in the conversation, its kept values in their own collections, every token with its Figma id', async () => {
  const { figmaIdOf } = await import('../shared/figma-names.ts')
  const r = repo('sds-fig-counts')
  const { proposal, steps } = startUpload(r, [upload('sds-fig/simple-design-system-community.fig')], 'claude', 'Tom Green')
  assert.deepEqual(steps.slice(0, 2).map(step => [step.label, step.detail]), [['Read the variables', '347 in 2 modes'], ['Read the setting', 'Responsive (Desktop, Mobile and Tablet)']])
  const detail = importDetail(r, proposal.id)
  // Every group is a collection: no kept value stands alone as a group of one
  assert.deepEqual(detail.groups.map(([name]) => name), ['Color Primitives', 'Color', 'Typography Primitives', 'Responsive', 'Size', 'Typography'])
  assert.equal(detail.groups.reduce((sum, [, list]) => sum + list.length, 0), 347)
  for (const change of proposal.changes) if ((change.kind === 'token' || change.kind === 'unread') && change.value) assert.ok(figmaIdOf(change.value as never), change.id)
})

test('D072 §2: tokens.json re-imported over the applied SDS .fig merges, never loses: no extension dropped, no type downgraded, only real changes counted', async () => {
  const { reallyChanged } = await import('../shared/reimport.ts')
  const r = repo('d072-reimport')
  const fig = startUpload(r, [upload('sds-fig/simple-design-system-community.fig')], 'claude', 'Tom Green').proposal
  for (const ask of fig.origin?.kind === 'figma' ? fig.origin.asks : []) answerUpload(r, fig.id, ask, ask === 'modes' ? 'all' : 'keep')
  const before = store.decideProposal(r, fig.id, 'apply').system
  const { proposal } = startUpload(r, [upload('sds/tokens.json')], 'claude', 'Tom Green')
  let lost = 0, downgraded = 0, changed = 0, same = 0
  for (const change of proposal.changes) {
    if (change.kind !== 'token' || !change.value) continue
    const current = before.tokens[change.id]
    if (!current) continue
    const next = change.value as typeof current
    for (const [key, value] of Object.entries(current.extensions ?? {})) if (key !== 'org.declar.source' && JSON.stringify(next.extensions?.[key]) !== JSON.stringify(value)) lost++
    if (current.type !== next.type) downgraded++
    if (reallyChanged(current, next)) changed++; else same++
  }
  console.log('re-import: ' + changed + ' really changed, ' + same + ' the same')
  assert.equal(lost, 0)
  assert.equal(downgraded, 0)
  assert.equal(changed, 6)
  // Kept values sit in the system's own collections, as after the .fig import: 6 groups, not 10
  const detail = importDetail(r, proposal.id)
  assert.deepEqual(detail.groups.map(([name]) => name).sort(), ['Color', 'Color Primitives', 'Responsive', 'Size', 'Typography', 'Typography Primitives'])
  assert.ok(detail.groups.find(([name]) => name === 'Typography Primitives')![1].includes('Typography-Primitives.Weight-Thin-Italic'))
  // Kept as written is per mode value (D091 edge): the token stays, and only brand_b_light (its alias to the missing Brand B.800)
  // is kept as written on it, with its reason
  const id = 'Color.Background.Brand.Default'
  const token = proposal.changes.find(change => change.kind === 'token' && change.id === id)?.value as typeof before.tokens[string]
  assert.ok(token && !(token.modes && 'brand_b_light' in token.modes))
  assert.deepEqual(token.value, before.tokens[id].value)
  assert.deepEqual(proposal.changes.find(change => change.kind === 'unread' && change.id === id)?.value, { type: 'color', modes: { brand_b_light: '{@color_primitives.Brand B.800}' }, reason: 'The value it points to isn’t in the file' })
  for (const ask of proposal.origin?.kind === 'figma' ? proposal.origin.asks : []) answerUpload(r, proposal.id, ask, ask === 'modes' ? 'all' : 'keep')
  const after = store.decideProposal(r, proposal.id, 'apply').system
  assert.equal(after.tokens[id].type, 'color')
  assert.deepEqual(after.unread![id].modes, { brand_b_light: '{@color_primitives.Brand B.800}' })
})

test('D091 edge on a first import: a token with one mode it can’t read stays a token; that mode is kept as written, and written back', () => {
  const read = readTokensFile({ name: 'tokens.json', text: text('sds/tokens.json') })
  const token = read.tokens['color.background.brand.default']
  assert.deepEqual([token.value, token.modes], ['{color_primitives.brand.800}', { sds_dark: '{color_primitives.brand.100}' }])
  assert.deepEqual(read.unread!['color.background.brand.default'], { type: 'color', modes: { brand_b_light: '{@color_primitives.Brand B.800}' }, reason: 'The value it points to isn’t in the file' })
  // 326 tokens (one with a mode kept as written) + 11 kept whole = 337 variables
  assert.equal(Object.keys(read.tokens).length, 326)
  assert.equal(Object.keys(keptWhole(read)).length, 11)
})

test('D072 §2 rules, one token at a time: extensions by key, no type downgrade, a rounded color is the same color', async () => {
  const { mergeToken, reallyChanged } = await import('../shared/reimport.ts')
  type T = Parameters<typeof mergeToken>[0]
  const px = { type: 'dimension', value: { value: 16, unit: 'px' }, extensions: { 'com.figma.codeSyntax': { WEB: 'var(--sds-size-16)' }, 'com.figma.scopes': ['GAP'], 'com.figma.variableId': 'VariableID:1' } } as unknown as T
  const merged = mergeToken(px, { type: 'number', value: 16, extensions: { 'com.figma.variableId': 'VariableID:1', 'com.figma.sds': { figmaId: 'VariableID:1' } } } as unknown as T)
  assert.deepEqual(merged, { ...px, extensions: { ...px.extensions, 'com.figma.sds': { figmaId: 'VariableID:1' } } })
  assert.equal(reallyChanged(px, merged), false)
  // A different number keeps the dimension and its unit, and is a real change
  const bigger = mergeToken(px, { type: 'number', value: 20 } as unknown as T)
  assert.deepEqual([bigger.type, bigger.value, reallyChanged(px, bigger)], ['dimension', { value: 20, unit: 'px' }, true])
  // An exact alpha against its 8-bit hex form: the exact value stays
  const exact = { type: 'color', value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.6], alpha: 0.1 } } as unknown as T
  const hex = mergeToken(exact, { type: 'color', value: { colorSpace: 'srgb', components: [51 / 255, 102 / 255, 153 / 255], alpha: 26 / 255 } } as unknown as T)
  assert.deepEqual(hex.value, exact.value)
  assert.equal(reallyChanged(exact, mergeToken(exact, { type: 'color', value: { colorSpace: 'srgb', components: [0.21, 0.4, 0.6], alpha: 0.1 } } as unknown as T)), true)
})
