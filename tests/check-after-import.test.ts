// D100: every applied import ends with a Check of the new version, in the import's own reply
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-check-after-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { startImport, stopImport } = await import('../server/adopt.ts')
const { checkAfterImport, noteDecision, lastCheck } = await import('../server/check.ts')
const { checkedLine } = await import('../shared/check-run.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('The line names the worst finding in one clause, or says there is nothing to fix', () => {
  const pair = (mode: string) => ({ fg: 'fg.muted', bg: 'bg', mode, ratio: 3.1, needs: 4.5 })
  const contrast = { id: 'contrast|fg.muted', kind: 'contrast' as const, area: 'Contrast' as const, title: '', sub: '', pairs: [pair('Dark dimmed'), pair('Dark dimmed'), pair('Dark dimmed'), pair('Dark dimmed')] }
  // Every "Checked it" line counts findings, as Check does (16 Dec 22:28; design's D100 one-kind words): one finding with 4 pairs
  assert.equal(checkedLine([contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 1 contrast finding in Dark dimmed.')
  assert.equal(checkedLine([contrast, { ...contrast, id: 'contrast|b' }, { ...contrast, id: 'contrast|c' }], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 3 contrast findings, all in Dark dimmed.')
  // Not all in one mode, or a system with one mode: no mode part
  assert.equal(checkedLine([contrast, { ...contrast, id: 'contrast|d', pairs: [pair('Light')] }], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 2 contrast findings.')
  assert.equal(checkedLine([contrast], ['Dark dimmed']), 'Checked it: 1 contrast finding.')
  // Other kinds read the same way, in Check's kind words (505ae46)
  const dup = (i: number) => ({ id: 'dup|' + i, kind: 'duplicate' as const, area: 'Color' as const, title: '', sub: '' })
  assert.equal(checkedLine(Array.from({ length: 10 }, (_, i) => dup(i))), 'Checked it: 10 duplicate findings.')
  assert.equal(checkedLine([{ id: 'hc', kind: 'hard-coded' as const, area: 'Color' as const, title: '', sub: '', places: [{}, {}] } as never]), 'Checked it: 1 hard-coded finding.')
  assert.equal(checkedLine([{ id: 'ts', kind: 'type-scale' as const, area: 'Typography' as const, title: '', sub: '' } as never]), 'Checked it: 1 type scale finding.')
  const unused = { id: 'unused|Color', kind: 'unused' as const, area: 'Color' as const, title: '', sub: '', tokens: ['a', 'b'] }
  assert.equal(checkedLine([unused, contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 2 findings: 1 contrast, 1 unused.')
  // Several kinds (design, 16 Dec 18:42): counts of findings, most first, 3 named then the rest; the total is Check's count
  const f = (kind: string, i: number) => ({ id: kind + i, kind, area: 'Color', title: '', sub: '', tokens: ['x', 'y'], places: [{}, {}, {}] }) as never
  const many = [contrast, contrast, ...[0, 1, 2].map(i => f('hard-coded', i)), ...[0, 1, 2, 3].map(i => f('duplicate', i)), f('unused', 0), f('type-scale', 0)]
  const line = checkedLine(many, ['Light', 'Dark', 'Dark dimmed'])
  assert.equal(line, 'Checked it: 11 findings: 4 duplicate, 3 hard-coded, 2 contrast, 2 more.')
  assert.equal(Number(/(\d+) findings/.exec(line)![1]), many.length)
  // Kinds read as words, not ids (design 16 Dec 19:10)
  assert.equal(checkedLine([f('type-scale', 0), f('missing-source', 0), f('missing-source', 1), f('hard-coded', 0)]), 'Checked it: 4 findings: 2 missing source, 1 hard-coded, 1 type scale.')
  assert.equal(checkedLine([]), 'Checked it: nothing to fix.')
})

test('Applying an import from code runs Check and ends the import’s reply with the line, See findings and Publish', () => {
  const path = join(root, 'app')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; --ink-faint: #cccccc; }\n.a { color: var(--ink); background: var(--page); }\n.b { color: var(--ink-faint); background: var(--page); }\n')
  const repo = store.getRepo(path)
  const run = startImport(repo)
  stopImport(repo)
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  checkAfterImport(repo, run.proposal!)
  const checked = lastCheck(repo)!
  const said = store.threads(repo).find(thread => thread.id === run.thread)!.messages.at(-1)!
  assert.ok(said.text.endsWith('\n\n' + checkedLine(checked.findings, checked.modes)), said.text)
  // The screens question was still open, so Apply closed it and offers Capture screens
  assert.deepEqual(said.next?.map(item => item.label), [...(checked.findings.length ? ['See findings'] : []), 'Publish version 1', 'Capture screens', 'Use it in Claude Code'])
})

test('Applied while the screens question is open: Apply closes it, and the summary comes in ahead of Apply’s reply', async () => {
  const { importRun } = await import('../server/adopt.ts')
  const path = join(root, 'asking')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'asking' }))
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; }\n')
  const repo = store.getRepo(path)
  const run = startImport(repo)
  assert.equal(run.status, 'asking')
  store.decideProposal(repo, run.proposal!, 'apply')
  noteDecision(repo, run.proposal!, 'apply')
  checkAfterImport(repo, run.proposal!)
  assert.equal(importRun(repo)!.status, 'done')
  const messages = store.threads(repo).find(thread => thread.id === run.thread)!.messages
  assert.deepEqual(messages.map(m => m.role), ['user', 'assistant', 'assistant'])
  assert.deepEqual(messages[1].proposals, [run.proposal])
  assert.match(messages[2].text, /^Applied, as version 1\.[\s\S]*\n\nChecked it: /)
})
