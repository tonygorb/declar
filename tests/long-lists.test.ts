// What Declar's agent reads of a large app: Claude Code keeps a very long answer from it, so the lists are shortened, the most used
// values first and with their full counts, and say what they leave out
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-long-lists-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const longest = 40_000
type Row = { value: string; uses: number; classes: number; files: number; places: string[] }
type Read = { note?: string; literals: Row[] }
function app(name: string, files: Record<string, string>) {
  const path = join(root, name)
  for (const [file, text] of Object.entries({ 'package.json': '{ "name": "' + name + '", "dependencies": { "react": "19", "tailwindcss": "4" } }', 'src/app.css': '@import "tailwindcss";\n@theme {\n  --color-ink: #101010;\n}\n', ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  return store.getRepo(path)
}
const agent = { author: 'Declar' }

// 120 screens: the brand violet twice in each, another violet in 32 of them, and 5 more colors nothing else uses
const screens = Object.fromEntries(Array.from({ length: 120 }, (_, i) => ['src/components/presentation-templates/section-' + i + '/SlideLayoutContent.tsx',
  'export const Slide' + i + ' = () => <main className="bg-[#7a5af8] p-4 bg-blue-500">\n  <b className="text-[#7a5af8]">Title</b>\n' + (i < 32 ? '  <i className="text-[#5146e5]">Note</i>\n' : '')
  + Array.from({ length: 5 }, (_, j) => '  <p className="text-[#' + (0xa00000 + i * 5 + j).toString(16) + ']">Text</p>\n').join('') + '</main>\n']))

test('On a large app the agent can read the typed colors: the most used first, with full counts, and how many are left out', () => {
  const read = systemTool(app('large', screens), 'read_hand_written', {}, agent) as Read, rows = Object.fromEntries(read.literals.map(row => [row.value, row]))
  assert.ok(JSON.stringify(read).length <= longest, JSON.stringify(read).length + ' characters')
  assert.equal(read.literals[0].value, '#7a5af8')
  assert.deepEqual([rows['#7a5af8'].uses, rows['#7a5af8'].classes, rows['#7a5af8'].files], [240, 240, 120])
  assert.deepEqual([rows['#5146e5'].uses, rows['#5146e5'].classes], [32, 32])
  assert.equal(read.note, 'A large app: it types 602 colors, and these are the 2 used most. The other 600 are each used once. uses, classes and files are full counts; places is only the first few.')
})

test('The files of a value stop at a few on a large app, and how many more there are is said', () => {
  const read = systemTool(app('wide', Object.fromEntries(Object.entries(screens).map(([path, text]) => [path, text + 'export const More = () => <div className="' + Array.from({ length: 12 }, (_, i) => 'm-' + (i + 1)).join(' ') + '" />\n']))), 'read_code_only', { part: 'Spacing' }, agent) as { groups: { values: { uses: number; files: string[]; moreFiles?: number }[] }[] }
  assert.ok(JSON.stringify(read).length <= longest, JSON.stringify(read).length + ' characters')
  const [first] = read.groups[0].values
  assert.equal(first.files.length + first.moreFiles!, 120)
})

test('A small app’s lists come whole', () => {
  const repo = app('small', { 'src/App.tsx': 'export const App = () => <main className="p-4">\n' + '  <b className="text-[#7a5af8]">Title</b>\n'.repeat(12) + '  <i className="text-[#5146e5]">Note</i>\n</main>\n' })
  const read = systemTool(repo, 'read_hand_written', {}, agent) as Read
  assert.equal(read.note, undefined)
  assert.deepEqual(read.literals.map(row => [row.value, row.uses, row.places.length]), [['#7a5af8', 12, 12], ['#5146e5', 1, 1]])
})
