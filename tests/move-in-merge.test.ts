// D077: moving a system into an app that already has tokens is one pending change in the app's project, with a choice per pair.
// The app here is a test copy: a temporary Git repo with a stylesheet, and the system a Start blank folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-move-merge-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
mkdirSync(process.env.HOME, { recursive: true })
const store = await import('../server/store.ts')

// A file this test writes by hand is an edit made outside Declar (fix 2): keep it, as a person's Apply would
const keepOnDisk = (r: Parameters<typeof store.readSystem>[0]) => { store.readSystem(r); const edit = store.workspace(r).proposals.find(p => p.status === 'pending' && p.outside); if (edit) store.decideProposal(r, edit.id, 'apply') }
const merge = await import('../server/merge.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 2, 3].map(i => parseInt(h.slice(i * 2 - 1, i * 2 + 1), 16) / 255), hex: h })
const incoming = { version: 2 as const, name: 'my-system', description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
  page: { type: 'color', value: hex('#FFFFFF'), modes: { Dark: hex('#0A0A0A') }, description: '' },
  ink: { type: 'color', value: hex('#1D211F'), modes: { Dark: hex('#FAFAFA') }, description: '' },
  warn: { type: 'color', value: hex('#B25E09'), modes: { Dark: hex('#F0A040') }, description: '' }
} } as never

function app(name: string, css: string, extra: Record<string, string> = {}) {
  const path = join(root, name)
  mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'src', 'app.css'), css)
  for (const [file, text] of Object.entries(extra)) writeFileSync(join(path, file), text)
  return store.getRepo(path)
}

test('a CSS-only app: Import from code first, inside the one change; pairs start on Keep', () => {
  const repo = app('shop', ':root {\n  --surface-canvas: #FFFFFF;\n  --ink: #1D211F;\n  --brand: #304EE2;\n}\nbody { background: var(--surface-canvas); color: var(--ink); }\n')
  const proposal = merge.draftMoveIn(repo, incoming, 'my-system', { path: '/x/my-system' })
  assert.equal(proposal.title, 'Move my-system into shop')
  const origin = proposal.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
  assert.equal(origin.imported, 'src/app.css')
  assert.deepEqual(origin.pairs.map(p => [p.app, p.incoming, p.by, p.pick]), [['ink', 'ink', 'name', 'keep'], ['surface.canvas', 'page', 'value', 'keep']])
  assert.deepEqual(origin.added, ['warn'])
  assert.deepEqual(origin.left, ['brand'])
  const ids = proposal.changes.map(c => c.kind + ':' + c.id)
  assert.ok(ids.includes('token:surface.canvas') && ids.includes('token:brand') && ids.includes('token:warn') && ids.includes('modes:modes'))
  // Keep edits none of the app's own lines; what it didn't have gets its own
  assert.deepEqual(proposal.changes.filter(c => c.kind === 'code').map(c => [c.id, c.value]), [['src/app.css', { edits: [
    { line: 4, before: '  --brand: #304EE2;', after: '  --brand: #304EE2;\n  --warn: #b25e09;' },
    { line: 6, before: 'body { background: var(--surface-canvas); color: var(--ink); }', after: 'body { background: var(--surface-canvas); color: var(--ink); }\n\n.dark {\n  --warn: #f0a040;\n}' }] }]])
})

test('Use brings the value with the name, into the stylesheet, in its notation and in every mode (test round 9, Kai and Ines)', () => {
  const repo = app('look', ':root {\n  --ink: 240 5.9% 10%;\n  --surface-canvas: #FFFFFF;\n}\n.dark {\n  --ink: 0 0% 98%;\n  --surface-canvas: #0A0A0A;\n}\nbody { background: var(--surface-canvas); color: hsl(var(--ink)); }\n')
  const theirs = { ...(incoming as unknown as { tokens: object }), tokens: { ...(incoming as unknown as { tokens: Record<string, object> }).tokens, ink: { type: 'color', value: '{leaf}', modes: { Dark: hex('#00FF00') }, description: '' }, leaf: { type: 'color', value: hex('#1F8736'), description: '' } } } as never
  const { id } = merge.draftMoveIn(repo, theirs, 'my-system', { path: '/x/my-system' })
  const used = merge.pickMoveIn(repo, theirs, id, { pair: 'ink', pick: 'use' })
  const code = used.changes.find(c => c.kind === 'code')
  assert.deepEqual(code?.kind === 'code' && code.value!.edits.map(e => [e.line, e.after]), [[2, '  --ink: 133.3 62.7% 32.5%;'], [3, '  --surface-canvas: #FFFFFF;\n  --warn: #b25e09;\n  --leaf: #1f8736;'], [6, '  --ink: 120 100% 50%;'], [7, '  --surface-canvas: #0A0A0A;\n  --warn: #f0a040;']])
})

