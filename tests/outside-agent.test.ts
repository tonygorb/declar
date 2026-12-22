import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { z } from 'zod'
import { proposalInput } from '../shared/system.ts'

// What an outside agent (Claude Code, Codex) reads and gets back, found by running both on a real repo
const root = mkdtempSync(join(tmpdir(), 'declar-outside-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { outsideInstructions, outsideText, outsideTools, systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const made = store.getRepo(path)
  store.initSystem(made, { mode: 'starter' })
  return made
}
const agent = { author: 'Codex', origin: { kind: 'agent' as const, agent: 'Codex', calls: [] } }
const draft = (id: string) => ({ title: 'Add ' + id, rationale: 'Asked for.', changes: [{ kind: 'guideline', id, value: { name: id, body: 'A rule.' } }] })

test('the first 512 characters say when to use Declar, how to change it and what never to edit; rules stop whole before 4,096', () => {
  const first = outsideInstructions.slice(0, 512)
  for (const word of ['touches UI', 'search_system', 'propose_change', 'Never hand-edit']) assert.ok(first.includes(word), word)
  const a = repo('rules')
  assert.ok(outsideText(a).startsWith(outsideInstructions))
  for (let i = 0; i < 9; i++) {
    const id = 'long-' + i
    const made = store.draftProposal(a, { title: id, rationale: 'Long.', changes: [{ kind: 'guideline', id, value: { name: id, body: 'Keep it calm. '.repeat(60) + 'END' } }] }, 'Test')
    store.decideProposal(a, made.id, 'apply')
  }
  const text = outsideText(a)
  assert.ok(text.length <= 4096, String(text.length))
  assert.match(text, /More rules: search_system with kind guideline\.$/)
  for (const line of text.split('\n').filter(line => line.includes('Keep it calm.'))) assert.ok(line.endsWith('END'), 'no rule is cut in half')
})

test('every tool description fits what Claude Code keeps when it loads tools at the start', () => {
  for (const tool of outsideTools) assert.ok(tool.description.length <= 4096, tool.name)
})

test('a draft says where to review it, its repo joins the list, and the agent sees what was decided', () => {
  const a = repo('draft')
  const closed = systemTool(a, 'propose_change', draft('one'), agent) as { id: string; review: string }
  assert.match(closed.review, /isn’t open/)
  assert.equal(store.getSettings().recent.length, 0, 'before the first run is over, nothing joins the list')
  store.noteOpen('http://127.0.0.1:4321')
  store.setOnboarded()
  const open = systemTool(a, 'propose_change', draft('two'), agent) as { id: string; review: string }
  assert.equal(open.review, 'http://127.0.0.1:4321/#/p/' + a.id + '/changes/all/' + open.id)
  assert.deepEqual(store.getSettings().recent.map(item => item.id), [a.id])
  const own = systemTool(a, 'propose_change', draft('three'), { author: 'Declar' }) as { review?: string }
  assert.equal(own.review, undefined, 'Declar’s own conversation shows the change itself')
  // Every reply with a link lists the repo first: a revised draft in a repo Declar never opened led to a page that couldn't open
  const b = repo('revised')
  const first = store.draftProposal(b, draft('four'), 'Codex')
  const revised = systemTool(b, 'revise_change', { id: first.id, ...draft('five') }, agent) as { review: string }
  assert.match(revised.review, new RegExp(b.id + '/changes/all/' + first.id + '$'))
  assert.deepEqual(store.getSettings().recent.map(item => item.id), [a.id, b.id])
  store.decideProposal(a, open.id, 'apply')
  store.decideProposal(a, closed.id, 'reject')
  const listed = systemTool(a, 'list_changes', {}, agent) as { decided: { id: string; status: string }[] }
  assert.deepEqual(Object.fromEntries(listed.decided.map(item => [item.id, item.status])), { [open.id]: 'applied', [closed.id]: 'rejected' })
})

test('search says when there are more than it returns', () => {
  const a = repo('search')
  const all = systemTool(a, 'search_system', { query: '', kind: 'token' }, agent) as { matches: unknown[]; total?: number; more?: string }
  assert.equal(all.matches.length, 30)
  assert.ok(all.total! > 30 && all.more)
  const few = systemTool(a, 'search_system', { query: 'button', kind: 'component' }, agent) as { total?: number }
  assert.equal(few.total, undefined)
})

test('a component that is classes in a stylesheet has no import, and its styles are its example’s classes', () => {
  const a = repo('classes')
  writeFileSync(join(a.path, 'ui.css'), '.btn { color: red }\n.btn.primary { color: blue }\n.other { color: green }\n')
  execFileSync('git', ['add', '.'], { cwd: a.path })
  const made = store.draftProposal(a, { title: 'Pill', rationale: 'Real.', changes: [{ kind: 'component', id: 'pill', value: { name: 'Pill', description: 'A pill.', source: 'ui.css', example: '<button className="btn primary">Go</button>', story: '' } }] }, 'Test')
  store.decideProposal(a, made.id, 'apply')
  const found = systemTool(a, 'search_system', { query: 'pill', kind: 'component' }, agent) as { matches: Record<string, unknown>[] }
  const pill = found.matches.find(item => item.id === 'pill')
  assert.ok(pill && !('import' in pill))
  const styles = systemTool(a, 'read_styles', { id: 'pill' }, agent) as { classes: string[] }
  assert.deepEqual([...styles.classes].sort(), ['btn', 'primary'])
})

test('no tool describes a list with a list of item schemas: Codex drops such a tool, and it lost propose_change and revise_change', () => {
  for (const tool of outsideTools) for (const target of ['draft-7', 'draft-2020-12'] as const) {
    const lists = JSON.stringify(z.toJSONSchema(tool.input, { target, io: 'input' })).match(/"items":\[/g)
    assert.equal(lists, null, tool.name + ' ' + target)
  }
  // The values are still checked one by one
  const curve = (value: unknown) => proposalInput.safeParse({ title: 'Curve', rationale: 'Asked.', changes: [{ kind: 'token', id: 'ease', value: { type: 'cubicBezier', value } }] }).success
  assert.ok(curve([0.2, 0, 0, 1]))
  assert.ok(!curve([2, 0, 0, 1]) && !curve([0.2, 0, 0]))
})
