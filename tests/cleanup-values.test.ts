// A cleanup's text sizes join its change once the app was checked with them: the proof is for exactly those changes, and Apply
// refuses anything else (server/value-turn.ts, server/store.ts)
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'declar-cleanup-values-'))
process.env.DECLAR_DATA_DIR = join(dir, 'data')
const { getRepo, initSystem, decideProposal, proposalsOf, reviseProposal, updateProposal } = await import('../server/store.ts')
const { makeColorTokens } = await import('../server/standard.ts')
const { reportOf } = await import('../server/value-turn.ts')
test.after(() => rmSync(dir, { recursive: true, force: true }))

const path = join(dir, 'shop'), put = (file: string, text: string) => { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
put('package.json', JSON.stringify({ name: 'shop', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '19', vite: '7' } }))
put('.gitignore', 'node_modules\n')
put('node_modules/.keep', '') // its packages are installed: Declar runs only an app that has them
put('src/globals.css', '@import "tailwindcss";\n:root {\n  --background: #ffffff;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n')
put('src/app.tsx', 'export const App = () => <div>' + '<p className="text-[11px] bg-[#9BDF26]">a</p>'.repeat(3) + '<p className="text-[13px]">b</p><p className="text-sm">c</p></div>\n')
execFileSync('git', ['init', '-q'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one'], { cwd: path })
const repo = getRepo(path)
initSystem(repo, { mode: 'blank' })
const draft = (calls?: string[]) => makeColorTokens(repo, { clean: true, names: [], questions: [], typed: [{ value: '#9BDF26', name: 'brand', uses: 'pill' }], title: 'Clean up shop' }, 'Declar', calls)
const now = (id: string) => proposalsOf(repo).find(p => p.id === id)!, valuesOf = (id: string) => { const o = now(id).origin; return o?.kind === 'color-roles' ? o.values : undefined }

test('the change holds its colors alone until the check, and can’t be applied while it is asked for', { skip: process.platform !== 'darwin' }, () => {
  const { id } = draft()
  assert.deepEqual(valuesOf(id), { names: [{ kind: 'text', id: 'text.2xs', name: 'text-2xs', value: '11px', places: 3 }], left: 1, state: 'ask', runs: 'npm run build and npm run dev' })
  assert.ok(!JSON.stringify(now(id).changes).includes('text-2xs'))
  assert.throws(() => decideProposal(repo, id, 'apply'), /hasn’t been checked in your app yet/)
  assert.match(reportOf(repo, now(id))!, /^Read [^\n]+\. (Some values are typed by hand again and again, like .+\.\n\nI can give 2 of them|.*I can give 2 values) a name, in one change\. Every value stays the same\.$/)
  decideProposal(repo, id, 'reject')
})

test('another agent’s draft names the colors alone: it has no conversation in Declar to ask in', () => {
  const { id } = draft(['make_cleanup'])
  assert.equal(valuesOf(id), undefined)
  decideProposal(repo, id, 'reject')
})

test('the proof is for the changes it was made with: an edit after it ends it, and one during it stops it being written', { skip: process.platform !== 'darwin' }, () => {
  const { id } = draft(), item = now(id), origin = item.origin as Extract<typeof item.origin, { kind: 'color-roles' }>
  const done = { ...origin, values: { ...origin.values!, state: 'done' as const, proof: { pages: 1, same: 1 } } }, was = { title: item.title, rationale: item.rationale, changes: item.changes }
  assert.throws(() => reviseProposal(repo, id, was, done, item.changes.slice(1)), /edited meanwhile/)
  assert.equal(valuesOf(id)!.state, 'ask')
  reviseProposal(repo, id, was, done, item.changes)
  assert.equal(valuesOf(id)!.state, 'done')
  updateProposal(repo, id, p => ({ ...p, title: 'Clean up' }))
  assert.equal(valuesOf(id)!.state, 'done', 'its title isn’t what was checked')
  updateProposal(repo, id, p => ({ ...p, changes: p.changes.map(c => c.kind === 'token' && c.value ? { ...c, value: { ...c.value, description: 'Edited' } } : c) }))
  assert.equal(valuesOf(id)!.state, 'edited')
  assert.equal(valuesOf(id)!.proof, undefined)
  assert.throws(() => decideProposal(repo, id, 'apply'), /was edited, so Declar needs to check it again/)
  // A proof nobody made from the changes is worth nothing
  updateProposal(repo, id, p => ({ ...p, origin: done }))
  assert.equal(valuesOf(id)!.state, 'edited')
  decideProposal(repo, id, 'reject')
})

test('an app whose stylesheet only starts Tailwind gets its names there; with two that start it, none', { skip: process.platform !== 'darwin' }, async () => {
  const { valuesFor } = await import('../server/value-turn.ts')
  const app = (name: string, files: Record<string, string>) => {
    const path = join(dir, name)
    for (const [file, text] of Object.entries({ 'package.json': JSON.stringify({ name, scripts: { dev: 'vite' }, dependencies: { tailwindcss: '^3.4.0' } }), 'node_modules/.keep': '', '.gitignore': 'node_modules\n',
      'tailwind.config.js': 'export default {\n  content: [\'./src/**/*.tsx\'],\n  theme: {\n    extend: {},\n  },\n}\n', 'src/app.tsx': 'export const App = () => <div>' + '<p className="text-[11px]">a</p>'.repeat(3) + '<p className="text-sm">b</p></div>\n', ...files })) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
    execFileSync('git', ['init', '-q'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
    const repo = getRepo(path); initSystem(repo, { mode: 'blank' })
    return valuesFor(repo, [])?.names.map(n => n.name)
  }
  const start = '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n'
  assert.deepEqual(app('bolt', { 'src/index.css': start, 'src/main.tsx': "import './index.css'\n" }), ['text-2xs'])
  assert.equal(app('two', { 'src/index.css': start, 'src/main.tsx': "import './index.css'\nimport './admin.css'\n", 'src/admin.css': start }), undefined)
})

test('with no colors to name the change waits for the check, and Not now says nothing is named', { skip: process.platform !== 'darwin' }, async () => {
  const { answerValues } = await import('../server/value-turn.ts')
  const { id } = makeColorTokens(repo, { clean: true, names: [], questions: [], title: 'Clean up shop' }, 'Declar'), said = await answerValues(repo, id, 'later', new AbortController().signal, () => undefined)
  assert.equal(said.text, 'Nothing is named yet. That needs a check in your app first.'); assert.equal(said.next![0].label, 'Check my app')
  assert.equal(valuesOf(id)!.state, 'ask'); assert.throws(() => decideProposal(repo, id, 'apply'), /hasn’t been checked/)
  assert.throws(() => makeColorTokens(repo, { clean: true, names: [], questions: [] }, 'Declar', ['make_cleanup']), /Name at least one color/)
  decideProposal(repo, id, 'reject')
  // No color named: the one with different jobs and the hex typed three times are counted, and the text sizes still wait for the check
  put('node_modules/tailwindcss/theme.css', '@theme default {\n  --color-orange-500: oklch(70.5% 0.213 47.604);\n}\n')
  put('src/note.tsx', 'export const Note = () => <div>' + '<p className="text-orange-500">a</p><p className="bg-orange-500">b</p>'.repeat(2) + '</div>\n')
  const left = makeColorTokens(repo, { clean: true, names: [], questions: [] }, 'Declar'), o = left.origin as Extract<NonNullable<typeof left.origin>, { kind: 'color-roles' }>
  assert.equal(o.jobs, 1); assert.equal(o.values!.state, 'ask'); assert.match(reportOf(repo, now(left.id))!, / a name, in one change\. Every value stays the same\. I’ll leave 2 others as they are\.$/)
  assert.throws(() => makeColorTokens(repo, { clean: true, names: [], questions: [] }, 'Declar', ['make_cleanup']), /does different jobs/)
  decideProposal(repo, left.id, 'reject')
  rmSync(join(path, 'src/note.tsx'))
})

test('when no color can get a name Declar says so, with its own counts, and only for a try in this turn', async () => {
  const { nothingNamed } = await import('../server/standard.ts'), at = join(dir, 'plain'), since = Date.now()
  mkdirSync(join(at, 'src'), { recursive: true }); mkdirSync(join(at, 'node_modules/tailwindcss'), { recursive: true })
  writeFileSync(join(at, 'node_modules/tailwindcss/theme.css'), '@theme default {\n  --color-orange-500: oklch(70.5% 0.213 47.604);\n}\n')
  writeFileSync(join(at, 'src/globals.css'), '@import "tailwindcss";\n:root {\n  --background: #ffffff;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n')
  writeFileSync(join(at, 'src/app.tsx'), 'export const App = () => <div><p className="bg-orange-500">a</p><p className="text-orange-500">b</p><p className="border-orange-500">c</p></div>\n')
  execFileSync('git', ['init', '-q'], { cwd: at }); execFileSync('git', ['add', '-A'], { cwd: at }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one'], { cwd: at })
  const plain = getRepo(at); initSystem(plain, { mode: 'blank' })
  assert.equal(nothingNamed(plain, since), undefined, 'nothing was tried')
  assert.throws(() => makeColorTokens(plain, { clean: true, names: [{ value: 'orange-500', name: 'brand' }], questions: [] }, 'Declar'))
  assert.equal(nothingNamed(plain, since)?.text, 'I looked for colors in your code that need a name, but none can get a clear one. Nothing was changed.\n\n1 color does different jobs in different places, so it was left as it is.\n\nThere’s nothing you need to do.')
  assert.equal(nothingNamed(plain, Date.now() + 1000), undefined, 'an earlier try says nothing about this one')
})
test('a color still written out somewhere is listed by file', () => {
  writeFileSync(join(path, 'src/mark.ts'), 'export const mark = "#9BDF26"\n')
  const { id } = draft(), o = now(id).origin as Extract<NonNullable<ReturnType<typeof now>['origin']>, { kind: 'color-roles' }>
  assert.deepEqual(o.rest, [{ value: '#9BDF26', files: [{ path: 'src/mark.ts', places: 1 }] }])
  decideProposal(repo, id, 'reject'); rmSync(join(path, 'src/mark.ts'))
})
test('a cleanup of colors alone is reported by Declar too, never one that moves a color', () => {
  const role = (value: string, classes: number, typed?: true) => ({ name: 'x', value, uses: '', classes, css: '#000000', ...(typed ? { typed } : {}) }), of = (origin: object) => reportOf(repo, { origin: { kind: 'color-roles', clean: true, questions: [], stay: [], ...origin } } as never)
  const has = of({ roles: [role('red-500', 14), role('blue-500', 3)] })!
  assert.match(has, /It uses some of Tailwind’s own colors again and again, like red-500 in 14 places\.\n\nI can name 2 of them by what they’re for, in one change\. Every color stays the same\.$/)
  assert.match(of({ roles: [role('red-500', 14), role('blue-500', 3)], jobs: 8 })!, /Every color stays the same\. I’ll leave 8 others as they are\.$/)
  // Typed ones beside Tailwind's own: not "2 of them", which would call both typed
  assert.match(of({ roles: [role('red-500', 4), role('#9BDF26', 9, true)] })!, /Some values are typed by hand again and again, like #9BDF26 in 9 places\.\n\nI can give 2 values a name, in one change\. Every value stays the same\.$/)
  assert.match(of({ roles: [role('red-500', 14)] })!, /I can name 1 of them by what it’s for, in one change\./)
  assert.match(of({ roles: [], values: { names: [{ kind: 'corner', name: 'rounded-1.25lg', value: '10px', places: 16 }] } })!, /like 10px corners in 16 places\.\n\nI can give 1 of them a name, in one change\./)
  assert.match(of({ roles: [role('red-500', 14), role('blue-500', 3)], leftBy: { jobs: 17, mode: 7 } })!, / I’ll leave 24 others as they are\.$/)
  // sc-clean-change-none: two sizes of text are said as what they are, each with every place it is in
  assert.match(of({ roles: [], values: { names: [{ kind: 'text', name: 'text-2xs', value: '11px', places: 115, stays: [{ why: 'unread', places: ['a.tsx:1'] }] }, { kind: 'text', name: 'text-3xs', value: '10px', places: 9 }] } })!, /Two text sizes are typed by hand again and again, like 11px in 116 places\.\n\nI can give both a name, in one change\./)
  assert.equal(of({ roles: [role('red-500', 14)], merged: [{ value: 'red-400', into: 'x', classes: 2 }] }), undefined)
  assert.equal(of({ roles: [role('red-500', 14)], questions: [{ value: 'red-500', text: '?' }] }), undefined); assert.equal(of({ clean: undefined, roles: [role('red-500', 14)] }), undefined)
})
test('which names nobody saw, as the page lists them', async () => {
  const { unseenNames } = await import('../server/value-turn.ts')
  const v = (kind: string, name: string) => ({ kind, name, value: '', places: 3 }) as never, names = [v('text', 'text-2xs'), v('corner', 'rounded-1.25lg'), v('space', '1.75'), v('line', 'ring-3'), v('line', 'border')], o = { roles: [{ name: 'brand' }] } as never
  assert.deepEqual(unseenNames(o, names, ['brand', 'text-2xs', 'rounded-t-1.25lg', '-mt-1.75', 'ring-3', 'border-b']), [])
  assert.deepEqual(unseenNames(o, names, ['leading-1.75', 'ring-offset-3', 'border-3', 'rounded-lg']), ['brand', 'text-2xs', 'rounded-1.25lg', '1.75', 'ring-3', 'border'])
})
test('an edit that changes more than names and values: undo it, or reject the cleanup', { skip: process.platform !== 'darwin' }, async () => {
  const { draftProposal, foldIntoDraft, saveThread, threads } = await import('../server/store.ts'), { answerValues, undoEdit } = await import('../server/value-turn.ts')
  const { id } = draft(), item = now(id), origin = item.origin as Extract<typeof item.origin, { kind: 'color-roles' }>
  // The change as the check leaves it: its text size named in the classes too
  const code = item.changes.find(c => c.kind === 'code' && /tsx$/.test(c.id))!, named = item.changes.map(c => c === code && c.kind === 'code' && c.value ? { ...c, value: { edits: c.value.edits.map(e => ({ ...e, after: e.after.replaceAll('text-[11px]', 'text-2xs') })) } } : c)
  const input = { title: item.title, rationale: 'Some. This gives them names, and the values stay the same.', changes: named }
  reviseProposal(repo, id, input, { ...origin, values: { ...origin.values!, state: 'done', named: [{ from: 'text-[11px]', to: 'text-2xs', variable: '--text-2xs', value: '11px' }], proof: { pages: 1, same: 1 } } }, item.changes)
  const edit = (more: string) => foldIntoDraft(repo, id, draftProposal(repo, { ...input, changes: named.map(c => c.id === code.id && c.kind === 'code' && c.value ? { ...c, value: { edits: c.value.edits.map(e => ({ ...e, after: e.after.replaceAll('text-2xs', more + ' text-2xs') })) } } : c) }, 'Declar').id)
  const say = () => answerValues(repo, id, 'check', new AbortController().signal, () => undefined)
  const talk = (said: Awaited<ReturnType<typeof say>>) => saveThread(repo, { ...threads(repo)[0], id: 'more-test', messages: [{ role: 'assistant', text: said.text, proposals: [id], next: said.next }] } as never)
  edit('mt-2'); let said = await say()
  assert.equal(said.text, 'I can’t check this edit, because it changes more than names and values.\n\nUndo it, and you can go on with the cleanup.'); assert.equal(said.next![0].action, 'undo-revision')
  talk(said); undoEdit(repo, id); assert.equal(valuesOf(id)!.state, 'done'); assert.match(now(id).rationale, /stay the same/)
  // Two of them: the first undo isn't enough, and that is said before it is offered
  edit('mt-2'); edit('mt-4'); said = await say()
  assert.equal(said.text, 'I can’t check this cleanup, because an edit changes more than names and values.\n\nReject it, then ask me for a new one.'); assert.equal(said.next, undefined); assert.ok(valuesOf(id)!.stuck)
  assert.throws(() => decideProposal(repo, id, 'apply'), /can’t check this edited cleanup, so it can’t be applied/)
  talk({ text: '', next: [{ icon: 'x', label: 'Undo revision', action: 'undo-revision' }] }); undoEdit(repo, id)
  const last = threads(repo).find(t => t.id === 'more-test')!.messages.at(-1)!
  assert.equal(last.text, 'Undone. I still can’t check this cleanup, because an earlier edit also changes more than names and values.\n\nReject it, then ask me for a new one.'); assert.equal(last.next, undefined)
  decideProposal(repo, id, 'reject')
})
test('undoing the last edit of a checked cleanup brings its check back; an edit before it stays', { skip: process.platform !== 'darwin' }, async () => {
  const { draftProposal, foldIntoDraft, saveThread, threads, undoRevision } = await import('../server/store.ts')
  const { id } = draft(), item = now(id), origin = item.origin as Extract<typeof item.origin, { kind: 'color-roles' }>, input = { title: item.title, rationale: item.rationale, changes: item.changes }
  reviseProposal(repo, id, input, { ...origin, values: { ...origin.values!, state: 'done', proof: { pages: 1, same: 1 } } }, item.changes)
  const edit = (text: string) => foldIntoDraft(repo, id, draftProposal(repo, { ...input, changes: item.changes.map(c => c.kind === 'token' && c.value ? { ...c, value: { ...c.value, description: text } } : c) }, 'Declar').id)
  const talk = () => saveThread(repo, { ...threads(repo)[0], id: 'undo-test', messages: [{ role: 'assistant', text: 'Revised.', proposals: [id], next: [{ icon: 'x', label: 'Undo revision', action: 'undo-revision' }] }] } as never)
  const offers = () => threads(repo).find(t => t.id === 'undo-test')!.messages.at(-1)!.next!.map(n => n.label)
  edit('One'); assert.equal(valuesOf(id)!.state, 'edited')
  talk(); undoRevision(repo, id); assert.deepEqual(offers(), ['Apply']); assert.equal(valuesOf(id)!.state, 'done'); assert.deepEqual(now(id).changes, item.changes)
  edit('One'); edit('Two'); talk(); undoRevision(repo, id); assert.deepEqual(offers(), ['Check again'])
  assert.equal(valuesOf(id)!.state, 'edited'); assert.match(JSON.stringify(now(id).changes), /"One"/)
  assert.throws(() => undoRevision(repo, id), /no revision to undo/)
  decideProposal(repo, id, 'reject')
})

// The answer is about what was asked (Validate, 23 Dec: "Clean up my corners." was answered about colors)
const small = (name: string, cls: string, scripts: object = { dev: 'vite', build: 'vite build' }, packages = true, times = 4) => {
  const at = join(dir, name), put = (file: string, text: string) => { mkdirSync(join(at, file, '..'), { recursive: true }); writeFileSync(join(at, file), text) }
  put('package.json', JSON.stringify({ name, scripts, dependencies: { react: '19' } })); put('.gitignore', 'node_modules\n'); if (packages) put('node_modules/.keep', '')
  put('src/globals.css', '@import "tailwindcss";\n:root {\n  --background: #ffffff;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n')
  put('src/app.tsx', 'export const App = () => <div>' + ('<p className="' + cls + '">a</p>').repeat(times) + '</div>\n')
  execFileSync('git', ['init', '-q'], { cwd: at }); execFileSync('git', ['add', '-A'], { cwd: at }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one'], { cwd: at })
  const repo = getRepo(at); initSystem(repo, { mode: 'blank' }); return repo
}
const on = async (platform: string, run: () => Promise<void> | void) => { const was = Object.getOwnPropertyDescriptor(process, 'platform')!; Object.defineProperty(process, 'platform', { ...was, value: platform }); try { await run() } finally { Object.defineProperty(process, 'platform', was) } }
const refused = async (repo: ReturnType<typeof small>, asked: string) => { const { nothingNamed } = await import('../server/standard.ts'), since = Date.now(); assert.throws(() => makeColorTokens(repo, { clean: true, names: [], questions: [] }, 'Declar')); return nothingNamed(repo, since, asked)! }
const nothing = ' Nothing was changed.\n\nThere’s nothing you need to do.'

test('a kind asked for by name is what the answer is about when nothing of it gets a name', async () => {
  const plain = small('one-kind', 'p-[7px]', undefined, true, 2)
  for (const [asked, words] of [['Clean up my corners.', 'corners'], ['clean up the border radius', 'corners'], ['Clean up my text sizes', 'text sizes'], ['Clean up my shadows', 'shadows'], ['Clean up my borders', 'borders'], ['Clean up the line heights', 'line heights']])
    assert.equal((await refused(plain, asked)).text, 'I looked for ' + words + ' typed by hand in your classes and found none.' + nothing)
  assert.equal((await refused(plain, 'Clean up my spacing.')).text, 'I looked at the spacing typed by hand in your classes. Each value is used only once or twice, so they stay as they are.' + nothing)
  assert.equal((await refused(plain, 'Clean up my colors.')).text, 'I looked for colors in your code that need a name, but none can get a clear one.' + nothing)
  assert.match((await refused(plain, 'Clean up my colors and corners.')).text, /^I looked for colors in your code that need a name, but none can get a clear one\.\n\nI looked for corners typed by hand in your classes and found none\. Nothing was changed\.\n\nThere’s nothing you need to do\.$/)
  assert.equal((await refused(plain, 'Clean up my corners and shadows.')).text, 'I looked for corners typed by hand in your classes and found none.\n\nI looked for shadows typed by hand in your classes and found none.' + nothing)
})
test('values that can’t be checked here are said, with the true reason, and nothing claims there are none', async () => {
  const found = 'I found a value typed by hand again and again: 10px corners in 4 places. It stays as it is, because ', mac = 'I can only run a copy of your app safely on a Mac for now'
  const cases: [string, string, object | undefined, boolean, string][] = [['held-linux', 'linux', undefined, true, mac + '. Nothing was changed.'], ['held-windows', 'win32', undefined, true, mac + '. Nothing was changed.']]
  if (process.platform === 'darwin') cases.push(['held-astro', 'darwin', { dev: 'astro dev' }, true, 'I can only check apps made with Next.js, Vite, or Create React App for now. Nothing was changed.'],
    ['held-script', 'darwin', { dev: 'node seed.js && vite' }, true, 'I can’t safely run the command that starts your app. Nothing was changed.'], ['held-none', 'darwin', { lint: 'eslint' }, true, 'I couldn’t find the command that starts your app. Nothing was changed.'],
    ['held-packages', 'darwin', undefined, false, 'your app’s packages aren’t installed yet. Nothing was changed.\n\nRun npm install in its folder, then try again.'])
  for (const [name, platform, scripts, packages, why] of cases) { const repo = small(name, 'rounded-[10px]', scripts, packages)
    await on(platform, async () => {
      for (const asked of ['Clean up my corners.', '']) assert.equal((await refused(repo, asked)).text, found + why, name)
      assert.doesNotMatch((await refused(repo, 'Clean up my shadows.')).text, /corners/)
      assert.equal((await refused(repo, 'Clean up my corners.')).next?.[0].action, packages ? undefined : 'again:Clean up my corners.')
    }) }
})
test('colors get names and the values that can’t be checked here are said beside them, on the page too', async () => {
  const { rowsOf, namesOf } = await import('../src/app/cleanup-words.ts'), repo = small('held-both', 'text-[11px] rounded-[10px] bg-[#9BDF26]')
  await on('linux', () => {
    const { id } = makeColorTokens(repo, { clean: true, names: [], questions: [], typed: [{ value: '#9BDF26', name: 'brand', uses: 'pill' }], title: 'Clean up' }, 'Declar'), item = proposalsOf(repo).find(p => p.id === id)!, o = item.origin as Extract<NonNullable<typeof item.origin>, { kind: 'color-roles' }>
    assert.equal(o.values, undefined); assert.equal(o.held!.names.length, 2)
    assert.match(reportOf(repo, item, 'Clean up my app.')!, /I can give 1 [^]*\n\nI also found 2 values typed by hand, like (11px text|10px corners) in 4 places\. They stay as they are, because I can only run a copy of your app safely on a Mac for now\.$/)
    const row = rowsOf(o, namesOf(o, item.changes), item.changes, false, false).find(r => r.key === 'held')!
    assert.equal(row.title, '2 more values could get names'); assert.equal(row.sub, 'I couldn’t check them here'); assert.equal(row.open, true); assert.match(row.says![0], /^They’re typed by hand too, like (11px text|10px corners) in 4 places\. They stay as they are, because .* on a Mac for now\.$/)
  })
})
test('a cleanup that has other names first says why the kind that was asked for has none, then uses that kind as its example', { skip: process.platform !== 'darwin' }, () => {
  const repo = small('asked-other', 'text-[11px] rounded-[10px]'), { id } = makeColorTokens(repo, { clean: true, names: [], questions: [], title: 'Clean up' }, 'Declar'), item = proposalsOf(repo).find(p => p.id === id)!
  assert.match(reportOf(repo, item, 'Clean up my shadows.')!, /^I looked for shadows typed by hand in your classes and found none\.\n\nRead /)
  assert.match(reportOf(repo, item, 'Clean up my corners.')!, /^Read [^\n]*like 10px corners in 4 places/); assert.match(reportOf(repo, item, 'Clean up my text sizes.')!, /^Read [^\n]*like 11px text in 4 places/)
})

test('“grow on wide screens” is said only of an app whose own text size really changes with the screen', async () => {
  const { rootGrows } = await import('../server/size-draft.ts'), css = (text: string) => rootGrows([{ path: 'src/globals.css', text }])
  for (const grows of ['html { font-size: clamp(16px, 1vw, 19px); }', 'html { font-size: calc(12px + 0.5vw); }', '@media (min-width: 1600px) { html { font-size: 18px; } }', ':root { font-size: 18px } @media (max-width: 640px) { :root { font-size: 16px } }', '@media (width >= 100rem) { html { font-size: 112.5% } }']) assert.equal(css(grows), true, grows)
  for (const fixed of ['', 'html { font-size: 18px; }', 'html { font-size: var(--base); }', '@media print { html { font-size: 20px; } }', 'html { font-size: 18px } @media (min-width: 1600px) { html { font-size: 18px } }', '@media (min-width: 1600px) { body { font-size: 18px } }', '/* html { font-size: 1vw } */']) assert.equal(css(fixed), false, fixed)
  for (const [name, rule, words] of [['root-fixed', 'html { font-size: 18px; }', 'I can’t name them safely, so they stay as they are.'], ['root-unread', 'html { font-size: var(--base); }', 'I can’t name them safely, so they stay as they are.'], ['root-grows', 'html { font-size: clamp(16px, 1vw, 19px); }', 'They stay as they are, because your app’s sizes grow on wide screens and these don’t.']]) {
    const repo = small(name, 'rounded-[10px]'), file = join(dir, name, 'src/globals.css'); writeFileSync(file, readFileSync(file, 'utf8') + rule + '\n')
    assert.equal((await refused(repo, 'Clean up my corners.')).text, 'I looked at the corners typed by hand in your classes. ' + words + nothing)
  }
})