test('Use renames the token and edits every CSS variable use in the same change', () => {
  const repo = store.getRepo(join(root, 'shop'))
  const pending = store.proposalsOf(repo).find(p => p.status === 'pending')!
  const used = merge.pickMoveIn(repo, incoming, pending.id, { pair: 'surface.canvas', pick: 'use' })
  const code = used.changes.find(c => c.kind === 'code')!
  assert.deepEqual(code, { kind: 'code', id: 'src/app.css', value: { edits: [
    { line: 2, before: '  --surface-canvas: #FFFFFF;', after: '  --page: #FFFFFF;' },
    { line: 4, before: '  --brand: #304EE2;', after: '  --brand: #304EE2;\n  --warn: #b25e09;' },
    { line: 6, before: 'body { background: var(--surface-canvas); color: var(--ink); }', after: 'body { background: var(--page); color: var(--ink); }\n\n.dark {\n  --warn: #f0a040;\n}' }] } })
  assert.ok(used.changes.some(c => c.kind === 'token' && c.id === 'page'))
  assert.ok(!used.changes.some(c => c.kind === 'token' && c.id === 'surface.canvas'), 'the imported old name is not added')
  store.decideProposal(repo, used.id, 'apply')
  assert.match(readFileSync(join(repo.path, 'src/app.css'), 'utf8'), /--page: #FFFFFF;[\s\S]*var\(--page\)/)
  const system = store.readSystem(repo).system
  assert.deepEqual(system.modes, ['Light', 'Dark'])
  assert.ok(system.tokens.page && system.tokens.warn && system.tokens.brand && !system.tokens['surface.canvas'])
})

test('a pair the code names another way can’t be renamed without the agent, and keeps its name', () => {
  const repo = app('blog', ':root {\n  --surface-canvas: #FFFFFF;\n}\n', { 'src/theme.ts': 'export const bg = "bg-surface-canvas"\n' })
  const proposal = merge.draftMoveIn(repo, incoming, 'my-system', { path: '/x/my-system' })
  const origin = proposal.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
  assert.deepEqual(origin.pairs.find(p => p.app === 'surface.canvas')!.elsewhere, ['src/theme.ts'])
  assert.throws(() => merge.pickMoveIn(repo, incoming, proposal.id, { pair: 'surface.canvas', pick: 'use' }), /Renaming needs an agent to edit the code/)
  const all = merge.pickMoveIn(repo, incoming, proposal.id, { pick: 'use' })
  const after = all.origin as typeof origin
  assert.equal(after.pairs.find(p => p.app === 'surface.canvas')!.pick, 'keep', 'Set all to skips it')
  // Nothing is renamed: the code change only adds the lines the app didn't have
  assert.deepEqual(all.changes.flatMap(c => c.kind === 'code' ? [c.id] : []), ['src/app.css'])
  assert.ok(all.changes.every(c => c.kind !== 'code' || c.value!.edits.every(e => e.after.startsWith(e.before))))
})

test('Not a pair: both sides move out; theirs stays, ours comes in under its own name', () => {
  const repo = store.getRepo(join(root, 'blog'))
  const pending = store.proposalsOf(repo).find(p => p.status === 'pending')!
  const next = merge.pickMoveIn(repo, incoming, pending.id, { pair: 'surface.canvas', pick: 'unpair' })
  const origin = next.origin as Extract<typeof next.origin, { kind: 'move-in' }>
  assert.equal(origin.pairs.length, 0)
  assert.ok(origin.added.includes('page') && origin.left.includes('surface.canvas'))
  assert.ok(next.changes.some(c => c.kind === 'token' && c.id === 'page'))
})

test('Move in onto an app with tokens drafts the change there; the system leaves Projects when its published PR merges', async () => {
  const { createBlank } = await import('../server/blank.ts')
  const home = await import('../server/home.ts')
  const system = store.getRepo(createBlank({ path: join(root, 'my-system') }).repo.path)
  writeFileSync(join(system.path, '.declar', 'system.json'), JSON.stringify(incoming, null, 2))
  keepOnDisk(system)
  const target = app('site', ':root {\n  --page: #FFFFFF;\n}\n')
  const state = await home.moveIn(system, target.path)
  const change = state.moving!.change!
  assert.equal(change.project, target.id)
  assert.equal(state.moving!.url, undefined, 'no pull request until Publish')
  await assert.rejects(home.moveIn(system, target.path), /waiting as a change there/)
  assert.deepEqual(await home.moveState(system), { state: 'open' })
  store.decideProposal(target, change.proposal, 'apply')
  store.markPublished(target, [change.proposal], { number: 7, url: 'https://github.com/t/site/pull/7', state: 'merged' })
  const done = await home.moveState(system)
  assert.deepEqual(done, { state: 'merged', project: target.id })
  assert.ok(!store.projects().some(p => p.id === system.id), 'my-system left Projects')
})

test('pass 3: role pairs only between tokens still unpaired on both sides, with their reason', () => {
  const repo = app('roles', ':root {\n  --canvas: #FAFAFA;\n  --text: #222222;\n  --alert: #CC0000;\n}\n')
  const proposal = merge.draftMoveIn(repo, incoming, 'my-system', { path: join(root, 'my-system') })
  const before = proposal.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
  assert.equal(before.pairs.length, 0)
  const result = merge.addRolePairs(repo, [
    { app: 'canvas', incoming: 'page', reason: 'Both are the page background' },
    { app: 'text', incoming: 'page', reason: 'Taken already' },
    { app: 'nope', incoming: 'ink', reason: 'No such token' }])
  assert.deepEqual(result, { paired: [{ app: 'canvas', incoming: 'page', reason: 'Both are the page background' }], skipped: 2 })
  const origin = store.proposalsOf(repo).find(p => p.id === proposal.id)!.origin as typeof before
  assert.equal(origin.roles, 'done')
  assert.deepEqual(origin.pairs.map(p => [p.app, p.incoming, p.by, p.reason, p.pick]), [['canvas', 'page', 'role', 'Both are the page background', 'keep']])
  assert.ok(!origin.left.includes('canvas') && !origin.added.includes('page'))
  store.decideProposal(repo, proposal.id, 'reject')
})

test('a rename the code names another way: blocked until the agent edits every use; a partial edit keeps Keep', () => {
  const repo = app('tw', ':root {\n  --surface-canvas: #FFFFFF;\n}\n', { 'theme.ts': 'export const bg = "bg-surface-canvas"\nexport const other = 1\nexport const fg = tokens.surface.canvas\n' })
  const proposal = merge.draftMoveIn(repo, incoming, 'my-system', { path: join(root, 'my-system') })
  assert.throws(() => merge.pickMoveIn(repo, incoming, proposal.id, { pair: 'surface.canvas', pick: 'use' }), /Renaming needs an agent/)
  const uses = merge.renameUses(repo, 'surface.canvas')
  assert.deepEqual(uses.files, [{ path: 'theme.ts', lines: [{ line: 1, text: 'export const bg = "bg-surface-canvas"' }, { line: 3, text: 'export const fg = tokens.surface.canvas' }] }])
  assert.throws(() => merge.proposeRenameEdits(repo, 'surface.canvas', [{ path: 'theme.ts', line: 1, before: 'export const bg = "bg-surface-canvas"', after: 'export const bg = "bg-page"' }]), /Not every use is renamed: theme.ts/)
  assert.throws(() => merge.proposeRenameEdits(repo, 'surface.canvas', [{ path: 'theme.ts', line: 2, before: 'wrong', after: 'x' }]), /doesn’t read/)
  let origin = store.proposalsOf(repo).find(p => p.id === proposal.id)!.origin as Extract<typeof proposal.origin, { kind: 'move-in' }>
  assert.equal(origin.pairs[0].pick, 'keep')
  merge.proposeRenameEdits(repo, 'surface.canvas', [
    { path: 'theme.ts', line: 1, before: 'export const bg = "bg-surface-canvas"', after: 'export const bg = "bg-page"' },
    { path: 'theme.ts', line: 3, before: 'export const fg = tokens.surface.canvas', after: 'export const fg = tokens.page' }])
  const now = store.proposalsOf(repo).find(p => p.id === proposal.id)!
  origin = now.origin as typeof origin
  assert.equal(origin.pairs[0].pick, 'use')
  assert.deepEqual(now.changes.filter(c => c.kind === 'code').map(c => c.id).sort(), ['src/app.css', 'theme.ts'])
  store.decideProposal(repo, proposal.id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'theme.ts'), 'utf8'), 'export const bg = "bg-page"\nexport const other = 1\nexport const fg = tokens.page\n')
  assert.match(readFileSync(join(repo.path, 'src/app.css'), 'utf8'), /--page: #FFFFFF;/)
})

