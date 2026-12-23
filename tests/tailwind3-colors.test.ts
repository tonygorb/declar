// Colors a Tailwind 3 app keeps outside its stylesheets, from import to write-back and undo (server/tailwind-colors.ts)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-tailwind3-colors-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
const { codeSystem, scan } = await import('../server/adopt.ts')
const { themePath } = await import('../shared/system.ts')
const { summaryText } = await import('../shared/changes.ts')
const { sameColor } = await import('../shared/color-roles.ts')
const { runCheck } = await import('../server/check.ts')
after(() => rmSync(root, { recursive: true, force: true }))
const violet = { colorSpace: 'srgb', components: [124 / 255, 58 / 255, 237 / 255] }
function app(name: string, config: string, more: Record<string, string> = {}) {
  const path = join(root, name)
  const files = { 'src/index.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n.x { color: #2563eb; }\n', 'src/main.tsx': "import './index.css'\n", 'src/App.tsx': '<div className="bg-blue-600 hover:bg-brand text-white" />\n', 'tailwind.config.js': config, ...more }
  for (const [file, text] of Object.entries(files)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  return { repo, config: () => readFileSync(join(path, 'tailwind.config.js'), 'utf8') }
}
const config = (head = '') => head + "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: { colors: { brand: '#1234ab' } },\n  },\n}\n"
const importIt = (repo: ReturnType<typeof app>['repo']) => { store.initSystem(repo, { mode: 'blank' }); store.decideProposal(repo, store.draftProposal(repo, { title: 'Import', rationale: 'x', changes: codeSystem(repo)!.changes }, 'Declar').id, 'apply'); return store.readSystem(repo).system }

test('import, one change to each kind of color, and its revert put the config back byte for byte; the config never runs', () => {
  const ran = join(root, 'ran'), first = config(`require('node:fs').writeFileSync(${JSON.stringify(ran)}, '')\n`)
  const { repo, config: now } = app('one', first)
  assert.equal(scan(repo).colors, 3)
  const system = importIt(repo)
  assert.deepEqual(Object.keys(system.tokens).sort(), ['color.blue-600', 'color.brand', 'color.white'])
  assert.equal(now(), first)
  const change = (id: string) => ({ kind: 'token' as const, id, value: { ...system.tokens[id], value: violet } })
  const draft = store.draftProposal(repo, { title: 'Violet', rationale: 'x', changes: [change('color.blue-600'), change('color.brand')] }, 'Declar')
  assert.deepEqual(draft.writeBack?.[0].rows.map(row => [row.variable, row.now, row.after]), [['blue-600', '#2563eb', '#7c3aed'], ['brand', '#1234ab', '#7c3aed']])
  store.decideProposal(repo, draft.id, 'apply')
  assert.match(now(), /brand: '#7c3aed', blue: \{ 600: '#7c3aed' \}/)
  store.decideProposal(repo, store.draftRevert(repo, draft.id, 'Declar').id, 'apply')
  assert.equal(now(), first)
  assert.equal(existsSync(ran), false)
})
test('Check counts classes as uses and never offers a variable that isn’t there', () => {
  const { repo } = app('check', config())
  importIt(repo)
  const found = runCheck(repo).findings
  assert.deepEqual(found.filter(f => f.kind === 'unused' || f.kind === 'hard-coded').map(f => f.id), [])
})
test('a config that brings its colors in, and an app with two configs, have no colors read', () => {
  assert.equal(scan(app('away', "const palette = require('./palette')\nmodule.exports = { content: [], theme: { colors: palette } }\n").repo).colors, 0)
  assert.equal(scan(app('two', config(), { 'packages/b/tailwind.config.js': config() }).repo).colors, 0)
})
const recolor = (repo: ReturnType<typeof app>['repo'], id: string, value: object, more = {}) => ({ title: 'Recolor', rationale: 'x', changes: [{ kind: 'token' as const, id, value: { ...store.readSystem(repo).system.tokens[id], value, ...more } }] })
const teal = { colorSpace: 'srgb', components: [13 / 255, 148 / 255, 136 / 255] }
const lines = "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {\n      spacing: { gap: '3px' },\n    },\n  },\n}\n"
const code = (name: string, text = lines) => app(name, text, { 'src/App.tsx': '<div className="bg-blue-600 text-gray-900 border-white" />\n' })

test('a line added to the config is taken out again by its revert', () => {
  const { repo, config: now } = code('added')
  importIt(repo)
  const draft = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar')
  store.decideProposal(repo, draft.id, 'apply')
  assert.match(now(), /spacing: \{ gap: '3px' \},\n\s+colors: \{\n?\s*blue: \{ 600: '#7c3aed' \}/)
  store.decideProposal(repo, store.draftRevert(repo, draft.id, 'Declar').id, 'apply')
  assert.equal(now(), lines)
})
test('two shades drafted in two turns, and one drafted again, are one change to the config', () => {
  const { repo, config: now } = code('turns')
  importIt(repo)
  const first = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar')
  store.foldIntoDraft(repo, first.id, store.draftProposal(repo, recolor(repo, 'color.gray-900', teal), 'Declar').id, false, true)
  store.foldIntoDraft(repo, first.id, store.draftProposal(repo, recolor(repo, 'color.blue-600', teal), 'Declar').id, false, true)
  store.decideProposal(repo, first.id, 'apply')
  assert.equal(now().match(/blue:/g)?.length, 1)
  assert.match(now(), /blue: \{ 600: '#0d9488' \}/)
  assert.match(now(), /gray: \{ 900: '#0d9488' \}/)
  store.decideProposal(repo, store.draftRevert(repo, first.id, 'Declar').id, 'apply')
  assert.equal(now(), lines)
})
test('a draft revised to another color writes only the new one', () => {
  const { repo, config: now } = code('revised')
  importIt(repo)
  const draft = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar')
  store.reviseProposal(repo, draft.id, recolor(repo, 'color.blue-600', teal))
  store.decideProposal(repo, draft.id, 'apply')
  assert.equal(now().includes('#7c3aed'), false)
  assert.match(now(), /600: '#0d9488'/)
})
test('hand edits save to the config, and Undo leaves it as it was', () => {
  const { repo, config: now } = code('hand')
  importIt(repo)
  const saved = store.saveOwnEdit(repo, recolor(repo, 'color.blue-600', violet), 'Tom')
  assert.match(now(), /600: '#7c3aed'/)
  store.saveOwnEdit(repo, saved.undo, 'Tom')
  assert.equal(now(), lines)
  assert.equal(store.readSystem(repo).system.tokens['color.blue-600'].value && JSON.stringify(store.readSystem(repo).system.tokens['color.blue-600']).includes('0.49'), false)
  store.saveOwnEdit(repo, recolor(repo, 'color.blue-600', violet), 'Tom')
  store.saveOwnEdit(repo, recolor(repo, 'color.gray-900', teal), 'Tom')
  store.saveOwnEdit(repo, recolor(repo, 'color.blue-600', teal), 'Tom')
  assert.match(now(), /blue: \{ 600: '#0d9488' \}/)
  assert.match(now(), /gray: \{ 900: '#0d9488' \}/)
  for (const own of store.workspace(repo).proposals.filter(p => p.own && p.status === 'applied')) store.decideProposal(repo, store.draftRevert(repo, own.id, 'Tom').id, 'apply')
  assert.equal(now(), lines)
})
test('two hand edits on lines the config already has are one version, and its revert restores both', () => {
  const text = config().replace("brand: '#1234ab'", "brand: '#1234ab',\n      ink: '#0a0b0c'"), { repo, config: now } = code('same', text)
  importIt(repo)
  store.saveOwnEdit(repo, recolor(repo, 'color.brand', violet), 'Tom')
  store.saveOwnEdit(repo, recolor(repo, 'color.ink', teal), 'Tom')
  store.saveOwnEdit(repo, recolor(repo, 'color.brand', teal), 'Tom')
  const own = store.workspace(repo).proposals.filter(p => p.own)
  assert.equal(own.length, 1)
  assert.equal(now(), text.replace('#1234ab', '#0d9488').replace('#0a0b0c', '#0d9488'))
  store.decideProposal(repo, store.draftRevert(repo, own[0].id, 'Tom').id, 'apply')
  assert.equal(now(), text)
})
test('an agent’s value without the link to the config still reaches the config', () => {
  const { repo, config: now } = code('agent')
  importIt(repo)
  const draft = store.draftProposal(repo, { title: 'Violet', rationale: 'x', changes: [{ kind: 'token', id: 'color.blue-600', value: { type: 'color', value: violet, description: 'Buttons' } }] }, 'Agent')
  store.decideProposal(repo, draft.id, 'apply')
  assert.match(now(), /600: '#7c3aed'/)
  assert.equal(themePath(store.readSystem(repo).system.tokens['color.blue-600']), 'colors.blue.600')
})
test('a renamed color keeps its place in the config, then and later', () => {
  const { repo, config: now } = code('renamed')
  importIt(repo)
  const token = store.readSystem(repo).system.tokens['color.blue-600']
  store.saveOwnEdit(repo, { title: 'Rename', rationale: 'x', changes: [{ kind: 'token', id: 'color.blue-600', value: null }, { kind: 'token', id: 'color.action', value: token }] }, 'Tom')
  assert.equal(now(), lines)
  store.saveOwnEdit(repo, recolor(repo, 'color.action', violet), 'Tom')
  assert.match(now(), /blue: \{ 600: '#7c3aed' \}/)
})
test('importing again after a change finds nothing new and writes nothing', () => {
  const { repo, config: now } = code('again')
  importIt(repo)
  store.decideProposal(repo, store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar').id, 'apply')
  const text = now(), value = codeSystem(repo)!.system.tokens['color.blue-600'].value
  assert.ok(sameColor(value, violet))
  const draft = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet, { description: 'Buttons' }), 'Declar')
  assert.equal(draft.changes.some(change => change.kind === 'code'), false)
  assert.equal(now(), text)
})
test('a change the app would not show is refused, and nothing is written', () => {
  const refuses = (name: string, edit: (repo: ReturnType<typeof app>['repo'], path: string) => object, says: RegExp) => {
    const { repo, config: now } = code(name)
    importIt(repo)
    const change = edit(repo, join(root, name)), text = now(), system = readFileSync(join(root, name, '.declar/system.json'), 'utf8')
    assert.throws(() => store.draftProposal(repo, change, 'Declar'), says)
    assert.throws(() => store.saveOwnEdit(repo, change, 'Tom'), says)
    assert.equal(now(), text)
    assert.equal(readFileSync(join(root, name, '.declar/system.json'), 'utf8'), system)
  }
  refuses('computed', (repo, path) => { writeFileSync(join(path, 'tailwind.config.js'), lines.replace("spacing: { gap: '3px' }", 'colors: { blue: shades() }')); return recolor(repo, 'color.blue-600', violet) }, /^Error: tailwind\.config\.js works out color\.blue-600 or brings it in from somewhere else, and Declar never runs that file, so it can’t change the color there\. Nothing was changed\.$/)
  refuses('preset', (repo, path) => { writeFileSync(join(path, 'tailwind.config.js'), "module.exports = { presets: [require('./preset')], theme: {} }\n"); return recolor(repo, 'color.blue-600', violet) }, /works out color\.blue-600/)
  refuses('second', (repo, path) => { mkdirSync(join(path, 'packages/b'), { recursive: true }); writeFileSync(join(path, 'packages/b/tailwind.config.js'), lines); return recolor(repo, 'color.blue-600', violet) }, /^Error: This app has 2 Tailwind configs, so Declar can’t tell which one holds color\.blue-600\. Nothing was changed\.$/)
})
test('a config edited after the draft was made is never overwritten', () => {
  const { repo, config: now } = code('moved')
  importIt(repo)
  const draft = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar')
  const text = lines.replace("gap: '3px'", "gap: '9px'")
  writeFileSync(join(root, 'moved', 'tailwind.config.js'), text)
  assert.throws(() => store.decideProposal(repo, draft.id, 'apply'), /changed since this was drafted/)
  assert.equal(now(), text)
})
test('one value for every theme: a color for Dark alone is refused', () => {
  const { repo } = app('modes', config(), { 'src/index.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n:root { --paper: #ffffff; }\n.dark { --paper: #000000; }\n' })
  importIt(repo)
  const modes = Object.keys(Object.entries(store.readSystem(repo).system.tokens).find(([id]) => id.endsWith('paper'))![1].modes ?? {})
  assert.equal(modes.length, 1)
  assert.throws(() => store.draftProposal(repo, recolor(repo, 'color.brand', violet, { modes: { [modes[0]]: teal } }), 'Declar'), /^Error: color\.brand has one value in tailwind\.config\.js, so .+ show the same color\. Give them the same value\. Nothing was changed\.$/)
})
test('what an import says it left out', () => {
  const of = (name: string, text: string) => scan(app(name, text).repo)
  const some = of('some', config().replace("brand: '#1234ab'", "brand: '#1234ab', soft: tint('#1234ab'), ink: 'hsl(var(--ink))'"))
  assert.deepEqual(some.issues, ['soft is worked out or brought in by tailwind.config.js, so Declar left it out.'])
  const none = of('none', "const palette = require('./palette')\nmodule.exports = { content: [], theme: { colors: palette } }\n")
  assert.equal(none.tailwind, 'tailwind.config.js works them out or brings them in from other files, which only running it would show')
  assert.equal(of('stock', lines).tailwind, undefined)
})
test('the import says where the colors are: never "your CSS" for ones no stylesheet has', () => {
  const facts = { kind: 'css', colors: 3, other: 0, modes: [], matching: 0, replaced: 0, moded: 0, newModes: [], clashes: 0, added: 0, kept: 0, questions: 0, tokens: 3 }
  assert.match(summaryText({ ...facts, config: true }), /^Your styles hold 3 colors\./)
  assert.match(summaryText(facts), /^Your CSS defines 3 colors\./)
})
test('a color that follows another one changes in the config with it', () => {
  const text = config().replace("brand: '#1234ab'", "brand: '#1234ab',\n      ink: '#0a0b0c'"), { repo, config: now } = code('follows', text)
  importIt(repo)
  const link = store.draftProposal(repo, recolor(repo, 'color.ink', '{color.brand}' as never), 'Declar')
  store.decideProposal(repo, link.id, 'apply')
  assert.match(now(), /ink: '#1234ab'/)
  const both = store.draftProposal(repo, recolor(repo, 'color.brand', violet), 'Declar')
  store.decideProposal(repo, both.id, 'apply')
  assert.match(now(), /brand: '#7c3aed',\n\s+ink: '#7c3aed'/)
  store.decideProposal(repo, store.draftRevert(repo, both.id, 'Declar').id, 'apply')
  store.decideProposal(repo, store.draftRevert(repo, link.id, 'Declar').id, 'apply')
  assert.equal(now(), text)
})

test('colors in a function that only returns them are read, changed and named like the plain object; the function stays', () => {
  // Horizon UI's free templates, 23 Dec: "Declar found no colors" over a full palette
  const made = (colors: string) => "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {\n      colors: " + colors + ",\n    },\n  },\n}\n"
  const own = "({\n        navy: { 700: '#1b254b' },\n        paper: '#f4f7fe',\n      })"
  for (const [name, start, end] of [['arrow', '() => ', ''], ['unused', '({ theme }) => ', ''], ['block', 'function () { return ', ' }']]) {
    const { repo, config: now } = code('made-' + name, made(start + own + end))
    importIt(repo)
    assert.ok(store.readSystem(repo).system.tokens['color.navy-700'], name)
    const draft = store.draftProposal(repo, recolor(repo, 'color.paper', teal), 'Declar')
    store.decideProposal(repo, draft.id, 'apply')
    assert.equal(now(), made(start + own.replace('#f4f7fe', '#0d9488') + end))
    const blue = store.draftProposal(repo, recolor(repo, 'color.blue-600', violet), 'Declar')
    store.decideProposal(repo, blue.id, 'apply')
    assert.match(now(), /paper: '#0d9488',\n\s+blue: \{ 600: '#7c3aed' \},\n\s+\}\)/)
  }
  // What Tailwind hands the function, or work done before it returns, is still not read
  for (const [name, colors] of [['theme', "({ theme }) => ({ ink: theme('ink') })"], ['first', "() => { const ink = '#111111'; return { ink } }"], ['args', "function () { return { ink: arguments[0].ink } }"]]) assert.equal(scan(app('left-' + name, made(colors)).repo).colors, 0, name)
})

