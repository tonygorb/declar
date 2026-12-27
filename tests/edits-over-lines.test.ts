// An agent's edit can cover several lines of the stylesheet (propose_change says so). Declar adds the lines its tokens are on, and both
// on one line made Apply refuse a change nobody had touched: "changed since this was drafted"
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-edits-over-lines-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
const { oneLineEach } = await import('../shared/css-writeback.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const color = (h: string) => ({ type: 'color', value: { colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h }, description: '' })
const css = ':root {\n  --accent: #7c3aed;\n  --accent-hover: #6d28d9;\n  --accent-muted: #ede9fe;\n  --radius: 4px;\n}\n'
let n = 0
function app() {
  const path = join(root, 'app' + n++)
  mkdirSync(join(path, '.declar'), { recursive: true })
  writeFileSync(join(path, 'app.css'), css)
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'App', description: '', tokens: { accent: color('#7c3aed'), 'accent-hover': color('#6d28d9'), 'accent-muted': color('#ede9fe') }, components: {}, guidelines: {} }))
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
  return store.getRepo(path)
}
type Repo = ReturnType<typeof app>
type Edit = { line: number; before: string; after: string }
const read = (repo: Repo) => readFileSync(join(repo.path, 'app.css'), 'utf8')
const lines = (from: number, to: number) => css.split('\n').slice(from - 1, to).join('\n')
const black = { accent: '#171717', 'accent-hover': '#404040', 'accent-muted': '#e5e5e5' }
const propose = (repo: Repo, tokens: Record<string, string>, edits: Edit[], more: object = {}) => (systemTool(repo, 'propose_change', { title: 'Black accent', rationale: 'You asked for black.', changes: [
  ...Object.entries(tokens).map(([id, h]) => ({ kind: 'token', id, value: color(h) })), ...(edits.length ? [{ kind: 'code', id: 'app.css', value: { edits } }] : [])] }, { author: 'Claude Code', ...more }) as { id: string }).id
const applied = (repo: Repo, id: string) => { store.decideProposal(repo, id, 'apply'); return read(repo) }

test('One edit over three lines whose tokens change too applies, with the line it adds, and Revert gives the file back', () => {
  const repo = app()
  const id = propose(repo, black, [{ line: 2, before: lines(2, 4), after: '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #e5e5e5;\n  --accent-text: #ffffff;' }])
  assert.equal(applied(repo, id), css.replace(lines(2, 4), '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #e5e5e5;\n  --accent-text: #ffffff;'))
  store.decideProposal(repo, store.draftRevert(repo, id, 'Declar').id, 'apply')
  assert.equal(read(repo), css)
})

test('A line the agent’s edit only passes over still gets its token’s new value', () => {
  const repo = app()
  const id = propose(repo, black, [{ line: 2, before: lines(2, 4), after: '  --accent: #171717;\n  --accent-text: #ffffff;\n  --accent-hover: #6d28d9;\n  --accent-muted: #ede9fe;' }])
  assert.equal(applied(repo, id), css.replace(lines(2, 4), '  --accent: #171717;\n  --accent-text: #ffffff;\n  --accent-hover: #404040;\n  --accent-muted: #e5e5e5;'))
})

test('An edit that takes a line out applies as the agent wrote it', () => {
  const repo = app()
  const id = propose(repo, { accent: '#171717', 'accent-hover': '#404040' }, [{ line: 2, before: lines(2, 5), after: '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #ede9fe;' }])
  assert.equal(applied(repo, id), css.replace(lines(2, 5), '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #ede9fe;'))
})

test('A follow-up on one line of an edit over several applies, and wins on that line', () => {
  const repo = app()
  const id = propose(repo, black, [{ line: 2, before: lines(2, 4), after: '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #e5e5e5;' }])
  store.foldIntoDraft(repo, id, propose(repo, { 'accent-hover': '#1f883d' }, []), false, true)
  assert.equal(applied(repo, id), css.replace(lines(2, 4), '  --accent: #171717;\n  --accent-hover: #1f883d;\n  --accent-muted: #e5e5e5;'))
})

test('Two edits on one line go back to the agent, not to the person at Apply', () => {
  const repo = app()
  assert.throws(() => propose(repo, {}, [{ line: 2, before: lines(2, 4), after: '  --accent: red;' }, { line: 3, before: lines(3, 3), after: '  --accent-hover: blue;' }]), /app\.css line 3 is in two of your edits/)
  assert.equal(store.proposalsOf(repo).length, 0)
})

test('A line someone did change since is still refused, and nothing is written', () => {
  const repo = app()
  const id = propose(repo, black, [{ line: 2, before: lines(2, 4), after: '  --accent: #171717;\n  --accent-hover: #404040;\n  --accent-muted: #e5e5e5;' }])
  const theirs = css.replace('#6d28d9', '#00ff00')
  writeFileSync(join(repo.path, 'app.css'), theirs)
  assert.throws(() => store.decideProposal(repo, id, 'apply'), /app\.css line 2 changed since this was drafted/)
  assert.equal(read(repo), theirs)
  assert.equal(store.proposalsOf(repo)[0].status, 'pending')
})

test('One edit per line: the same text comes out, and what can’t be told apart stays whole', () => {
  const put = (text: string, edits: Edit[]) => { const all = text.split('\n'); for (const e of [...edits].sort((a, b) => b.line - a.line)) all.splice(e.line - 1, e.before.split('\n').length, ...e.after.split('\n')); return all.join('\n') }
  const before = lines(2, 4)
  for (const now of ['  --new: 1px;\n' + before, before + '\n  --new: 1px;', '  --accent: red;\n\n' + lines(3, 4), '  --accent: red;', '  --accent-muted: a;\n  --accent: b;\n  --accent-hover: c;', ''])
    assert.equal(put(css, oneLineEach([{ line: 2, before, after: now }])), put(css, [{ line: 2, before, after: now }]))
  assert.deepEqual(oneLineEach([{ line: 2, before, after: before.replace('#6d28d9', 'red') }]), [{ line: 3, before: lines(3, 3), after: '  --accent-hover: red;' }])
})