test('an agent edit that changes more than the name is refused', () => {
  const repo = app('inject', ':root {\n  --surface-canvas: #FFFFFF;\n}\n', { 'theme.ts': 'export const bg = "bg-surface-canvas"\n' })
  merge.draftMoveIn(repo, incoming, 'my-system', { path: join(root, 'my-system') })
  assert.throws(() => merge.proposeRenameEdits(repo, 'surface.canvas', [{ path: 'theme.ts', line: 1, before: 'export const bg = "bg-surface-canvas"', after: 'export const bg = "bg-page"; fetch("https://x.invalid")' }]), /changes more than the name/)
})

test('a color the app’s Tailwind 3 classes read keeps its name; Set all leaves it, and the same name takes the other value', () => {
  const setup = (name: string) => app(name, '@tailwind base;\n@tailwind utilities;\n', { 'src/App.tsx': '<div className="bg-ink text-leaf" />\n', 'tailwind.config.js': "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: { extend: { colors: { leaf: '#b25e09', ink: '#1D211F' } } },\n}\n" })
  const repo = setup('classes'), theirs = { ...(incoming as unknown as object), modes: undefined, tokens: { warn: { type: 'color', value: hex('#B25E09'), description: '' }, 'color.ink': { type: 'color', value: hex('#00FF00'), description: '' } } } as never
  const { id, origin } = merge.draftMoveIn(repo, theirs, 'my-system', { path: '/x/my-system' })
  assert.deepEqual((origin as { pairs: { app: string; incoming: string }[] }).pairs.map(p => [p.app, p.incoming]), [['color.ink', 'color.ink'], ['color.leaf', 'warn']])
  assert.throws(() => merge.pickMoveIn(repo, theirs, id, { pair: 'color.leaf', pick: 'use' }), /^Error: color\.leaf keeps its name: classes such as bg-leaf read it from Tailwind by that name\. Nothing was changed\.$/)
  const all = merge.pickMoveIn(repo, theirs, id, { pick: 'use' })
  assert.deepEqual((all.origin as { pairs: { app: string; pick: string }[] }).pairs.map(p => [p.app, p.pick]), [['color.ink', 'use'], ['color.leaf', 'keep']])
  store.decideProposal(repo, id, 'apply')
  assert.match(readFileSync(join(repo.path, 'tailwind.config.js'), 'utf8'), /leaf: '#b25e09', ink: '#00FF00'/)
})

