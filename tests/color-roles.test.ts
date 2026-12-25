// D118 Make tokens from them (design sc-std-change): the agent's role names as one change, values exact, classes swapped, the
// stylesheet's new lines, and no Apply until the questions are answered.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { blocksOf, type ColorRoles } from '../shared/color-roles.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-roles-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const theme = `@theme default {\n  --color-orange-500: oklch(70.5% 0.213 47.604);\n  --color-gray-900: oklch(21% 0.034 264.665);\n  --color-white: #fff;\n  --color-red-500: oklch(63.7% 0.237 25.331);\n}\n`
const css = `@import "tailwindcss";\n\n:root {\n  --background: hsl(0 0% 100%);\n}\n\n.dark {\n  --background: hsl(240 10% 3.9%);\n}\n\n@theme inline {\n  --color-background: var(--background);\n}\n`
const page = `export default () => <main className="bg-white text-gray-900">
  <h1 className="text-orange-500 hover:bg-orange-500/90">Hi</h1>
  <p className="text-gray-900 border-orange-500">x</p>
  <b className="text-gray-900 bg-white text-white">y</b>
  <i className="text-red-500">z</i>
</main>
`
function app(name = 'app') {
  const path = join(root, name)
  for (const dir of ['app/(dashboard)', 'node_modules/tailwindcss']) mkdirSync(join(path, dir), { recursive: true })
  writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), theme)
  writeFileSync(join(path, 'app/globals.css'), css)
  // A Next.js route group: parentheses are part of the path
  writeFileSync(join(path, 'app/(dashboard)/page.tsx'), page)
  writeFileSync(join(path, '.gitignore'), 'node_modules\n')
  execFileSync('git', ['init', '-b', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank' })
  return repo
}

test('roles become one change at exact values; a question holds Apply; a color used once stays a class', () => {
  const repo = app()
  const call = (data: unknown) => systemTool(repo, 'make_color_tokens', data, { author: 'Declar' }) as { id: string; roles: number; questions: number; stayClasses: string[] }
  assert.throws(() => call({ names: [{ value: 'red-500', name: 'danger' }] }), /used 1 time: a color used once or twice stays a class/)
  const made = call({ names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [{ value: 'white', text: 'a fill 2 times and text once: one token, or two?' }] })
  assert.deepEqual([made.roles, made.questions, made.stayClasses], [2, 1, ['red-500']])
  const proposal = store.workspace(repo).proposals.find(p => p.id === made.id)!
  const brand = proposal.changes.find(c => c.kind === 'token' && c.id === 'brand')
  assert.equal((brand as { value: { value: { components: number[] } } }).value.value.components.length, 3)
  const code = proposal.changes.filter(c => c.kind === 'code') as { id: string; value: { edits: { line: number; after: string }[] } }[]
  assert.deepEqual(code.map(c => c.id), ['app/globals.css', 'app/(dashboard)/page.tsx'])
  assert.match(code[0].value.edits.map(e => e.after).join('\n'), /--brand: oklch\(70\.5% 0\.213 47\.604\);[\s\S]*--color-ink: var\(--ink\);/)
  assert.equal(code[1].value.edits[1].after, '  <h1 className="text-brand hover:bg-brand/90">Hi</h1>')
  assert.throws(() => store.decideProposal(repo, made.id, 'apply'), /Answer the questions first/)
  // The person keeps white as a class: the same change, revised, and Apply writes the tokens, the stylesheet and the classes
  const revised = call({ id: made.id, names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [], keep: ['white'] })
  assert.equal(revised.id, made.id)
  store.decideProposal(repo, made.id, 'apply')
  assert.ok(store.readSystem(repo).system.tokens.ink)
  assert.match(readFileSync(join(repo.path, 'app/(dashboard)/page.tsx'), 'utf8'), /text-ink border-brand/)
  assert.match(readFileSync(join(repo.path, 'app/globals.css'), 'utf8'), /--color-brand: var\(--brand\);/)
})

test('an outside agent drafts one color with its own title and reason, and keeps its calls (sc-agent-draft)', () => {
  const repo = app('agent')
  const made = systemTool(repo, 'make_color_tokens', { names: [{ value: 'orange-500', name: 'accent' }], title: 'Brand orange as a token', why: 'You asked for a new call to action.' },
    { author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: ['search_system', 'read_code_only'] } }) as { id: string; stayClasses: string[] }
  const proposal = store.workspace(repo).proposals.find(p => p.id === made.id)!
  assert.equal(proposal.title, 'Brand orange as a token')
  assert.equal(proposal.rationale, 'You asked for a new call to action.')
  assert.deepEqual((proposal.origin as { calls?: string[] }).calls, ['search_system', 'read_code_only'])
  // Colors this change leaves alone aren't "stay classes": only one used once or twice is
  assert.deepEqual(made.stayClasses, ['red-500'])
})

