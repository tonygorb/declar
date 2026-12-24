// An app whose :root holds what every theme shares while [data-theme="light"] and [data-theme="dark"] each hold the colors, and whose
// files import './card.js' for card.tsx: the import said 2 colors of 44 and no components, with no word about the rest
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { System, Token } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-themes-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { codeSystem, sources } = await import('../server/adopt.ts')
const { componentsOf } = await import('../server/standard.ts')
const { resolveIn } = await import('../server/loaded.ts')
const { cssToResolver } = await import('../shared/css-tokens.ts')
const { importTokens, importPlan, applyChanges, exportSystem } = await import('../shared/system.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const css = ':root {\n  --gold: #cc9900;\n  --gutter: 24px;\n}\n[data-theme="light"] {\n  --page: #ffffff;\n  --ink: #111111;\n}\n[data-theme="dark"] {\n  --page: #101010;\n  --ink: #f2f2f2;\n}\n'
let n = 0
function app(files: Record<string, string>) {
  const path = join(root, 'app' + n++)
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
  return store.getRepo(path)
}
const hexOf = (value: unknown) => typeof value === 'object' ? '#' + (value as { components: number[] }).components.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('') : value
const color = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h })
const read = (text: string) => { const { resolver, modes } = cssToResolver(text); const out = importTokens(resolver); return { modes, names: Object.keys(out.tokens).sort(), tokens: out.tokens, issues: out.issues } }

test('Colors that only the light and the dark block set come in, beside what :root shares', () => {
  const { modes, names, tokens, issues } = read(css)
  assert.deepEqual(modes, ['Light', 'Dark'])
  assert.deepEqual(names, ['gold', 'gutter', 'ink', 'page'])
  assert.deepEqual([tokens.page.value, tokens.page.modes?.Dark, tokens.gold.modes].map(hexOf as never), ['#ffffff', '#101010', undefined])
  assert.deepEqual(issues, [])
})

test('A color only the light block sets is left out and noted, so Dark never gets a value the app doesn’t give it', () => {
  const some = css.replace('--ink: #111111;', '--ink: #111111;\n  --halo: #dddddd;'), { names, tokens } = read(some)
  assert.deepEqual(names, ['gold', 'gutter', 'ink', 'page'])
  assert.deepEqual(cssToResolver(some).issues, ['halo has a Light value but no value in every other theme.'])
  assert.doesNotMatch(exportSystem.css({ version: 2, name: 'App', description: '', modes: ['Light', 'Dark'], tokens, components: {}, guidelines: {} }), /halo/)
})

test('With no :root block, a color only the light block sets is left out too, and one whose Dark value can’t be read stays', () => {
  const some = '[data-theme="light"] { --page: #ffffff; --halo: #dddddd; --wide: #eeeeee }\n[data-theme="dark"] { --page: #101010; --wide: paint(checker) }'
  assert.deepEqual([read(some).modes, read(some).names], [['Light', 'Dark'], ['page', 'wide']])
  // Light written for :root as well is every theme's value, so its own names stay
  assert.deepEqual(read(some.replace('[data-theme="light"]', ':root, [data-theme="light"]')).names, ['halo', 'page', 'wide'])
  assert.deepEqual(read('@theme { --color-halo: #dddddd }\n.light { --page: #ffffff }\n.dark { --page: #101010 }').names, ['color.halo', 'page'])
})

test('A :root that repeats the dark theme makes Dark the first mode, and one with a look of its own stays Default', () => {
  const same = read(':root { --page: #101010; --gap: 8px }\n[data-theme="light"] { --page: #ffffff; --ink: #111111 }\n[data-theme="dark"] { --page: #101010; --ink: #f2f2f2 }')
  assert.deepEqual([same.modes, same.names], [['Dark', 'Light'], ['gap', 'ink', 'page']])
  assert.deepEqual(read(':root { --page: #ff0000 }\n[data-theme="light"] { --page: #ffffff }\n[data-theme="dark"] { --page: #101010 }').modes, ['Default', 'Light', 'Dark'])
  // Nothing is missing from :root here, so its modes stay as they were
  assert.deepEqual(read(':root { --page: #ffffff }\n[data-theme="light"] { --page: #ffffff }\n[data-theme="dark"] { --page: #101010 }').modes, ['Default', 'Light', 'Dark'])
})

test('A change to one of those colors is written in its theme’s block, and a shared one in :root', () => {
  const repo = app({ 'src/tokens.css': css, 'src/main.ts': "import './tokens.css'\n" })
  const system = codeSystem(repo)!.system
  mkdirSync(join(repo.path, '.declar')); writeFileSync(join(repo.path, '.declar/system.json'), JSON.stringify(system))
  const change = (id: string, value: string, dark?: string) => ({ kind: 'token' as const, id, value: { ...system.tokens[id], value: color(value), ...(dark ? { modes: { Dark: color(dark) } } : {}) } as unknown as Token })
  const item = store.draftProposal(repo, { title: 'T', rationale: 'r', changes: [change('page', '#fafafa', '#202020'), change('gold', '#ddaa00')] }, 'Claude')
  store.decideProposal(repo, item.id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'src/tokens.css'), 'utf8'), css.replace('--page: #ffffff', '--page: #fafafa').replace('--page: #101010', '--page: #202020').replace('#cc9900', '#ddaa00'))
})

test('A second import onto a system that has Default, Light and Dark adds those colors and changes nothing else', () => {
  const old = { version: 2, name: 'App', description: '', modes: ['Default', 'Light', 'Dark'], components: {}, guidelines: {}, tokens: { gold: { type: 'color', value: color('#cc9900'), description: 'Credits' } } } as unknown as System
  const { resolver } = cssToResolver(css), plan = importPlan(importTokens(resolver, old.tokens, { modes: old.modes }), old), next = applyChanges(old, plan.changes)
  assert.deepEqual([plan.replaced, plan.clashes, [...plan.added].sort(), next.modes, next.tokens.gold.description], [[], [], ['gutter', 'ink', 'page'], ['Default', 'Light', 'Dark'], 'Credits'])
  assert.deepEqual([next.tokens.page.value, next.tokens.page.modes?.Dark].map(hexOf), ['#ffffff', '#101010'])
})

test('An import that names the built file, ./card.js, leads to card.tsx, and a package by such a name leads nowhere', () => {
  const page = "import { Card } from '../layout/Card.js'\nexport const Page = () => <Card />\n"
  const repo = app({ 'src/layout/Card.tsx': 'export function Card() { return <div /> }\n', 'src/chart.tsx': 'export const Chart = () => <i />\n', 'src/views/A.tsx': page, 'src/views/B.tsx': page, 'src/views/C.tsx': page })
  assert.deepEqual(componentsOf(repo, sources(repo)).map(c => [c.name, c.file, c.importedIn]), [['Card', 'src/layout/Card.tsx', 3]])
  const files = ['src/chart.tsx', 'src/a.tsx', 'src/b.js', 'src/b.tsx'], endings = ['', '.tsx', '.ts', '.js']
  assert.deepEqual([resolveIn('src/a.tsx', 'chart.js', files, endings), resolveIn('src/a.tsx', '@/chart.js', files, endings), resolveIn('src/a.tsx', './b.js', files, endings)], [[], ['src/chart.tsx'], ['src/b.js']])
})
