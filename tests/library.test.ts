import assert from 'node:assert/strict'
import * as model from '../src/app/model.ts'
import { keptIn, sameText, settingLine, tokensIn, variesBy } from '../src/app/model.ts'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-library-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const library = await import('../server/library.ts')
const { serve } = await import('../server/http.ts')
const { modesOf, validateSystem } = await import('../shared/system.ts')

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  git(path, 'init', '-b', 'main')
  return store.getRepo(path)
}
after(() => rmSync(root, { recursive: true, force: true }))

test('every Library system is a valid DTCG system, with real counts and a sane size', () => {
  const index = library.libraryIndex()
  assert.ok(index.length >= 2)
  for (const entry of index) {
    const { system } = library.librarySystem(entry.id)
    assert.equal(validateSystem(system).name, entry.name)
    // Kept-as-written values count as tokens: they are rows in Tokens too (D072)
    assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, entry.counts.tokens)
    assert.equal(modesOf(system).length, entry.modes.length)
    assert.ok(entry.license && entry.package && entry.source.startsWith('https://'), 'each system names its package, license and source')
    assert.match(entry.mark.hex, /^#[0-9A-F]{6}$/)
    assert.ok(statSync(join(import.meta.dirname, '..', 'library', entry.id + '.json.gz')).size < 200_000, entry.id + ' ships under 200 KB')
  }
  const primer = library.librarySystem('primer').system
  assert.equal(modesOf(primer).length, 14)
  assert.equal(primer.tokens['bgColor.default'].type, 'color')
  assert.equal(primer.tokens['borderRadius.default'].value, '{borderRadius.medium}', 'aliases stay aliases')
})

test('keeping Light and Dark only drops the other themes and stays valid', () => {
  const trimmed = library.keepDefaultThemes(library.librarySystem('primer').system)
  assert.deepEqual(modesOf(trimmed), ['Light', 'Dark'])
  for (const token of Object.values(trimmed.tokens)) assert.ok(Object.keys(token.modes ?? {}).every(mode => mode === 'Dark'))
  assert.equal(library.keepDefaultThemes(library.librarySystem('tailwind').system).name, 'Tailwind CSS')
})

test('Duplicate makes one pending change with one question, and cannot be applied before it is answered', () => {
  const target = repo('target')
  const { proposal, thread } = library.duplicateLibrary(target, 'primer', 'claude', 'Tester')
  const all = store.workspace(target).proposals
  assert.equal(all.length, 1)
  assert.equal(all[0].status, 'pending')
  assert.equal(all[0].origin?.kind, 'library')
  assert.equal(all[0].changes[0].kind, 'modes')
  assert.equal(thread.messages[1].question?.options.length, 2)
  // sc-library-proposal's steps: everything that isn't a color as one count, numbers with separators
  const entry = library.libraryEntry('primer')
  assert.deepEqual(thread.messages[1].steps?.slice(1).map(step => step.label + ' · ' + step.detail), [
    'Read type, size, shadows and motion · ' + (entry.counts.tokens - entry.counts.color).toLocaleString('en-US') + ' values',
    'Followed aliases · ' + entry.aliases.toLocaleString('en-US') + ' kept as aliases'])
  assert.match(thread.messages[1].steps![2].detail!, /^\d{1,3}(,\d{3})+ kept/)
  assert.match(thread.messages[1].question!.text, /14 themes/)
  assert.throws(() => store.decideProposal(target, proposal.id, 'apply'), /Answer the question first/)
  library.answerLibrary(target, proposal.id, 'default')
  const answered = store.workspace(target).proposals[0]
  assert.equal(answered.origin?.kind === 'library' && answered.origin.themes, 'default')
  assert.deepEqual(answered.changes[0].kind === 'modes' && answered.changes[0].value, ['Light', 'Dark'])
  const applied = store.decideProposal(target, proposal.id, 'apply')
  library.afterApply(target, proposal.id, undefined)
  assert.equal(applied.initialized, true)
  assert.deepEqual(modesOf(applied.system), ['Light', 'Dark'])
  assert.ok(Object.keys(applied.system.tokens).length > 800)
  const saved = JSON.parse(readFileSync(join(target.path, '.declar/system.json'), 'utf8'))
  assert.equal(saved.modes.length, 2)
  const messages = store.threads(target)[0].messages
  assert.equal(messages.at(-3)?.question?.answer, 'default')
  assert.equal(messages.at(-2)?.text, 'Light and Dark only')
  assert.match(messages.at(-1)!.text, /Applied, with Light and Dark\. target has its first version: 1,488 tokens from Primer/)
})