test('two shades become one when the person asks: the class reads a token of another color, said in the title and why (test round 9, Dana and Theo)', () => {
  const repo = app('merge')
  const call = (data: object) => systemTool(repo, 'make_color_tokens', data, { author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } }) as { id: string }
  assert.throws(() => call({ names: [{ value: 'orange-500', name: 'brand' }], merge: [{ value: 'red-500', into: 'brand' }] }), /give a title and a why/)
  assert.throws(() => call({ title: 'T', why: 'W', merge: [{ value: 'red-500', into: 'nowhere' }] }), /isn’t a color token/)
  const { id } = call({ title: 'Red reads the brand', why: 'You asked for one color.', names: [{ value: 'orange-500', name: 'brand' }], merge: [{ value: 'red-500', into: 'brand' }] })
  const proposal = store.workspace(repo).proposals.find(p => p.id === id)!
  const after = proposal.changes.flatMap(c => c.kind === 'code' && c.value ? c.value.edits.map(e => e.after) : []).join('\n')
  assert.ok(!/red-500|orange-500/.test(after) && /-brand\b/.test(after), after)
  // Each merged color carries what it was and what it becomes, so the change page can show both (22 Dec: four blues went unlisted)
  const origin = proposal.origin as ColorRoles, [merged] = origin.merged!
  assert.equal(origin.merged!.length, 1)
  assert.deepEqual([merged.value, merged.into, merged.classes], ['red-500', 'brand', 1])
  assert.ok(merged.css && merged.intoCss && merged.css !== merged.intoCss, JSON.stringify(merged))
  assert.equal(merged.intoCss, origin.roles[0].css)
})

test('a colors change names only the stylesheet blocks it adds to: no .dark in an app without one (22 Dec)', () => {
  const repo = app('blocks'), sheet = join(repo.path, 'app/globals.css')
  const draft = (id: string) => { const p = store.workspace(repo).proposals.find(item => item.id === id)!, css = p.changes.find(c => c.kind === 'code' && c.id === 'app/globals.css'); return { origin: p.origin as ColorRoles, edits: css?.kind === 'code' ? css.value!.edits : [] } }
  const make = () => (systemTool(repo, 'make_color_tokens', { names: [{ value: 'orange-500', name: 'brand' }] }, { author: 'Declar' }) as { id: string }).id
  const all = [':root', '.dark', '@theme inline']
  const both = draft(make())
  assert.deepEqual(blocksOf(both.origin, both.edits), all)
  // One drafted before the blocks were kept is read from its edits
  assert.deepEqual(blocksOf({ ...both.origin, blocks: undefined }, both.edits), all)
  writeFileSync(sheet, "@import 'tailwindcss';\n:root {\n  --background: #ffffff;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n")
  const light = draft(make())
  assert.deepEqual(blocksOf(light.origin, light.edits), [':root', '@theme inline'])
  assert.deepEqual(blocksOf({ ...light.origin, blocks: undefined }, light.edits), [':root', '@theme inline'])
})

test('a class pointed at a token only the system holds brings the token into the stylesheet, with its Tailwind name (test round 9, Leo and Ines: pages lost their color)', () => {
  const repo = app('look')
  const color = (hex: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) })
  const look = store.draftProposal(repo, { title: 'Look', rationale: 'R.', changes: [{ kind: 'modes', id: 'modes', value: ['Light', 'Dark'] }, { kind: 'token', id: 'action.primary', value: { type: 'color', value: color('#533afd'), modes: { Dark: color('#8a7bff') }, description: '' } }] }, 'Declar')
  store.decideProposal(repo, look.id, 'apply')
  const { id } = systemTool(repo, 'make_color_tokens', { title: 'Orange reads the look', why: 'You asked for the look on your pages.', merge: [{ value: 'orange-500', into: 'action.primary' }] }, { author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } }) as { id: string }
  const sheet = store.workspace(repo).proposals.find(p => p.id === id)!.changes.find(c => c.kind === 'code' && c.id === 'app/globals.css')
  const lines = sheet?.kind === 'code' ? sheet.value!.edits.flatMap(e => e.after.split('\n')).map(l => l.trim()) : []
  assert.ok(lines.includes('--action-primary: #533afd;') && lines.includes('--action-primary: #8a7bff;') && lines.includes('--color-action-primary: var(--action-primary);'), lines.join('|'))
})