test('a color typed out by hand says which name the app has for it already, and takes that name', () => {
  const { repo } = app('typed-known', "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {\n      colors: { brandLinear: '#868cff' },\n    },\n  },\n}\n", { 'src/App.tsx': '<p className="bg-[#868cff] text-[#878cff] border-[#112233]" />\n' })
  importIt(repo)
  const read = systemTool(repo, 'read_hand_written', {}, { author: 'Declar' }) as { names: string[]; literals: { value: string; sameAs?: string[]; looksLike?: string[] }[] }
  assert.deepEqual(read.names, ['brandLinear'])
  assert.deepEqual(Object.fromEntries(read.literals.filter(l => l.value !== '#2563eb').map(l => [l.value, l.sameAs ?? l.looksLike])), { '#868cff': ['brandLinear'], '#878cff': ['brandLinear'], '#112233': undefined })
  assert.ok(read.literals.find(l => l.value === '#868cff')!.sameAs && read.literals.find(l => l.value === '#878cff')!.looksLike)
  const made = systemTool(repo, 'make_cleanup', { typed: [{ value: '#868cff', name: 'brandLinear', uses: 'a fill' }] }, { author: 'Declar' }) as { id: string }
  const change = store.workspace(repo).proposals.find(p => p.id === made.id)!
  assert.deepEqual(change.changes.map(c => c.kind + ':' + (c as { id: string }).id), ['code:src/App.tsx'])
})