test('a system with one theme asks nothing and applies at once', () => {
  const target = repo('plain')
  const { proposal } = library.duplicateLibrary(target, 'tailwind', 'claude', 'Tester')
  assert.equal(store.threads(target)[0].messages[1].question, undefined)
  assert.equal(store.decideProposal(target, proposal.id, 'apply').initialized, true)
})

test('a Library system opens as a read-only workspace over HTTP', async () => {
  const current = repo('host')
  const app = await serve(current, 0, false)
  try {
    const index = await fetch(app.url + '/api/library').then(r => r.json())
    const primer = index.find((item: { id: string }) => item.id === 'primer')
    const opened = await fetch(app.url + '/api/workspace/' + primer.workspace).then(r => r.json())
    assert.equal(opened.library, 'primer')
    assert.equal(opened.initialized, true)
    assert.equal(opened.system.name, 'Primer')
    const threads = await fetch(app.url + '/api/workspace/' + primer.workspace + '/threads').then(r => r.json())
    assert.match(threads[0].messages[0].text, /read-only/)
    const change = await fetch(app.url + '/api/workspace/' + primer.workspace + '/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(change.status, 403)
    assert.throws(() => library.libraryRepo('0'.repeat(24)) ?? (() => { throw new Error('not a library') })(), /not a library/)
  } finally { app.close() }
})

test('Duplicate onto a project that already has tokens opens the move-in change page (D077)', async () => {
  const current = repo('styled')
  mkdirSync(join(current.path, 'src'))
  const { writeFileSync } = await import('node:fs')
  writeFileSync(join(current.path, 'src', 'app.css'), ':root {\n  --brand: #304EE2;\n}\n')
  const app = await serve(current, 0, false)
  try {
    const made = await fetch(app.url + '/api/workspace/' + current.id + '/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'primer' }) }).then(r => r.json())
    assert.equal(made.proposal.title, 'Duplicate Primer into styled')
    assert.equal(made.proposal.origin.kind, 'move-in')
    assert.deepEqual(made.proposal.origin.source, { library: 'primer' })
    assert.equal(made.proposal.origin.imported, 'src/app.css')
    assert.equal(made.thread.id, made.proposal.origin.thread)
    assert.match(made.thread.messages[0].text, /^styled already has 1 token\./)
  } finally { app.close() }
})

test('every token of Primer and Tailwind, readable or kept as written, is on some area page', () => {
  const areas = ['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', 'other'] as const
  for (const id of ['primer', 'tailwind']) {
    const { system } = library.librarySystem(id)
    const shown = areas.flatMap(area => [...tokensIn(system, area), ...keptIn(system, area)].map(([key]) => key))
    assert.equal(new Set(shown).size, shown.length, id + ': each on one page')
    assert.deepEqual(new Set(shown), new Set([...Object.keys(system.tokens), ...Object.keys(system.unread ?? {})]), id + ': none unreachable')
  }
  assert.ok(tokensIn(library.librarySystem('primer').system, 'other').some(([key]) => key === 'control.minTarget.auto'))
})

test('sc-library-pointer: a group that varies by a setting heads its contexts, the default first (D075, generic)', () => {
  const { system } = library.librarySystem('primer')
  const spacing = tokensIn(system, 'spacing').map(([key]) => key)
  assert.equal(spacing.length, 50)
  const stack = spacing.filter(key => key.startsWith('controlStack.'))
  const varies = variesBy(system, stack)!
  assert.deepEqual(varies.contexts, ['fine', 'coarse'])
  assert.equal(varies.at('controlStack.small.gap.auto', 'fine'), '{base.size.8}')
  assert.equal(varies.at('controlStack.small.gap.auto', 'coarse'), '{base.size.16}')
  assert.equal(varies.at('controlStack.small.gap.condensed', 'coarse'), undefined, 'no other value: "Same for both"')
  assert.equal(sameText(varies), 'Same for both')
  assert.equal(settingLine(variesBy(system, spacing)), 'Pointer: Fine and Coarse')
  assert.equal(variesBy(system, spacing.filter(key => key.startsWith('stack.'))), undefined, 'a group that doesn’t vary keeps Value and the bar')
  // A Brand with three contexts works the same way
  const branded = { ...system, settings: { brand: { default: 'default', contexts: { default: { values: {} }, studio: { values: { 'stack.gap.normal': { $value: '{base.size.24}' } } }, shop: { values: {} } } } } }
  const brand = variesBy(branded, ['stack.gap.normal', 'stack.gap.spacious'])!
  assert.equal(settingLine(brand), 'Brand: Default, Studio and Shop')
  assert.equal(sameText(brand), 'Same as Default')
  assert.equal(brand.at('stack.gap.normal', 'studio'), '{base.size.24}')
})

test('D072 PRD section 3: counts come from the store, each token once, and the ramp rule keeps every base color', async () => {
  const { rampsOf } = await import('../shared/ramps.ts')
  const primer = library.librarySystem(library.libraryIndex().find(entry => entry.name === 'Primer')!.id).system
  const colors = tokensIn(primer, 'color').map(([id]) => id)
  // 915 functional colors + 290 base colors (the frame's 1,204 came from Figma's scales export, which lacks base.color.inset)
  assert.equal(colors.length, 1205)
  const base = rampsOf(colors.filter(id => id.startsWith('base.color.')))
  assert.deepEqual([base.ramps.length, base.ramps.reduce((n, ramp) => n + ramp.steps.size, 0), base.others], [9, 94, ['base.color.black', 'base.color.inset', 'base.color.transparent', 'base.color.white']])
  assert.deepEqual(base.ramps.map(ramp => ramp.name), ['neutral', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink', 'coral'])
  const display = rampsOf(colors.filter(id => id.startsWith('base.display.color.')))
  assert.deepEqual([display.ramps.length, display.ramps.reduce((n, ramp) => n + ramp.steps.size, 0), display.others], [19, 190, ['base.display.color.black', 'base.display.color.white']])
  const tailwind = library.librarySystem(library.libraryIndex().find(entry => entry.name === 'Tailwind CSS')!.id).system
  const tw = rampsOf(tokensIn(tailwind, 'color').map(([id]) => id))
  assert.equal(tokensIn(tailwind, 'color').length, 288)
  assert.deepEqual([tw.ramps.length, tw.stepNames, tw.others.length], [26, [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950], 2])
})

test('Primer’s color groups are its own Figma groups verbatim; a color with none takes its top path segment', () => {
  const { groups } = library.librarySystem(library.libraryIndex().find(entry => entry.name === 'Primer')!.id)
  // Store order, each token once: 290 + 106 + 174 + 83 + 1 + 551 = 1,205 colors
  assert.deepEqual(Object.entries(groups).map(([name, list]) => [name, list.length]),
    [['base', 290], ['syntax', 106], ['component (internal)', 174], ['semantic', 83], ['button', 1], ['component', 551]])
  assert.ok(groups.button[0].startsWith('button.default.'))
  const tailwind = library.librarySystem(library.libraryIndex().find(entry => entry.name === 'Tailwind CSS')!.id)
  assert.equal(Object.keys(tailwind.groups ?? {}).length, 0)
})

test('Duplicate onto a repo with another Primer release opens Replaces; Keep current leaves a token out of Apply (D072 section 4)', { timeout: 180000 }, async () => {
  const primer = await import('../scripts/library/primer.ts')
  const target = repo('older-primer')
  // The repo has Primer 11.0.0, as a Duplicate of that release would have written it: the record says so
  const older = primer.convert('11.0.0').system
  const changes = [
    { kind: 'modes', id: 'modes', value: modesOf(older) },
    { kind: 'library', id: 'library', value: { id: 'primer', version: '11.0.0' } },
    ...Object.entries(older.tokens).map(([id, value]) => ({ kind: 'token', id, value })),
    ...Object.entries(older.unread ?? {}).map(([id, value]) => ({ kind: 'unread', id, value })),
    ...Object.entries(older.settings ?? {}).map(([id, value]) => ({ kind: 'setting', id, value }))
  ]
  const seeded = store.draftProposal(target, { title: 'Primer 11.0.0', rationale: 'The older release.', changes }, 'Tester')
  store.decideProposal(target, seeded.id, 'apply')
  assert.equal(library.olderRelease(target, 'primer'), '11.0.0')
  // Another system, or no record, is move-in as before
  assert.equal(library.olderRelease(target, 'tailwind'), undefined)
  assert.equal(library.olderRelease(repo('no-record'), 'primer'), undefined)

  const { proposal } = library.updateLibrary(target, 'primer', '11.0.0', 'claude', 'Tester')
  const update = proposal.origin?.kind === 'library' ? proposal.origin.update! : undefined
  assert.equal(proposal.title, 'Update Primer to 11.10.1')
  assert.deepEqual([update?.from, update?.to, update?.replaces.length, update?.added, update?.unchanged, update?.kept], ['11.0.0', '11.10.1', 37, 201, 1250, 7])
  // Keep current on one row: its change leaves, Undo brings it back
  const kept = library.keepLibraryToken(target, proposal.id, 'fgColor.danger', true)
  assert.ok(!kept.changes.some(change => change.id === 'fgColor.danger'))
  assert.deepEqual(kept.origin?.kind === 'library' && kept.origin.update?.skip, ['fgColor.danger'])
  assert.ok(library.keepLibraryToken(target, proposal.id, 'fgColor.danger', false).changes.some(change => change.id === 'fgColor.danger'))
  library.keepLibraryToken(target, proposal.id, 'fgColor.danger', true)
  const before = store.workspace(target).system.tokens['fgColor.danger']
  store.decideProposal(target, proposal.id, 'apply')
  const after = store.workspace(target).system
  // The update's own reply (sc-library-applied-update): its rows' counts, never "has its first version"
  library.afterApply(target, proposal.id)
  const said = store.threads(target).find(t => t.id === (proposal.origin as { thread: string }).thread)!.messages.at(-1)!
  assert.equal(said.text, 'Applied. older-primer has Primer 11.10.1 now: 36 tokens changed and 201 are new, written to .declar/system.json. The one you kept and your own 7 stay as they are. Publish opens a pull request.')
  assert.deepEqual(said.next?.map(n => n.label), ['Publish version 2', 'Open Color'])
  // Apply applies the rest: the kept token stays as it was, the others take 11.10.1, and the record moves to 11.10.1
  assert.deepEqual(after.tokens['fgColor.danger'], before)
  assert.deepEqual(after.tokens['fgColor.success'], library.librarySystem('primer').system.tokens['fgColor.success'])
  assert.ok(Object.hasOwn(after.tokens, library.librarySystem('primer').system.order!.find(id => !Object.hasOwn(older.tokens, id) && !Object.hasOwn(older.unread ?? {}, id) && Object.hasOwn(library.librarySystem('primer').system.tokens, id))!))
  assert.deepEqual(after.library, { id: 'primer', version: '11.10.1' })
  assert.equal(library.olderRelease(target, 'primer'), undefined)
})

test('Duplicate records the Library release it came from', () => {
  const target = repo('records')
  const { proposal } = library.duplicateLibrary(target, 'tailwind', 'claude', 'Tester')
  store.decideProposal(target, proposal.id, 'apply')
  assert.equal(store.workspace(target).system.library?.id, 'tailwind')
})

test('A Library system says the same counts on its page as in the Duplicate dialog, from the store, and follows a rebuild', () => {
  const storeCounts = model.counts
  for (const entry of library.libraryIndex()) {
    const { system } = library.librarySystem(entry.id)
    const n = storeCounts({ system, proposals: [] } as never)
    // The Duplicate dialog reads entry.counts; they are the store's own, by area
    assert.deepEqual([entry.counts.color, entry.counts.typography, entry.counts.spacing, entry.counts.radius], [n.color, n.typography, n.spacing, n.radius], entry.id)
    const repo = library.libraryRepo(library.libraryWorkspaceId(entry.id))!
    const about = store.threads(repo).find(item => item.kind === 'library')!
    assert.equal(about.messages[0].text, library.aboutText(entry), entry.id)
    // A greeting written by an older build of the same release is brought up to date, the rest of the conversation kept
    store.saveThread(repo, { ...about, messages: [{ ...about.messages[0], text: 'This is Primer, read-only: 855 colors in 14 themes.' }, { role: 'user', text: 'hi' }] })
    library.libraryRepo(library.libraryWorkspaceId(entry.id))
    const again = store.threads(repo).find(item => item.kind === 'library')!
    assert.equal(again.messages[0].text, library.aboutText(entry))
    assert.equal(again.messages[1].text, 'hi')
    assert.match(library.aboutText(entry), new RegExp(entry.counts.color.toLocaleString('en-US') + ' colors'))
  }
})

test('nothing is read from Declar by another page the browser has open', async () => {
  const app = await serve(repo('reader'), 0, false)
  // fetch sets this header itself, so it is asked for by hand
  const ask = (site?: string) => new Promise<number | undefined>(done => request(app.url + '/api/boot', { headers: site ? { 'sec-fetch-site': site } : {} }, res => { res.resume(); done(res.statusCode) }).end())
  try {
    for (const site of ['cross-site', 'same-site']) assert.equal(await ask(site), 403, site)
    for (const site of ['same-origin', 'none', undefined]) assert.equal(await ask(site), 200, site)
  } finally { app.close() }
})