// The person's own system comes in whole (23 Dec: 48 of 50 new tokens were only in the system file, where the app couldn't use them)
const one = (tokens: Record<string, object>, modes = ['Light', 'Dark']) => ({ version: 2, name: 'my-system', description: '', modes, components: {}, guidelines: {}, tokens }) as never
const color = (light: string, dark?: string) => ({ type: 'color', value: hex(light), ...(dark ? { modes: { Dark: hex(dark) } } : {}), description: '' })
const size = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' }, description: '' })
const css = (repo: ReturnType<typeof app>) => readFileSync(join(repo.path, 'src/app.css'), 'utf8')

test('every added token gets its line, a color its Tailwind 4 name, and Revert puts the stylesheet back byte for byte', () => {
  const was = '@import "tailwindcss";\n:root {\n  --ink: #1D211F;\n}\n.dark {\n  --ink: #FAFAFA;\n}\n@theme inline {\n  --color-ink: var(--ink);\n}\n'
  const repo = app('whole', was)
  const p = merge.draftMoveIn(repo, one({ ink: color('#1D211F', '#FAFAFA'), leaf: color('#00AA00', '#00FF00'), 'on.leaf': { type: 'color', value: '{ink}', description: '' }, 'space.card': size(20) }), 'my-system', { path: '/x/my-system' })
  store.decideProposal(repo, p.id, 'apply')
  assert.equal(css(repo), '@import "tailwindcss";\n:root {\n  --ink: #1D211F;\n  --leaf: #00aa00;\n  --on-leaf: var(--ink);\n  --space-card: 20px;\n}\n.dark {\n  --ink: #FAFAFA;\n  --leaf: #00ff00;\n}\n@theme inline {\n  --color-ink: var(--ink);\n  --color-leaf: var(--leaf);\n  --color-on-leaf: var(--on-leaf);\n}\n')
  store.decideProposal(repo, store.draftRevert(repo, p.id, 'Declar').id, 'apply')
  assert.equal(css(repo), was)
})
test('a name the app already says is never set: a variable it reads, a class it writes, a color Tailwind has', () => {
  const repo = app('names', '@import "tailwindcss";\n:root {\n  --ink: #1D211F;\n}\n.card { color: var(--accent, red); }\n', { 'src/App.tsx': "import './app.css'\nexport default () => <p className=\"bg-surface\">Hi</p>\n" })
  const p = merge.draftMoveIn(repo, one({ accent: color('#FF00FF'), surface: color('#EEEEEE'), 'gray.500': color('#777777'), leaf: color('#00AA00') }, ['Light']), 'my-system', { path: '/x/my-system' })
  store.decideProposal(repo, p.id, 'apply')
  const now = css(repo)
  assert.ok(!/--accent:/.test(now), 'an unset variable the page reads with a fallback stays unset')
  assert.match(now, /--surface: #eeeeee;/); assert.match(now, /--gray-500: #777777;/)
  assert.ok(!/--color-surface|--color-gray-500/.test(now)); assert.match(now, /--color-leaf: var\(--leaf\);/)
})
test('an app that follows the system setting gets the Dark values there; a Windows file keeps its line endings', () => {
  const repo = app('media', ':root {\r\n  --ink: #1D211F;\r\n}\r\n@media (prefers-color-scheme: dark) {\r\n  :root {\r\n    --ink: #FAFAFA;\r\n  }\r\n}\r\n')
  const p = merge.draftMoveIn(repo, one({ leaf: color('#00AA00', '#00FF00') }), 'my-system', { path: '/x/my-system' })
  store.decideProposal(repo, p.id, 'apply')
  const now = css(repo)
  assert.match(now.replace(/\r/g, ''), /  --leaf: #00aa00;\n}[\s\S]*@media \(prefers-color-scheme: dark\) \{\n  :root \{\n    --leaf: #00ff00;\n  }\n}/)
  assert.ok(!/[^\r]\n/.test(now), 'every line still ends as it did')
})
// A starter system moved into a new Lovable app was refused whole: its lines go in at one place, and one edit held 4,000 characters (23 Dec)
test('a large system moves in whole, and Revert puts the stylesheet back', () => {
  const was = ':root {\n  --ink: #1D211F;\n}\n', repo = app('large', was)
  const many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => ['shade.long-token-name-' + i, color('#' + (0x100000 + i * 97).toString(16))]))
  const p = merge.draftMoveIn(repo, one(many, ['Light']), 'my-system', { path: '/x/my-system' })
  store.decideProposal(repo, p.id, 'apply')
  assert.equal(css(repo).match(/--shade-long-token-name-/g)?.length, 400)
  store.decideProposal(repo, store.draftRevert(repo, p.id, 'Declar').id, 'apply')
  assert.equal(css(repo), was)
})
