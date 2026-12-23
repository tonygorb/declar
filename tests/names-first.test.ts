// An agent that asks for the tokens gets the names made for a role before the raw values, and a raw color says which name to use for
// the jobs the cleanup recorded (the loop on a real Bolt app, 23 Dec: gray-400 written five times beside the new "subtle")
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-names-first-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
const { namesFirst, searchSystem, useInstead, writeDesign } = await import('../shared/system.ts')
after(() => rmSync(root, { recursive: true, force: true }))

let made = 0
const color = (n: number, description = '') => ({ type: 'color' as const, value: { colorSpace: 'srgb' as const, components: [n / 100, 0, 0] as [number, number, number] }, description })
const own = Array.from({ length: 40 }, (_, i) => ['color.gray-' + (i + 1) * 10, color(i, 'Tailwind’s own gray-' + (i + 1) * 10 + '.')] as const)
const system = { ...store.readSystem(repoWith({})).system, tokens: Object.fromEntries([...own,
  ['space.4', { type: 'dimension' as const, value: { value: 16, unit: 'px' as const }, description: '' }], ['gutter', { type: 'dimension' as const, value: { value: 24, unit: 'px' as const }, description: '' }],
  ['color.subtle', { ...color(3), value: '{color.gray-40}', description: 'Tailwind’s gray-40, named by its role: text 12, 1 hover text.' }],
  ['color.line', color(9, 'Tailwind’s gray-40, named by its role: 1 line.')],
  ['color.primary', color(50, 'Tailwind’s gray-70, named by its role: fills 6, lines 3, text 2.')],
  ['color.link', { ...color(3), value: '{color.gray-80}', description: 'Links' }]]) }
function repoWith(tokens: Record<string, unknown>) {
  const path = join(root, 'app' + made++); mkdirSync(path); execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); writeFileSync(join(path, 'package.json'), '{}')
  const repo = store.getRepo(path); store.initSystem(repo, { mode: 'blank' })
  const changes = Object.entries(tokens).map(([id, value]) => ({ kind: 'token' as const, id, value }))
  if (changes.length) store.decideProposal(repo, store.draftProposal(repo, { title: 'x', rationale: 'x', changes: changes as never }, 'Declar').id, 'apply')
  return repo
}

test('Names come before raw values, in every kind of token, and each half keeps its order', () => {
  const ids = namesFirst(searchSystem(system, '', 'token')).map(entry => entry.id)
  assert.deepEqual(ids.slice(0, 5), ['gutter', 'color.subtle', 'color.line', 'color.primary', 'color.link'])
  assert.deepEqual(ids.slice(5), [...own.map(([id]) => id), 'space.4'])
})
test('What the agent reads: the names are in the first 30, a search keeps its own order, and a raw color names its jobs', () => {
  const repo = repoWith(system.tokens), list = (query = '') => systemTool(repo, 'search_system', { query, kind: 'token' }, {}) as { total?: number; matches: { id: string; description: string }[] }
  const all = list()
  assert.equal(all.total, 46); assert.equal(all.matches.length, 30)
  for (const id of ['color.subtle', 'color.line', 'color.primary', 'color.link', 'gutter']) assert.ok(all.matches.some(m => m.id === id), id)
  assert.equal(list('gray-40').matches.find(m => m.id === 'color.gray-40')!.description, 'Tailwind’s own gray-40. For text and hover text, use color.subtle instead. For lines, use color.line instead.')
  assert.deepEqual(list('gray-40').matches.map(m => m.id), searchSystem(system, 'gray-40', 'token').slice(0, 30).map(e => e.id))
})
test('Only recorded jobs are said: no record, no advice, and a name never says it about itself', () => {
  assert.equal(useInstead(system, 'color.gray-70'), 'For fills, lines and text, use color.primary instead.')
  for (const id of ['color.gray-80', 'color.gray-10', 'color.subtle', 'color.link', 'space.4', 'none']) assert.equal(useInstead(system, id), '', id)
})
test('The exported text says the same', () => {
  const text = writeDesign(system)
  assert.match(text, /- `color\.gray-40` — #[0-9a-f]+\. Tailwind’s own gray-40\. For text and hover text, use color\.subtle instead\. For lines, use color\.line instead\.\n/)
  assert.match(text, /- `color\.gray-80` — #[0-9a-f]+\. Tailwind’s own gray-80\.\n/)
})