test('a hover keeps its own color: two shades of one button never become one token (test round 9, Gus and Theo)', async () => {
  const { hoverLost } = await import('../shared/color-roles.ts')
  assert.equal(hoverLost('className="bg-orange-600 hover:bg-orange-700"', 'className="bg-brand hover:bg-brand"'), 'bg-brand')
  assert.equal(hoverLost('className="bg-orange-600 hover:bg-orange-700"', 'className="bg-brand hover:bg-brand-strong"'), undefined)
  assert.equal(hoverLost('className="bg-red-500 hover:bg-red-500"', 'className="bg-danger hover:bg-danger"'), undefined, 'the same before too')
})

test('an agent searching finds a value no token holds, as code-only with its part, uses and files (D118 agent entry)', () => {
  const repo = app('search')
  const found = systemTool(repo, 'search_system', { query: 'orange' }, { author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } }) as { codeOnly?: { id: string; part: string; state: string; uses: number; usedIn: string[] }[] }
  assert.deepEqual(found.codeOnly?.map(v => [v.id, v.part, v.state, v.uses, v.usedIn]), [['orange-500', 'Color', 'code-only', 3, ['app/(dashboard)/page.tsx']]])
  const none = systemTool(repo, 'read_code_only', { part: 'Motion' }, { author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } }) as { state?: string }
  assert.equal(none.state, 'not-found')
})

// sc-std-publish: Publish names the version on the system file, the roles on the stylesheet, and the class edits as one group
test('Publish describes a colors change: version, roles, and the class edits in N files', async () => {
  const repo = app('publish')
  writeFileSync(join(repo.path, 'app/(dashboard)/second.tsx'), 'export default () => <p className="text-orange-500 bg-orange-500">x</p>\n')
  execFileSync('git', ['add', '-A'], { cwd: repo.path })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'app'], { cwd: repo.path })
  const made = systemTool(repo, 'make_color_tokens', { names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [], keep: ['white'] }, { author: 'Declar' }) as { id: string }
  store.decideProposal(repo, made.id, 'apply')
  const { previewPublish } = await import('../server/publish.ts')
  const preview = await previewPublish(repo)
  const rows = Object.fromEntries(preview.files.map(f => [f.path, f.what]))
  assert.match(rows['.declar/system.json'], /^version 2: \d+ colors?$/)
  assert.equal(rows['app/globals.css'], '2 roles under :root and .dark, and in @theme inline')
  assert.deepEqual(preview.files.filter(f => f.classes !== undefined).map(f => [f.path, f.classes]), [['app/(dashboard)/page.tsx', 6], ['app/(dashboard)/second.tsx', 2]])
})

// A first publish read "27 colors … · version 2: 35 colors": with nothing on GitHub yet, only the end result counts
test('a first publish says what the system holds in the end, not each version on the way', async () => {
  const repo = app('first-publish')
  execFileSync('git', ['rm', '-q', '--cached', '--ignore-unmatch', '.declar/system.json'], { cwd: repo.path })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'app'], { cwd: repo.path })
  const held = Object.values(store.readSystem(repo).system.tokens).filter(token => token.type === 'color').length
  const color = (components: number[]) => ({ type: 'color', value: { colorSpace: 'srgb', components } })
  const part = (name: string) => ({ kind: 'component', id: name.toLowerCase(), value: { name, description: '', source: '', example: '' } })
  store.decideProposal(repo, store.draftProposal(repo, { title: 'One', rationale: 'Test.', changes: [
    { kind: 'token', id: 'one', value: color([1, 0, 0]) }, { kind: 'token', id: 'two', value: color([0, 1, 0]) }, { kind: 'token', id: 'gone', value: color([0, 0, 1]) }, part('Button'), part('Card'), part('Input')
  ] }, 'T').id, 'apply')
  store.decideProposal(repo, store.draftProposal(repo, { title: 'Two', rationale: 'Test.', changes: [{ kind: 'token', id: 'gone', value: null }] }, 'T').id, 'apply')
  const made = systemTool(repo, 'make_color_tokens', { names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [], keep: ['white'] }, { author: 'Declar' }) as { id: string }
  store.decideProposal(repo, made.id, 'apply')
  const { previewPublish } = await import('../server/publish.ts')
  const file = (await previewPublish(repo)).files.find(f => f.path === '.declar/system.json')!
  const modes = store.readSystem(repo).system.modes ?? []
  assert.equal(file.what, (held + 4) + ' colors' + (modes.length > 1 ? ', Light and Dark' : '') + ' · 3 new components')
})

