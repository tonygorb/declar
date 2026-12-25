// D077 pass 3, end to end with the scripted agent (tests/fixtures/bin/claude): when the move-in change is drafted, Declar's agent
// runs once over Declar's real MCP server and pairs by use with propose_pairs; each pair carries its reason line.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-move-roles-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
mkdirSync(process.env.HOME, { recursive: true })
const store = await import('../server/store.ts')
const merge = await import('../server/merge.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h })
const color = (light: string) => ({ type: 'color', value: hex(light), description: '' })

test('the agent pairs by use once, when the change is drafted', async () => {
  const system = join(root, 'my-system'); mkdirSync(join(system, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', system])
  writeFileSync(join(system, '.declar/system.json'), JSON.stringify({ version: 2, name: 'my-system', description: '', components: {}, guidelines: {},
    tokens: { page: color('#FFFFFF'), ink: color('#111111'), warn: color('#B25E09') } }))
  const path = join(root, 'shop'); mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', path])
  writeFileSync(join(path, 'src/app.css'), ':root {\n  --canvas: #FAFAFA;\n  --text: #222222;\n}\n')
  const app = store.getRepo(path)
  const proposal = merge.draftMoveIn(app, merge.incomingOf({ path: system }), 'my-system', { path: system })
  await merge.runRolePass(app, proposal.id)
  const origin = store.proposalsOf(app).find(p => p.id === proposal.id)!.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
  assert.equal(origin.roles, 'done')
  assert.deepEqual(origin.pairs.map(p => [p.app, p.incoming, p.by, p.reason]), [['canvas', 'page', 'role', 'Both are the background color'], ['text', 'ink', 'role', 'Both are the text color']])
  assert.deepEqual(origin.added, ['warn'])
  const said = store.threads(app).find(t => t.id === origin.thread)!.messages.at(-1)!
  assert.equal(said.text, 'Paired 2 by use.')
  assert.equal(said.log?.[0]?.label, 'Paired by use')
})

test('Use on a pair the code names another way: the agent renames every use, or the pair keeps its name', async () => {
  const system = join(root, 'my-system')
  const path = join(root, 'tw'); mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', path])
  writeFileSync(join(path, 'src/app.css'), ':root {\n  --surface-canvas: #FFFFFF;\n}\n')
  writeFileSync(join(path, 'src/theme.ts'), 'export const bg = "bg-surface-canvas"\nexport const fg = tokens.surface.canvas\n')
  const app = store.getRepo(path)
  const proposal = merge.draftMoveIn(app, merge.incomingOf({ path: system }), 'my-system', { path: system })
  const pair = () => (store.proposalsOf(app).find(p => p.id === proposal.id)!.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>).pairs[0]
  assert.equal(pair().app, 'surface.canvas')
  process.env.FAKE_RENAME_PARTIAL = '1'
  await merge.runRenames(app, proposal.id, ['surface.canvas'])
  assert.equal(pair().pick, 'keep')
  assert.deepEqual(pair().renaming, { failed: 'I couldn’t rename every use of surface.canvas, so it keeps its name.' })
  delete process.env.FAKE_RENAME_PARTIAL
  await merge.runRenames(app, proposal.id, ['surface.canvas'])
  assert.equal(pair().pick, 'use')
  assert.equal(pair().renaming, undefined)
  store.decideProposal(app, proposal.id, 'apply')
  assert.equal(readFileSync(join(path, 'src/theme.ts'), 'utf8'), 'export const bg = "bg-page"\nexport const fg = tokens.page\n')
})
