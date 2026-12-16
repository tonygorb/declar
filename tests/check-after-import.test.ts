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
  assert.equal(checkedLine([contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 4 contrast fails, all in Dark dimmed.')
  const unused = { id: 'unused|Color', kind: 'unused' as const, area: 'Color' as const, title: '', sub: '', tokens: ['a', 'b'] }
  assert.equal(checkedLine([unused, contrast], ['Light', 'Dark', 'Dark dimmed']), 'Checked it: 6 findings, the worst 4 contrast fails, all in Dark dimmed.')
  // The total counts in the same units as the clause, so it never reads smaller than the worst kind (sds re-import: "42 findings,
  // the worst 199 contrast fails")
  const many = Array.from({ length: 3 }, (_, i) => ({ ...contrast, id: 'contrast|' + i }))
  const line = checkedLine([...many, unused], ['Light', 'Dark', 'Dark dimmed'])
  const [total, worst] = [...line.matchAll(/(\d+) /g)].map(m => Number(m[1]))
  assert.ok(total >= worst, line)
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
  assert.deepEqual(said.next?.map(item => item.label), [...(checked.findings.length ? ['See findings'] : []), 'Publish version 1', 'Capture screens'])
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