// Test round 8 (Priya, Elif): "turn the orange into tokens" joined a pending draft (D131); answering its questions revised that
// draft with the colors change alone, and the draft's own change was gone
test('answering a colors change folded into another draft keeps what that draft held', () => {
  const repo = app('folded')
  const tool = (name: string, data: unknown) => systemTool(repo, name, data, { author: 'Declar' }) as { id: string }
  const first = tool('propose_change', { title: 'Label buttons', rationale: 'You asked for it.', changes: [{ kind: 'guideline', id: 'note', value: { name: 'Note', body: 'Label every button.' } }] })
  const colors = tool('make_color_tokens', { names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [{ value: 'white', text: 'a fill 2 times and text once: one token, or two?' }] })
  store.foldIntoDraft(repo, first.id, colors.id, false, true)
  tool('make_color_tokens', { id: first.id, names: [{ value: 'orange-500', name: 'brand' }, { value: 'gray-900', name: 'ink' }], questions: [], keep: ['white'] })
  const draft = store.workspace(repo).proposals.find(p => p.id === first.id)!
  assert.deepEqual(draft.changes.filter(c => c.kind !== 'code').map(c => c.kind + ':' + c.id).sort(), ['guideline:note', 'token:brand', 'token:ink'])
  assert.ok(draft.changes.some(c => c.kind === 'code' && c.id === 'app/(dashboard)/page.tsx'))
  assert.equal(draft.title, 'Label buttons')
  store.decideProposal(repo, first.id, 'apply')
  assert.ok(store.readSystem(repo).system.guidelines.note)
})

// 22 Dec, on a real shadcn app: @theme inline means nothing to Tailwind 3, so the ten classes a cleanup renamed had no rule at all
test('an app on Tailwind 3 with no config to hold them is never given names, by Declar or by an outside agent', async () => {
  const { writesByHand } = await import('../server/standard.ts')
  const make = (name: string, files: Record<string, string>) => {
    const path = join(root, name)
    for (const [file, text] of Object.entries(files)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
    execFileSync('git', ['init', '-b', 'main'], { cwd: path })
    const repo = store.getRepo(path)
    store.initSystem(repo, { mode: 'blank' })
    return repo
  }
  const typed = 'export default () => <><i className="bg-[#24A0ED]" /><i className="bg-[#24A0ED]" /><i className="bg-[#24A0ED]" /></>\n'
  const root3 = ':root {\n  --background: 0 0% 100%;\n}\n'
  const cleanup = { colors: [], typed: [{ value: '#24A0ED', name: 'brand', uses: 'buttons' }] }
  const three = {
    says: make('three-says', { 'app/globals.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' + root3, 'app/page.tsx': typed }),
    asks: make('three-asks', { 'app/globals.css': '@tailwind utilities;\n' + root3, 'app/page.tsx': typed, 'package.json': '{"devDependencies":{"tailwindcss":"^3.4.17"}}' })
  }
  for (const repo of Object.values(three)) {
    assert.equal(writesByHand(repo), false)
    for (const context of [{ author: 'Declar' }, { author: 'Codex', origin: { kind: 'agent' as const, agent: 'Codex', calls: [] } }]) {
      assert.throws(() => systemTool(repo, 'make_cleanup', cleanup, context), context.origin ? /only for Declar’s own agent/ : /This app uses Tailwind 3 but has no Tailwind config file/)
      assert.throws(() => systemTool(repo, 'make_color_tokens', { names: [{ value: 'white', name: 'surface' }], questions: [] }, context), /This app uses Tailwind 3 but has no Tailwind config file/)
    }
    assert.equal(store.workspace(repo).proposals.length, 0)
    assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), typed)
  }
  // Tailwind 4 also takes a lone @tailwind utilities
  const four = make('four', { 'app/globals.css': '@tailwind utilities;\n' + root3, 'app/page.tsx': typed, 'package.json': '{"devDependencies":{"tailwindcss":"^4.1.0"}}' })
  assert.equal(writesByHand(four), true)
  systemTool(four, 'make_cleanup', cleanup, { author: 'Declar' })
  assert.equal(store.workspace(four).proposals.length, 1)
})

