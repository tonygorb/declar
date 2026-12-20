// D118 Make tokens from them (design sc-std-change): the agent's role names as one change, values exact, classes swapped, the
// stylesheet's new lines, and no Apply until the questions are answered.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-roles-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const theme = `@theme default {\n  --color-orange-500: oklch(70.5% 0.213 47.604);\n  --color-gray-900: oklch(21% 0.034 264.665);\n  --color-white: #fff;\n  --color-red-500: oklch(63.7% 0.237 25.331);\n}\n`
const css = `@import "tailwindcss";\n\n:root {\n  --background: hsl(0 0% 100%);\n}\n\n.dark {\n  --background: hsl(240 10% 3.9%);\n}\n\n@theme inline {\n  --color-background: var(--background);\n}\n`
const page = `export default () => <main className="bg-white text-gray-900">
  <h1 className="text-orange-500 hover:bg-orange-500/90">Hi</h1>
  <p className="text-gray-900 border-orange-500">x</p>
  <b className="text-gray-900 bg-white text-white">y</b>
  <i className="text-red-500">z</i>
</main>
`
function app() {
  const path = join(root, 'app')
  for (const dir of ['app', 'node_modules/tailwindcss']) mkdirSync(join(path, dir), { recursive: true })
  writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), theme)
  writeFileSync(join(path, 'app/globals.css'), css)
  writeFileSync(join(path, 'app/page.tsx'), page)
  writeFileSync(join(path, '.gitignore'), 'node_modules\n')
  execFileSync('git', ['init', '-b', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank' })
  return repo
}

test('roles become one change at exact values; a question holds Apply; a color used once stays a class', () => {
  const repo = app()
  const call = (data: unknown) => systemTool(repo, 'make_color_tokens', data, { author: 'Declar' }) as { id: string; roles: number; questions: number; stayClasses: string[] }
  assert.throws(() => call({ names: [{ value: 'red-500', name: 'danger' }] }), /used 1 time: a color used once or twice stays a class/)
  const made = call({ names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [{ value: 'white', text: 'a fill 2 times and text once: one token, or two?' }] })
  assert.deepEqual([made.roles, made.questions, made.stayClasses], [2, 1, ['red-500']])
  const proposal = store.workspace(repo).proposals.find(p => p.id === made.id)!
  const brand = proposal.changes.find(c => c.kind === 'token' && c.id === 'brand')
  assert.equal((brand as { value: { value: { components: number[] } } }).value.value.components.length, 3)
  const code = proposal.changes.filter(c => c.kind === 'code') as { id: string; value: { edits: { line: number; after: string }[] } }[]
  assert.deepEqual(code.map(c => c.id), ['app/globals.css', 'app/page.tsx'])
  assert.match(code[0].value.edits.map(e => e.after).join('\n'), /--brand: oklch\(70\.5% 0\.213 47\.604\);[\s\S]*--color-ink: var\(--ink\);/)
  assert.equal(code[1].value.edits[1].after, '  <h1 className="text-brand hover:bg-brand/90">Hi</h1>')
  assert.throws(() => store.decideProposal(repo, made.id, 'apply'), /Answer the questions first/)
  // The person keeps white as a class: the same change, revised, and Apply writes the tokens, the stylesheet and the classes
  const revised = call({ id: made.id, names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [], keep: ['white'] })
  assert.equal(revised.id, made.id)
  store.decideProposal(repo, made.id, 'apply')
  assert.ok(store.readSystem(repo).system.tokens.ink)
  assert.match(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), /text-ink border-brand/)
  assert.match(readFileSync(join(repo.path, 'app/globals.css'), 'utf8'), /--color-brand: var\(--brand\);/)
})
