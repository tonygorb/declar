import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-ask-facts-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { askFacts } = await import('../server/composer.ts')
after(() => rmSync(root, { recursive: true, force: true }))

// Agent evals 21 Dec: a site named in chat got a look from memory with no pointer to Start from references, and "less orange"
// recolored the charts without reading the orange classes. Declar now reads both for the ask and hands them over as data.
test('an ask names its sites, and a color ask gets the colors the code writes as classes', () => {
  const path = join(root, 'app')
  mkdirSync(join(path, 'app'), { recursive: true }); mkdirSync(join(path, 'node_modules', 'tailwindcss'), { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'node_modules', 'tailwindcss', 'theme.css'), '@theme {\n  --color-orange-500: oklch(70.5% 0.213 47.604);\n}\n')
  writeFileSync(join(path, 'app', 'globals.css'), ':root {\n  --primary: 0 0% 9%;\n}\n')
  writeFileSync(join(path, 'app', 'page.tsx'), ['a', 'b', 'c', 'd'].map(name => `export const ${name} = <p className="text-orange-500">Hi</p>`).join('\n') + '\n')
  const repo = store.getRepo(path)
  const sites = askFacts(repo, 'Make it look like https://stripe.com and linear.app')
  assert.match(sites[0], /stripe\.com, linear\.app/)
  assert.match(sites[0], /Start from references/)
  const colors = askFacts(repo, 'Make it less orange').join('\n')
  assert.match(colors, /orange-500 4×/)
  assert.match(colors, /Make tokens from them/)
  assert.deepEqual(askFacts(repo, 'What is the radius?'), [])
})

// Agent eval in-code: a pending draft was called applied. The ask about it gets its state as data.
test('an ask about a change gets the drafts that wait, as not applied', () => {
  const path = join(root, 'pending')
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  store.draftProposal(repo, { title: 'Calmer primary', rationale: 'Asked.', changes: [{ kind: 'token', id: 'space.1', value: { type: 'dimension', value: { value: 5, unit: 'px' } } }] }, 'Declar')
  assert.match(askFacts(repo, 'Is this change in my code now?').join('\n'), /Not applied yet \(data\): “Calmer primary” waits/)
  assert.deepEqual(askFacts(repo, 'What is the radius?'), [])
})

// Agent eval empty-look: a described look in an empty project got "Make tokens from them first" and no draft. Eval warmer: a
// near-gray primary stayed a near-gray. Both now come as data.
test('a described look in an empty project is drafted first, and a mood names a near-gray primary', () => {
  const path = join(root, 'empty')
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  const empty = askFacts(repo, 'Make it calm and rounded.', true).join('\n')
  assert.match(empty, /no tokens yet/)
  assert.doesNotMatch(empty, /turns them into tokens first/)
  store.initSystem(repo, { mode: 'starter' })
  store.draftProposal(repo, { title: 'Gray primary', rationale: 'Test.', changes: [{ kind: 'token', id: 'primary', value: { type: 'color', value: { colorSpace: 'srgb', components: [0.1, 0.1, 0.1], hex: '#1a1a1a' } } }] }, 'Declar')
  const id = store.proposalsOf(repo)[0].id
  store.decideProposal(repo, id, 'apply')
  assert.match(askFacts(repo, 'Make it warmer.').join('\n'), /primary today \(data\): oklch\(\S+ 0\.0\d\d \S+\), a near-gray/)
  assert.doesNotMatch(askFacts(repo, 'Make it warmer.', true).join('\n'), /no tokens yet/)
})