type Made = { id: string; roles: number; questions?: number; leftOut?: { value: string; why: string }[]; differentJobs?: number; stillTyped?: object }
const own = { author: 'Declar', cleanup: true }
const pageOf = (name: string, text: string) => {
  const repo = app(name)
  writeFileSync(join(repo.path, 'app/(dashboard)/page.tsx'), text)
  return { repo, clean: (colors: object[], typed: object[] = []) => systemTool(repo, 'make_cleanup', { colors, typed }, own) as Made, facts: () => (systemTool(repo, 'read_code_only', { part: 'Color' }, own) as { groups: { values: { key: string; left?: string; examples?: string[] }[] }[] }).groups.flatMap(g => g.values) }
}
const lines = (n: number, cls: string, tag = 'p') => ('  <' + tag + ' className="' + cls + '">x</' + tag + '>\n').repeat(n)
const pageWith = (...body: string[]) => 'export default () => <main>\n' + body.join('') + '</main>\n'
const orange = { value: 'orange-500', name: 'brand' }
test('a cleanup names what it can: a hex is the color it stands for, one that can’t be named doesn’t stop the rest, and nothing is asked', () => {
  const { repo, clean } = pageOf('cleanup-partial', pageWith(lines(3, 'text-orange-500'), lines(2, 'bg-white'), lines(1, 'text-white')))
  const made = clean([{ value: '#ff6900', name: 'brand' }, { value: '#123456', name: 'navy' }, { value: 'white', name: 'surface' }])
  assert.deepEqual([made.roles, made.questions, made.differentJobs, made.leftOut!.map(o => o.value)], [1, undefined, 1, ['#123456', 'white']])
  assert.match(made.leftOut![0].why, /isn’t one of Tailwind’s own colors in this app’s classes\. The ones that can get a name: [\w, -]*orange-500/)
  assert.match(made.leftOut![1].why, /^white is used for different jobs: fills 2, 1 text\./)
  store.decideProposal(repo, made.id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'app/(dashboard)/page.tsx'), 'utf8'), pageWith(lines(3, 'text-brand'), lines(2, 'bg-white'), lines(1, 'text-white')))
  // A name that doesn't fit is the agent's to change, not a reason to leave the color
  const other = pageOf('cleanup-names', pageWith(lines(3, 'text-orange-500'), lines(3, 'border-gray-900')))
  assert.throws(() => other.clean([orange, { value: 'gray-900', name: 'white' }]), /Pick another name/)
  assert.throws(() => systemTool(other.repo, 'make_color_tokens', { names: [orange], questions: [{ value: 'white', text: 'one or two?' }] }, own), /call make_cleanup, which asks nothing/)
})
test('the colors with different jobs are counted from the classes: a placeholder is text, a hover fill is a fill, and one used twice isn’t counted', () => {
  const { clean, facts } = pageOf('cleanup-jobs', pageWith(lines(2, 'text-gray-900 placeholder-gray-900'), lines(2, 'bg-orange-500 hover:bg-orange-500/90'), lines(2, 'bg-white'), lines(1, 'text-white'), lines(1, 'bg-red-500 text-red-500')))
  assert.deepEqual(facts().filter(v => v.left).map(v => v.key), ['white'])
  assert.equal(clean([orange]).differentJobs, 1)
})
test('a name has to be true in Light and in Dark: a color that shows in only one of them is left', () => {
  const pair = (light: string, dark: string) => pageOf('modes-' + light + dark, pageWith(lines(3, 'bg-' + light + ' dark:bg-' + dark)))
  const dark = pair('white', 'gray-900')
  assert.match(dark.facts().find(v => v.key === 'gray-900')!.left!, /^gray-900 shows only in Dark/)
  assert.throws(() => dark.clean([{ value: 'gray-900', name: 'panel' }]), /^Error: gray-900 shows only in Dark where it could be named: Light has another color/)
  assert.throws(() => pair('orange-500', 'gray-900').clean([orange]), /orange-500 shows only in Light/)
  // The same as a hex, in a longer variant (tailadmin-next, 23 Dec)
  const typed = pageOf('modes-typed', pageWith(lines(3, 'before:bg-white dark:before:bg-[#1E2635]')))
  assert.throws(() => typed.clean([], [{ value: '#1E2635', name: 'panel', uses: 'menus' }]), /#1e2635 shows only in Dark/i)
  // Shown in both, on one element or on two
  assert.equal(pair('orange-500', 'orange-500').clean([orange]).roles, 1)
  assert.equal(pageOf('modes-plain', pageWith(lines(3, 'bg-orange-500'))).clean([orange]).roles, 1)
})
test('a name keeps the meaning shadcn gives it: -foreground sits on a fill, and a popover is a fill', () => {
  const { clean } = pageOf('names-shadcn', pageWith(lines(3, 'text-orange-500')))
  assert.throws(() => clean([{ value: 'orange-500', name: 'success-foreground' }]), /success-foreground would say it is the text on a success fill, as shadcn uses it\. Pick another name, such as success\./)
  assert.throws(() => clean([{ value: 'orange-500', name: 'popover' }]), /popover says it is a fill, and orange-500 is used as text 3\. Pick another name/)
  assert.equal(clean([{ value: 'orange-500', name: 'muted-foreground' }]).roles, 1)
})
test('a color that fewer than half of its places can take is left; from half on it is named, and both tools say which places stay typed', () => {
  const half = (name: string, n: number) => {
    const made = pageOf(name, pageWith(lines(n, 'text-orange-500')))
    writeFileSync(join(made.repo.path, 'app/other.tsx'), 'export const B = ({ on }) => <i className={`text-gray-900 ${on ? "text-orange-500" : ""}`} />\n'.repeat(3))
    execFileSync('git', ['add', '-A'], { cwd: made.repo.path })
    return made
  }
  assert.throws(() => half('half-less', 2).clean([orange]), /^Error: Only 2 of the 5 places that use orange-500 can take a name/)
  const { repo, clean } = half('half-more', 3), places = [{ value: 'orange-500', places: ['app/other.tsx:1', 'app/other.tsx:2', 'app/other.tsx:3'] }]
  assert.deepEqual(clean([orange]).stillTyped, places)
  assert.deepEqual((systemTool(repo, 'make_color_tokens', { names: [orange] }, { author: 'Declar' }) as Made).stillTyped, places)
})
test('the agent sees where a color sits: the element, the file and its line', () => {
  const { facts } = pageOf('examples', pageWith(lines(3, 'mt-2 bg-gray-900 p-4', 'pre')))
  assert.deepEqual(facts().find(v => v.key === 'gray-900')!.examples, ['app/(dashboard)/page.tsx:2 <pre> <pre className="mt-2 bg-gray-900 p-4">x</pre>'])
})

const btn = (n: number, cls: string, words = 'Go') => ('  <button className="' + cls + '">' + words + '</button>\n').repeat(n)
test('the main color is the one the buttons are filled with, or none when that isn’t clear', async () => {
  const { mainColor } = await import('../server/standard.ts')
  const uses = (...keys: string[]) => keys.map(key => ({ key, value: '#000', uses: 9 })) as never
  const main = (text: string, more: { path: string; text: string }[] = []) => mainColor([{ path: 'app/page.tsx', text: pageWith(text) }, ...more], uses('blue-500', 'blue-600', 'red-600', 'pink-500', 'pink-600', 'gray-900', 'blue-100'))
  // The buttons' blue, not the more used one of the borders; a hover is another color
  assert.equal(main(btn(3, 'bg-blue-600 hover:bg-red-600') + lines(9, 'border-blue-500')), 'blue-600')
  assert.equal(main(btn(3, 'bg-gradient-to-r from-pink-500 to-blue-600')), 'pink-500')
  assert.equal(main('  <Link className="bg-blue-600">Go</Link>\n'.repeat(3)), 'blue-600')
  // Too few, a tie, only on delete buttons, a gray, a tint, and boxes that aren't clicked
  assert.equal(main(btn(2, 'bg-blue-600')), undefined)
  assert.equal(main(btn(4, 'bg-pink-600') + btn(4, 'bg-pink-500')), undefined)
  assert.equal(main(btn(5, 'bg-red-600', 'Delete')), undefined)
  assert.equal(main(btn(5, 'bg-gray-900') + btn(5, 'bg-blue-100')), undefined)
  assert.equal(main(lines(9, 'bg-blue-600')), undefined)
  // The app's own color leads, whatever it is called; an unused primary doesn't count
  for (const own of ['primary', 'ark-600', '[#7c3aed]']) assert.equal(main(btn(4, 'bg-blue-600') + btn(4, 'bg-' + own)), undefined)
  const button = { path: 'components/ui/button.tsx', text: 'const v = { variants: { default: "bg-primary text-white" } }\n' }
  assert.equal(main(btn(3, 'bg-blue-600'), [button]), 'blue-600')
  assert.equal(main(btn(3, 'bg-blue-600') + '  <Button>Go</Button>\n'.repeat(3), [button]), undefined)
})
test('the main color gets one name for fills, text and lines; a place kept by file and line stays, and it isn’t counted as left', () => {
  const body = [btn(4, 'bg-orange-500'), lines(2, 'text-orange-500', 'a'), lines(1, 'border-orange-500', 'input'), lines(1, 'bg-orange-500', 'Chart'), lines(2, 'bg-white'), lines(1, 'text-white')]
  const { repo, clean, facts } = pageOf('main-color', pageWith(...body))
  const fact = facts().find(v => v.key === 'orange-500') as unknown as { left?: string; main?: true; elsewhere: string[] }
  assert.deepEqual([fact.left, fact.main, fact.elsewhere.map(p => p.split(' <')[0])], [undefined, true, ['app/(dashboard)/page.tsx:8', 'app/(dashboard)/page.tsx:9']])
  assert.throws(() => clean([{ value: 'orange-500', name: 'warning' }]), /warning says it is a status, and orange-500 is the app’s main color/)
  const made = clean([{ value: 'orange-500', name: 'brand', keep: ['app/(dashboard)/page.tsx:9'] }])
  assert.deepEqual([made.roles, made.differentJobs], [1, 1])
  store.decideProposal(repo, made.id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'app/(dashboard)/page.tsx'), 'utf8'), pageWith(...body.map((b, i) => i < 3 ? b.replaceAll('orange-500', 'brand') : b)))
})
test('in the main color, a button or a link always gets the name, whatever is kept; a status or a chart beside it can stay', () => {
  const page = pageWith(btn(3, 'bg-orange-500'), lines(1, 'bg-orange-500', 'Badge'), '  <button className="bg-orange-500"><Icon className="text-orange-500" /></button>\n', lines(1, 'text-orange-500', 'Chart'))
  const { repo, clean } = pageOf('main-keep', page), file = 'app/(dashboard)/page.tsx'
  // The whole file kept, a button's line kept, and a place inside a button
  const made = clean([{ value: 'orange-500', name: 'brand', keep: [file, file + ':2', file + ':6'] }])
  store.decideProposal(repo, made.id, 'apply')
  assert.equal(readFileSync(join(repo.path, file), 'utf8'), pageWith(btn(3, 'bg-brand'), lines(1, 'bg-orange-500', 'Badge'), '  <button className="bg-brand"><Icon className="text-brand" /></button>\n', lines(1, 'text-orange-500', 'Chart')))
})
test('a name shadcn uses for a background never goes to a text color, nor its -foreground to a fill; primary can be both', () => {
  const text = pageOf('pairs-text', pageWith(lines(3, 'text-orange-500')))
  for (const name of ['muted', 'secondary', 'accent', 'card', 'popover', 'sidebar', 'sidebar-accent']) assert.throws(() => text.clean([{ value: 'orange-500', name }]), new RegExp(name + ' says it is a fill, and orange-500 is used as text 3\\. Pick another name'))
  assert.throws(() => pageOf('pairs-fill', pageWith(lines(3, 'bg-orange-500'))).clean([{ value: 'orange-500', name: 'muted-foreground' }]), /muted-foreground says it is a text color/)
  assert.equal(pageOf('pairs-muted', pageWith(lines(3, 'bg-orange-500'))).clean([{ value: 'orange-500', name: 'muted' }]).roles, 1)
  assert.equal(text.clean([{ value: 'orange-500', name: 'primary' }]).roles, 1)
})
test('what a cleanup left is counted by reason, from the code, each color once, also when nothing is drafted', async () => {
  const { leftBy } = await import('../server/standard.ts')
  const page = pageWith(lines(2, 'bg-white'), lines(1, 'text-white'), lines(3, 'bg-orange-500 dark:bg-gray-900'), lines(3, 'text-red-500'))
  const { repo, clean } = pageOf('left-by', page)
  assert.deepEqual(leftBy(repo), { jobs: 1, mode: 2, unnamed: 1 })
  const made = clean([{ value: 'red-500', name: 'danger' }])
  const origin = store.workspace(repo).proposals.find(p => p.id === made.id)!.origin as { leftBy?: object; jobs?: number }
  assert.deepEqual([origin.leftBy, origin.jobs], [{ jobs: 1, mode: 2 }, 1])
  // All in one mode says which; a class the code looks for by name is a risk; fewer than half of its places
  assert.deepEqual(leftBy(pageOf('left-dark', pageWith(lines(3, 'dark:text-red-500'))).repo), { mode: 1, all: 'Dark' })
  const risky = pageOf('left-risky', pageWith(lines(3, 'text-red-500')))
  writeFileSync(join(risky.repo.path, 'app/find.ts'), 'export const find = () => document.querySelector(".text-red-500")\n'); execFileSync('git', ['add', '-A'], { cwd: risky.repo.path })
  assert.deepEqual(leftBy(risky.repo), { risky: 1 })
  const half = pageOf('left-half', pageWith(lines(1, 'text-red-500')))
  writeFileSync(join(half.repo.path, 'app/c.tsx'), 'export const c = ["text-red-500", "text-red-500"]\n'); execFileSync('git', ['add', '-A'], { cwd: half.repo.path })
  assert.deepEqual(leftBy(half.repo), { half: 1 })
})
test('only a refusal because a color could look different counts as that; a color the agent kept back is left without a clear name', () => {
  // "bg-white bg-orange-500": white shows, and zest would sort after it and show instead
  const page = (white: string) => pageWith(lines(3, 'text-red-500'), lines(3, white + 'bg-orange-500'))
  const left = (name: string, white: string, keepLines: boolean) => {
    const { repo, clean } = pageOf(name, page(white)), file = 'app/(dashboard)/page.tsx', drawing = 'app/drawing.tsx'
    writeFileSync(join(repo.path, drawing), pageWith(lines(3, 'text-gray-900'))); execFileSync('git', ['add', '-A'], { cwd: repo.path })
    const made = clean([{ value: 'red-500', name: 'danger' }, { value: 'gray-900', name: 'sketch', keep: [drawing] }, { value: 'orange-500', name: 'zest', ...(keepLines ? { keep: [5, 6, 7].map(n => file + ':' + n) } : {}) }])
    assert.deepEqual(made.leftOut!.map(o => o.value), ['gray-900', 'orange-500'])
    return (store.workspace(repo).proposals.find(p => p.id === made.id)!.origin as { leftBy?: { risky?: number; unnamed?: number } }).leftBy
  }
  assert.deepEqual(left('left-kept', '', true), { unnamed: 2 })
  assert.deepEqual(left('left-beside', 'bg-white ', false), { unnamed: 2, risky: 1 })
})
test('a color typed as hex in classes 3 times or more is counted too, by the rules a cleanup names it by', async () => {
  const { leftBy } = await import('../server/standard.ts')
  assert.deepEqual(leftBy(pageOf('hex-dark', pageWith(lines(3, 'dark:bg-[#1E2635]'), lines(2, 'text-[#abcdef]'))).repo), { mode: 1, all: 'Dark' })
  // One of its places is in a class Declar can rename; and a hex that fills and writes is still one brand color
  const half = pageOf('hex-half', pageWith(lines(1, 'text-[#6A7282]'), lines(2, 'bg-[#9bdf26]'), lines(1, 'text-[#9BDF26]')))
  writeFileSync(join(half.repo.path, 'app/c.tsx'), 'export const c = ["text-[#6A7282]", "text-[#6a7282]"]\n'); execFileSync('git', ['add', '-A'], { cwd: half.repo.path })
  assert.deepEqual(leftBy(half.repo), { half: 1, unnamed: 1 })
  const made = half.clean([], [{ value: '#9BDF26', name: 'brand', uses: 'buttons' }])
  assert.deepEqual((store.workspace(half.repo).proposals.find(p => p.id === made.id)!.origin as { leftBy?: object }).leftBy, { half: 1 })
})
test('Check leaves out the typed colors a cleanup left, until it is undone or one is typed in more places', async () => {
  const { colorsNoName, colorsUnnamed, keepLeftColors } = await import('../server/standard.ts'), { shownCheck, runCheck } = await import('../server/check.ts')
  const file = 'app/(dashboard)/page.tsx', body = [lines(4, 'bg-[#9BDF26]'), lines(3, 'text-[#1E2635]'), lines(2, 'text-[#abcdef]')]
  const { repo, clean } = pageOf('no-name', pageWith(...body)), write = (...more: string[]) => writeFileSync(join(repo.path, file), readFileSync(join(repo.path, file), 'utf8').replace('</main>', more.join('') + '</main>'))
  assert.deepEqual(colorsNoName(repo), { count: 2, top: '#9bdf26', places: 4 })
  const made = clean([], [{ value: '#9BDF26', name: 'brand', uses: 'buttons' }])
  assert.deepEqual((store.workspace(repo).proposals.find(p => p.id === made.id)!.origin as ColorRoles).leftColors, [{ value: '#1e2635', places: 3 }])
  // Only once it is applied; undone, both count again
  assert.equal(colorsNoName(repo)!.count, 2)
  store.decideProposal(repo, made.id, 'apply'); assert.equal(colorsNoName(repo), undefined)
  const back = store.draftRevert(repo, made.id, 'You'); store.decideProposal(repo, back.id, 'apply'); assert.equal(colorsNoName(repo)!.count, 2)
  // A cleanup that named nothing keeps its list with the reply, and the page's last Check follows without a new one
  assert.equal(runCheck(repo).typed!.count, 2); keepLeftColors(repo); assert.equal(shownCheck(repo)!.typed, undefined)
  write(lines(1, 'text-[#1E2635]')); assert.deepEqual(shownCheck(repo)!.typed, { count: 1, top: '#1e2635', places: 4 })
  // A place in a class list outside a page file counts as one, as a cleanup's report counts it
  writeFileSync(join(repo.path, 'app/c.ts'), 'export const c = "text-[#1e2635]/50"\n'); execFileSync('git', ['add', '-A'], { cwd: repo.path })
  assert.equal(colorsUnnamed(repo).find(c => c.value === '#1e2635')!.places, 5)
})
test('a name that points at Tailwind’s own color still holds what its classes write', async () => {
  const { holdsExact } = await import('../shared/color-roles.ts')
  const origin = { kind: 'color-roles', roles: [{ name: 'primary', id: 'color.primary', value: 'blue-500', uses: '', classes: 11, css: '#3b82f6' }], questions: [] } as unknown as ColorRoles
  const of = (value: unknown, id = 'color.primary') => ({ kind: 'token' as const, id, value: { type: 'color' as const, value } }) as never
  assert.equal(holdsExact({ origin, changes: [of('{color.blue-500}')] }), true)
  assert.equal(holdsExact({ origin, changes: [of('{color.red-500}')] }), false, 'another color')
  assert.equal(holdsExact({ origin, changes: [of('{color.blue-500}'), of('{color.red-500}', 'color.blue-500')] }), false, 'the color it points at changes too')
})
