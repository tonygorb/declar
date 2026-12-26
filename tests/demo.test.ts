// The browser demo's server (D085, D150, src/demo): what the app reads about Declar Starter answers in the browser, and its two
// examples play there with no agent, and every other route that would change something opens "This runs on your Mac".
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const store = new Map<string, string>()
let opened = 0
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  location: { origin: 'http://demo.test' },
  dispatchEvent: () => { opened++; return true }
})
const { demoRequest, demoStream } = await import('../src/demo/api.ts')
const { MacOnly } = await import('../src/demo/mac.ts')
const { demoNext, libraryOpening, opening, previewLine } = await import('../src/demo/script.ts')
const { startOver } = await import('../src/demo/store.ts')
import { libraryIndex, librarySystem, type LibraryEntry } from '../server/library.ts'
import { previewRoles } from '../src/app/preview-roles.ts'
import { yours } from '../shared/platform.ts'
import { starterSystem } from '../shared/starter.ts'
import { defaultProfile, type ComposerEvent, type Profile, type Thread, type Workspace } from '../shared/workspace.ts'

const ws = '/api/workspace/example'

test('the demo opens on Declar Starter with no change, no conversation and no Check run, and Declar’s line offers the two examples', () => {
  const workspace = demoRequest(ws) as Workspace
  assert.deepEqual(workspace.system, starterSystem)
  assert.deepEqual(workspace.proposals, [])
  assert.deepEqual(demoRequest(ws + '/threads'), [])
  assert.equal(demoRequest(ws + '/check'), null)
  assert.equal((demoRequest('/api/boot') as { onboarded: boolean }).onboarded, true)
  assert.deepEqual(opening.next, demoNext)
  assert.deepEqual(demoNext.map(step => step.label), ['Make the buttons blue', 'Try a serif font'])
})

test('reading a page never opens the dialog', () => {
  opened = 0
  for (const path of ['/api/boot', '/api/projects', '/api/repos', '/api/library', '/api/runs', '/api/agents', '/api/connections', ws, ws + '/threads', ws + '/check', ws + '/code'])
    assert.doesNotThrow(() => demoRequest(path), path)
  assert.equal(opened, 0)
})

test('the Library shows the systems the app ships, and each opens read-only with the tokens it counts', async () => {
  const list = demoRequest('/api/library') as (LibraryEntry & { workspace: string })[]
  assert.deepEqual(list.map(entry => entry.id), libraryIndex().map(entry => entry.id))
  const real = globalThis.fetch
  globalThis.fetch = (async (url: URL) => new Response(readFileSync(url))) as unknown as typeof fetch
  try {
    opened = 0
    for (const entry of list) {
      const path = '/api/workspace/' + entry.workspace, workspace = await (demoRequest(path) as Promise<Workspace>)
      assert.deepEqual(workspace.system, librarySystem(entry.id).system, entry.id)
      assert.equal(workspace.library, entry.id)
      for (const read of ['threads', 'check', 'code', 'import']) assert.doesNotThrow(() => demoRequest(path + '/' + read), read)
      assert.equal(opened, 0)
      assert.throws(() => demoRequest(path + '/library', { id: entry.id }), MacOnly)
      opened = 0
    }
  } finally { globalThis.fetch = real }
  assert.equal(libraryOpening({ name: 'Tailwind CSS', org: 'Tailwind Labs' }).text, 'This is Tailwind Labs’ Tailwind CSS, read-only. Open any page to look around. To duplicate it, run Declar on ' + yours + '.')
})

