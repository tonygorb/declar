// D137, decided overnight 22 Dec: while the import waits for review, Declar's agent reads the app as it would be once applied, and
// drafts nothing on it (test round 9: ten testers asked a question first and were told to apply)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-before-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts'), { adopt } = await import('../server/adopt.ts'), { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('the tools read the waiting import; a drafting tool says to apply first; nothing is written', () => {
  const path = join(root, 'app')
  mkdirSync(join(path, 'app'), { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'app/globals.css'), ':root {\n  --primary: #112233;\n  --muted: #dddddd;\n}\n')
  const repo = store.getRepo(path), waiting = adopt(repo, 'Declar')
  const context = { author: 'Declar', pending: waiting.id }
  const found = systemTool(repo, 'search_system', { query: 'primary' }, context) as { matches: { id: string }[] }
  assert.deepEqual(found.matches.map(match => match.id), ['primary'])
  assert.ok((systemTool(repo, 'run_check', {}, context) as { total: number }).total >= 0)
  assert.throws(() => systemTool(repo, 'propose_change', { title: 'T', rationale: 'R', changes: [] }, context), /waiting for the person’s review/)
  assert.equal(store.proposalsOf(repo).length, 1)
  assert.ok(!existsSync(join(path, '.declar/system.json')))
})
