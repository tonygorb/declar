// Ask Declar to fix something, end to end with the scripted agent (tests/fixtures/bin/claude): the composer runs it over Declar's
// real MCP server; every tool call it makes becomes a line of "see what I did", and its draft is one pending change.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { contrastPairs, ratioText } from '../shared/contrast.ts'
import { applyChanges } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-fix-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { compose } = await import('../server/composer.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

test('a fix request runs the agent, logs each step with what it found, and drafts one change that passes', async () => {
  const path = join(root, 'app'); mkdirSync(path)
  execFileSync('git', ['init', '-q', path])
  const repo = store.getRepo(path)
  // A small system with the design's story values: action.focus follows action.primary, which is too dark on the Dark surfaces
  const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
  const color = (light: string, dark: string, description = '') => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description })
  mkdirSync(join(path, '.declar'))
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'app', description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'surface.quiet': color('#F0EFE9', '#2A302B'),
    'ink.primary': color('#1D211F', '#F2F3EC'), 'action.primary': color('#304EE2', '#3452E2'), 'action.text': color('#2D47BD', '#AEBDFF'),
    'action.focus': { type: 'color', value: '{action.primary}', description: 'Focus follows the primary action color.' }
  } }, null, 2))
  const events: string[] = []
  await compose(repo, { provider: 'claude', text: 'Focus rings are hard to see in dark mode. Fix it.' }, event => { events.push(event.type) }, AbortSignal.timeout(60000))
  const answer = store.threads(repo)[0].messages.at(-1)!
  assert.equal(answer.error, false)
  assert.match(answer.text, /^Focus rings in Dark fall below 3 on \d of \d surfaces\. Pointing action\.focus at [\w.]+ in Dark fixes them; Light is unchanged\.$/)
  assert.ok(answer.seconds! >= 1)
  const labels = answer.log!.map(step => step.label)
  assert.equal(labels[0], 'Searched the system for “focus”')
  assert.deepEqual(answer.log![1], { label: 'Read action.focus', detail: 'points to action.primary' })
  assert.match(labels[2], /^Measured action\.focus: (\d+ of )?\d+ surfaces(,)? (all )?below 3$/)
  assert.equal(answer.log![2].bad, true)
  assert.match(labels[3], /^Tried [\w.]+ on the same \d+$/)
  assert.equal(answer.log![3].bad, false)
  assert.deepEqual(answer.log!.at(-1), { label: 'Drafted 1 change', detail: 'pending' })
  assert.ok(events.includes('step') && events.includes('proposal'))
  // The draft is real: applied, every Dark ring pair reads 3 or more, Light is as it was
  const [proposal] = store.workspace(repo).proposals
  assert.equal(proposal.title, 'Focus ring in dark')
  const system = store.workspace(repo).system
  const next = applyChanges(system, proposal.changes)
  const rings = contrastPairs(next).filter(pair => pair.fg === 'action.focus')
  assert.ok(rings.every(pair => pair.modes.Dark!.pass))
  assert.deepEqual(rings.map(pair => pair.modes.Light!.ratio), contrastPairs(system).filter(pair => pair.fg === 'action.focus').map(pair => pair.modes.Light!.ratio))
  assert.match(proposal.rationale, new RegExp('brings it to ' + ratioText(Math.min(...rings.map(pair => pair.modes.Dark!.ratio)))))
})