test('every other route that changes something opens “This runs on your Mac”, and the example stays as it was', async () => {
  const before = JSON.stringify(demoRequest(ws))
  const files = ['src/api.ts', ...readdirSync('src/app').filter(f => /\.tsx?$/.test(f)).map(f => 'src/app/' + f)]
  const actions = new Set<string>()
  for (const file of files) for (const m of readFileSync(file, 'utf8').matchAll(/scope\((?:repo|id)\) \+ '\/([a-z-]+)/g)) actions.add(m[1])
  for (const name of ['draft', 'decision', 'own-edit', 'import', 'undo', 'revert', 'check-fix', 'check-fix-all', 'publish', 'move-in', 'import-start', 'figma']) assert.ok(actions.has(name), name + ' is still a route')
  // An example's own buttons: they answer here, about changes the example made
  const played = ['decision', 'undo', 'revert', 'stop']
  for (const action of actions) if (!played.includes(action)) {
    opened = 0
    assert.throws(() => demoRequest(ws + '/' + action, {}), MacOnly, action)
    assert.equal(opened, 1, action)
  }
  for (const path of ['/api/choose-folder', '/api/workspace/open', '/api/folder', '/api/blank', '/api/github/clone', '/api/tokens-read', '/api/sign-in', '/api/trash', '/api/agents/connect'])
    assert.throws(() => demoRequest(path, {}), MacOnly, path)
  // Any message but the written one
  await assert.rejects(demoStream(ws + '/compose', { text: 'Make the buttons green' }, () => undefined), MacOnly)
  await assert.rejects(demoStream(ws + '/check', { thread: true }, () => undefined), MacOnly)
  await assert.rejects(demoStream('/api/workspace/library-primer/check', {}, () => undefined), MacOnly)
  assert.equal(JSON.stringify(demoRequest(ws)), before)
})

test('light and dark is kept; a name, a photo or an agent is not', () => {
  store.clear()
  assert.equal((demoRequest('/api/profile', { ...defaultProfile, theme: 'dark' }) as Profile).theme, 'dark')
  assert.equal((demoRequest('/api/boot') as { profile: Profile }).profile.theme, 'dark')
  assert.throws(() => demoRequest('/api/profile', { ...defaultProfile, theme: 'dark', name: 'Maya' }), MacOnly)
  assert.throws(() => demoRequest('/api/profile', { ...defaultProfile, provider: 'codex' }), MacOnly)
  assert.deepEqual([...store], [['declar-profile', '{"theme":"dark"}']])
})

test('what the first demo kept in a visitor’s browser goes: their changes, and the name on their profile', () => {
  store.clear(); store.set('declar-demo-v1', '{"workspace":{}}'); store.set('declar-profile', JSON.stringify({ ...defaultProfile, name: 'Maya', theme: 'dark' }))
  const { profile } = demoRequest('/api/boot') as { profile: Profile }
  assert.equal(store.has('declar-demo-v1'), false)
  assert.deepEqual(profile, { ...defaultProfile, theme: 'dark' })
})

const ask = async (text: string) => {
  const events: ComposerEvent[] = []
  await demoStream<ComposerEvent>(ws + '/compose', { text, provider: 'claude' }, event => events.push(event))
  return events.flatMap(event => event.type === 'proposal' ? [event.id] : [])[0]
}
const blue = () => ask('Make the buttons blue'), serif = () => ask('Try a serif font')
const token = (id: string) => (demoRequest(ws) as Workspace).system.tokens[id]

test('Make the buttons blue drafts one change, Apply makes it, and a reload starts over; nothing is stored', async () => {
  store.clear(); startOver(); opened = 0
  const real = globalThis.fetch
  globalThis.fetch = (() => { throw new Error('the demo asked a server') }) as unknown as typeof fetch
  try {
    const id = await blue()
    assert.equal(token('primary.fill').value, '{gray.1000}')
    const { proposals } = demoRequest(ws) as Workspace
    assert.deepEqual(proposals.map(p => [p.id, p.status, p.changes.length]), [[id, 'pending', 5]])
    assert.equal(await blue(), id)
    demoRequest(ws + '/decision', { id, decision: 'apply' })
    assert.equal(token('primary.fill').value, '{blue.600}')
    assert.equal(token('primary.fill').modes?.Dark, '{blue.600}')
    const last = (demoRequest(ws + '/threads') as Thread[])[0].messages.at(-1)
    assert.deepEqual(last?.next?.map(step => step.label), ['Try a serif font'])
    assert.match(last!.text, /^Done\. Buttons, switches and the chart are blue now\./)
    assert.equal(await blue(), undefined)
    // The second example, one token; with both kept, the way to use it on your own app
    const font = await serif()
    demoRequest(ws + '/decision', { id: font, decision: 'apply' })
    assert.deepEqual(token('sans').value, ['Georgia', 'ui-serif', 'serif'])
    assert.deepEqual((demoRequest(ws + '/threads') as Thread[])[0].messages.at(-1)?.next?.map(step => step.action), ['mac'])
    assert.equal(previewLine((demoRequest(ws) as Workspace).proposals), 'Every text is in a serif font now, on every card.')
    startOver()
    assert.deepEqual((demoRequest(ws) as Workspace).system, starterSystem)
    assert.deepEqual(demoRequest(ws + '/threads'), [])
    assert.equal(opened, 0); assert.equal(store.size, 0)
  } finally { globalThis.fetch = real }
})

test('each example shows on the screens: Preview reads the button’s color and the font from the example’s own tokens', () => {
  startOver()
  const { colors, font } = previewRoles(starterSystem)
  assert.equal(colors.primary, 'primary.fill'); assert.equal(font, 'sans')
})
