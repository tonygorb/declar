// D096: Import from code reads the version of a system the resolver points at, and says in one line that the other was left
// out. One count on every path: the dialog, the steps, the change and the overview say the same number (Carbon walk).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-resolver-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { scan, startImport, stopImport, comeIn } = await import('../server/adopt.ts')
const { importCounts } = await import('../shared/changes.ts')
after(() => rmSync(root, { recursive: true, force: true }))

function repoOf(name: string, fill: (path: string) => void) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  fill(path)
  return store.getRepo(path)
}
const counted = (summary: string | undefined) => Number(/holds? ([\d,]+) tokens?/.exec(summary ?? '')?.[1].replace(/,/g, ''))

test('Carbon: the resolver is read whole, its themes come in as modes, and next/ is found and left out in one line', () => {
  const repo = repoOf('carbon', path => cpSync(join(import.meta.dirname, 'fixtures', 'carbon-resolver'), path, { recursive: true }))
  const found = scan(repo)
  assert.equal(found.file, 'packages/themes/tokens/themes.resolver.json')
  assert.deepEqual(found.modes, ['white', 'g100'])
  assert.match(found.summary!, / I found another version in packages\/themes\/tokens\/next\/ and left it out: packages\/themes\/tokens\/themes\.resolver\.json points at the one this repo ships\.$/)
  assert.equal(found.files, undefined, 'no theme file is read again on its own')
  const run = startImport(repo)
  const proposal = store.workspace(repo).proposals.find(item => item.id === run.proposal)!
  const ids = new Set(proposal.changes.map(change => change.id))
  // A token only next/ has never comes in; the current version's tokens and palette do
  assert.ok(!ids.has('base'))
  for (const id of ['background', 'text-on-color', 'gray.100', 'white']) assert.ok(ids.has(id), id)
  // background-active reads gray.50 through JSON pointers: a token, nothing kept as written
  const active = proposal.changes.find(change => change.id === 'background-active' && change.kind === 'token')
  assert.ok(active, 'background-active comes in as a token')
  assert.equal(proposal.changes.filter(change => change.kind === 'unread').length, 0)
  // One count: the dialog's sentence, the scan, the step and the change all say it
  const total = importCounts(proposal.changes).total
  assert.equal(found.tokens, total)
  assert.equal(counted(found.summary), total)
  assert.equal(run.steps[0].value, total + ' tokens')
  assert.equal(run.steps[1].text, 'Found 2 themes in themes.resolver.json, each one a mode')
  // The change page's count of new tokens is the same number: every value is a token
  assert.equal(proposal.changes.filter(change => change.kind === 'token' && change.value).length, total)
  assert.match(run.summary, /I found another version in packages\/themes\/tokens\/next\//)
  stopImport(repo)
})

test('One count on the CSS and the several-file paths too: the dialog, the steps and the change agree', () => {
  const css = repoOf('css-only', path => writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; --gap: 8px; }\n'))
  const several = repoOf('several', path => {
    writeFileSync(join(path, 'tokens.json'), JSON.stringify({ brand: { $type: 'color', $value: '#0f6cbd' }, ink: { $type: 'color', $value: '#111111' } }))
    writeFileSync(join(path, 'app.css'), ':root { --brand: #0f6cbd; --extra: #eeeeee; }\n')
  })
  for (const repo of [css, several]) {
    const found = scan(repo)
    const run = startImport(repo)
    const proposal = store.workspace(repo).proposals.find(item => item.id === run.proposal)!
    const total = importCounts(proposal.changes).total
    assert.equal(found.tokens, total, repo.name)
    assert.equal(counted(found.summary), total, repo.name + ': ' + found.summary)
    if (repo === several) {
      assert.match(found.summary!, /^tokens\.json and 1 more file hold /)
      // A stylesheet's row counts its colors, as the design's adopt frame draws it ("Read src/styles.css · 39 colors")
      assert.deepEqual(run.steps.slice(0, 2), [{ text: 'Read tokens.json', value: '2 tokens' }, { text: 'Read app.css', value: '1 color' }])
    }
    stopImport(repo)
  }
  assert.equal(typeof comeIn, 'function')
})

test('Carbon, whole: 556 tokens (244 palette, 312 theme) in the dialog, the steps, the change and the overview, nothing kept as written', async () => {
  const { codeSystem } = await import('../server/adopt.ts')
  const { modesOf } = await import('../shared/system.ts')
  const repo = repoOf('carbon-full', path => cpSync(join(import.meta.dirname, 'fixtures', 'carbon-full'), path, { recursive: true }))
  const found = scan(repo)
  assert.equal(found.tokens, 556)
  assert.equal(counted(found.summary), 556)
  assert.deepEqual(found.modes, ['white', 'g10', 'g90', 'g100'])
  const run = startImport(repo)
  assert.deepEqual(run.steps.map(step => [step.text, step.value]), [['Read packages/themes/tokens/themes.resolver.json', '556 tokens'], ['Found 4 themes in themes.resolver.json, each one a mode', '312 values']])
  const proposal = store.workspace(repo).proposals.find(item => item.id === run.proposal)!
  assert.deepEqual(importCounts(proposal.changes), { tokens: 556, kept: 0, total: 556, modes: 4, components: 0 })
  // The overview counts the system the change makes
  const made = codeSystem(repo)!.system
  assert.equal(Object.keys(made.tokens).length, 556)
  assert.equal(Object.keys(made.unread ?? {}).length, 0)
  assert.deepEqual(modesOf(made), ['white', 'g10', 'g90', 'g100'])
  // The palette is 244 of them; the themes add 312
  const { countTokens } = await import('../shared/tokens-file.ts')
  const palette = JSON.parse(readFileSync(join(repo.path, 'packages', 'colors', 'tokens', 'colors.tokens.json'), 'utf8'))
  assert.equal(countTokens(palette), 244)
  assert.equal(Object.keys(made.tokens).filter(id => Object.hasOwn(palette, id.split('.')[0])).length, 244)
  stopImport(repo)
})
