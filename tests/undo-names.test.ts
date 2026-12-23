// Undo stays away while newer code uses a name it would take out: a page written after a cleanup says bg-brand, and undoing the
// cleanup would leave it with no color (server/names-gone.ts, server/store.ts)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-undo-names-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
const { withSizes } = await import('../server/size-draft.ts')
const { proposalInput } = await import('../shared/system.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const shadow = '0 4px 12px rgba(0,0,0,0.15)'
const typed = 'bg-[#9BDF26] text-[11px] leading-[21px] rounded-[10px] p-[7px] border-[1.5px] ring-[1.5px] shadow-[0_4px_12px_rgba(0,0,0,0.15)]'
const page = 'export default () => <main>\n' + ('  <i className="' + typed + '" />\n').repeat(3) + '</main>\n'
const apps = {
  'Tailwind 4': { 'package.json': '{"dependencies":{"tailwindcss":"4.2.2"}}', 'src/index.css': '@import "tailwindcss";\n:root {\n  --ink: #000;\n}\n@theme inline {\n  --color-ink: var(--ink);\n}\n' },
  'Tailwind 3': { 'package.json': '{"dependencies":{"tailwindcss":"3.4.17"}}', 'src/index.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n@layer base {\n  :root {\n    --ink: 0 0% 0%;\n  }\n}\n', 'tailwind.config.js': "module.exports = {\n  content: ['./src/**/*.tsx'],\n  theme: { extend: { colors: { ink: 'hsl(var(--ink))' } } },\n}\n" }
}
let count = 0
/** An app cleaned up in every kind, one change for the colors and one for the rest */
function cleaned(kind: keyof typeof apps) {
  const path = join(root, 'app' + count++), files: Record<string, string> = { ...apps[kind], 'src/main.tsx': "import './index.css'\n", 'src/App.tsx': page }
  const put = (file: string, text: string) => { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }, read = (file: string) => readFileSync(join(path, file), 'utf8')
  for (const [file, text] of Object.entries(files)) put(file, text)
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path); store.initSystem(repo, { mode: 'blank' })
  const colors = (systemTool(repo, 'make_cleanup', { typed: [{ value: '#9BDF26', name: 'brand', uses: 'pills' }] }, { author: 'Declar' }) as { id: string }).id
  store.decideProposal(repo, colors, 'apply')
  const between = Object.fromEntries(Object.keys(files).map(file => [file, read(file)]))
  const draft = withSizes(Object.entries(between).filter(([file]) => file !== 'package.json').map(([path, text]) => ({ path, text })), [], { sheet: 'src/index.css', config: kind === 'Tailwind 3' ? 'tailwind.config.js' : undefined }, () => false, [{ value: shadow, name: 'popover' }])!
  const sizes = store.draftProposal(repo, proposalInput.parse({ title: 'Clean up sizes', rationale: 'x', changes: draft.changes }), 'Declar').id
  store.decideProposal(repo, sizes, 'apply')
  const undo = (id: string) => store.decideProposal(repo, store.draftRevert(repo, id, 'Declar').id, 'apply')
  return { path, repo, put, read, files, between, colors, sizes, undo, names: draft.names.filter(n => !n.own), take: (file: string) => rmSync(join(path, file)) }
}
const said = (file: string, name: string) => ({ message: file + ' uses ' + name + ' now, so undoing this would break it. Remove it there first, then undo.' })

for (const kind of Object.keys(apps) as (keyof typeof apps)[]) {
  test(kind + ': every kind of name is refused while a newer page uses it, and undone exactly once it doesn’t', () => {
    const app = cleaned(kind), { names, sizes } = app
    // Tailwind 4 has every line height and space in whole pixels itself, so a cleanup adds none there
    assert.deepEqual([...new Set(names.map(n => n.kind))].sort(), kind === 'Tailwind 4' ? ['corner', 'line', 'shadow', 'text'] : ['corner', 'leading', 'line', 'shadow', 'space', 'text'], JSON.stringify(names))
    for (const { kind: of, name } of names) {
      const cls = of === 'space' ? 'mx-' + name : name, uses = [cls, 'md:hover:' + cls, cls + '!', '!' + cls, ...(of === 'space' ? ['-' + cls, 'scroll-pt-' + name] : []), ...(of === 'text' ? [cls + '/6'] : []), ...(of === 'shadow' ? [cls + '/50'] : [])]
      for (const use of uses) {
        app.put('src/billing/page.tsx', 'export default () => <a className="flex ' + use + ' px-4">Pay</a>\n')
        assert.throws(() => store.draftRevert(app.repo, sizes, 'Declar'), said('src/billing/page.tsx', use.replace(/^.*:|^!|!$|\/\d+$/g, '').replace(/^-/, '')), use)
      }
    }
    assert.equal(store.proposalsOf(app.repo).some(p => p.revertOf), false, 'nothing waits half drafted')
    app.take('src/billing/page.tsx'); app.undo(sizes)
    for (const [file, text] of Object.entries(app.between)) assert.equal(app.read(file), text, file)
  })
  test(kind + ': a color, in every way the code can read it', () => {
    const app = cleaned(kind), { colors } = app, at = 'src/new/pay.'
    app.undo(app.sizes)
    const variable = '--brand'
    for (const [end, text, name] of [
      ['tsx', '<a className="hover:bg-brand/50" />', 'brand'], ['tsx', "cn('border-b-brand', on && 'x')", 'brand'], ['ts', 'export const look = `text-brand ${x}`', 'brand'],
      ['vue', '<template><a class="dark:from-brand" /></template>', 'brand'], ['css', '.pay { @apply p-2 bg-brand; }', 'brand'],
      ...(kind === 'Tailwind 4' ? [['css', '.pay { color: var(--brand) }', variable], ['tsx', '<a style={{ color: "var(--color-brand)" }} />', '--color-brand'], ['tsx', '<a className="bg-(--brand)" />', variable]] : [['css', '.pay { color: theme(colors.brand / 50%) }', 'brand']])
    ]) {
      app.put(at + end, (end === 'tsx' ? 'export const a = ' : '') + text + '\n')
      assert.throws(() => store.draftRevert(app.repo, colors, 'Declar'), said(at + end, name), text)
      app.take(at + end)
    }
    // A new use in a file the undo gives back stays in it, so it counts too
    const now = app.read('src/App.tsx')
    app.put('src/App.tsx', now + 'export const more = "bg-brand"\n')
    assert.throws(() => store.draftRevert(app.repo, colors, 'Declar'), said('src/App.tsx', 'brand'))
    app.put('src/App.tsx', now)
    app.undo(colors)
    for (const [file, text] of Object.entries(app.files)) assert.equal(app.read(file), text, file)
  })
  test(kind + ': likeness, comments and files of the undo itself refuse nothing', () => {
    const app = cleaned(kind)
    app.put('src/new.tsx', `import './text-brand.css'
// bg-brand was here, and var(--brand)
export const a = <a className="bg-brand-dark my-bg-brand text-brand-foreground text-2xs-wide mx-1.755 rounded-1.25lgx" style={{ '--brand': c }}>{/* text-2xs bg-brand */}</a>
/* shadow-popover */
`)
    app.put('src/text-brand.css', '/* var(--brand) */\n.x { color: var(--brand-dark); }\n.bg-brand-dark, .btn--brand { color: red; }\n')
    app.put('README.md', 'Use bg-brand and text-2xs.\n'); app.put('dist/app.js', 'x("bg-brand text-2xs")\n')
    app.undo(app.sizes); app.undo(app.colors)
    for (const [file, text] of Object.entries(app.files)) assert.equal(app.read(file), text, file)
  })
  test(kind + ': a use that comes between the undo’s draft and its Apply is caught', () => {
    const app = cleaned(kind), back = store.draftRevert(app.repo, app.sizes, 'Declar'), text = app.names.find(n => n.kind === 'text')!.name
    app.put('src/late.tsx', 'export const a = <a className="' + text + '" />\n')
    const css = app.read('src/index.css')
    assert.throws(() => store.decideProposal(app.repo, back.id, 'apply'), said('src/late.tsx', text))
    assert.equal(app.read('src/index.css'), css, 'nothing was written')
    app.take('src/late.tsx'); store.decideProposal(app.repo, back.id, 'apply')
  })
}
test('Tailwind’s own name, given another value for a while, is still there after the undo; so is one another stylesheet holds', () => {
  const path = join(root, 'stock'), css = '@import "tailwindcss";\n@theme {\n  --color-ink: #000;\n}\n'
  const put = (file: string, text: string) => { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  put('src/index.css', css); put('src/more.css', '@theme {\n  --color-brand: #111;\n}\n'); put('src/main.tsx', "import './index.css'\nimport './more.css'\nexport const a = <a className=\"text-sm rounded-lg bg-blue-600 bg-brand p-4\" />\n")
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path); store.initSystem(repo, { mode: 'blank' })
  const draft = store.draftProposal(repo, { title: 'Scale', rationale: 'x', changes: [{ kind: 'code', id: 'src/index.css', value: { edits: [{ line: 3, before: '  --color-ink: #000;', after: '  --color-ink: #000;\n  --text-sm: 13px;\n  --text-sm--line-height: 1.5;\n  --radius-lg: 9px;\n  --color-blue-600: #00f;\n  --color-brand: #222;' }] } }] }, 'Declar')
  store.decideProposal(repo, draft.id, 'apply')
  store.decideProposal(repo, store.draftRevert(repo, draft.id, 'Declar').id, 'apply')
  assert.equal(readFileSync(join(path, 'src/index.css'), 'utf8'), css)
})
test('Tailwind 4: a space and a line height added to @theme by hand', () => {
  const path = join(root, 'space'), css = '@import "tailwindcss";\n@theme {\n  --color-ink: #000;\n}\n'
  const put = (file: string, text: string) => { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  put('src/index.css', css); put('src/main.tsx', "import './index.css'\n")
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path); store.initSystem(repo, { mode: 'blank' })
  const draft = store.draftProposal(repo, { title: 'Names', rationale: 'x', changes: [{ kind: 'code', id: 'src/index.css', value: { edits: [{ line: 3, before: '  --color-ink: #000;', after: '  --color-ink: #000;\n  --spacing-card: 18px;\n  --leading-snugger: 1.3;' }] } }] }, 'Declar')
  store.decideProposal(repo, draft.id, 'apply')
  for (const cls of ['p-card', 'gap-x-card', 'min-w-card', 'leading-snugger', 'text-sm/snugger']) {
    put('src/new.tsx', 'export const a = <a className="' + cls + '" />\n')
    assert.throws(() => store.draftRevert(repo, draft.id, 'Declar'), said('src/new.tsx', cls))
  }
  put('src/new.tsx', 'export const a = <a className="bg-card rounded-card" />\n')
  store.decideProposal(repo, store.draftRevert(repo, draft.id, 'Declar').id, 'apply')
  assert.equal(readFileSync(join(path, 'src/index.css'), 'utf8'), css)
})

for (const kind of Object.keys(apps) as (keyof typeof apps)[]) {
  test(kind + ': lines added around the ones a change wrote stay, and the rest comes back exactly', () => {
    const app = cleaned(kind), was = app.read('src/App.tsx'), sheet = app.read('src/index.css')
    const added = (text: string) => text.replace('<main>\n', '<main>\n  <a href="/billing">Billing</a>\n').replace('</main>\n', '  <p>End</p>\n</main>\n')
    app.put('src/App.tsx', added(was)); app.put('src/index.css', '/* mine */\n' + sheet)
    app.undo(app.sizes)
    assert.equal(app.read('src/App.tsx'), added(app.between['src/App.tsx']))
    assert.equal(app.read('src/index.css'), '/* mine */\n' + app.between['src/index.css'])
    app.undo(app.colors)
    assert.equal(app.read('src/App.tsx'), added(page))
  })
  test(kind + ': a line edited, copied or taken out since stops the undo with the reason, and nothing is written', () => {
    const app = cleaned(kind), was = app.read('src/App.tsx'), one = was.split('\n')[1]
    for (const [what, text] of [
      ['edited', was.replace(one, one.replace('<i ', '<i id="mine" '))], ['copied', was.replace('<main>\n', '<main>\n' + one + '\n')], ['taken out', was.replace(one + '\n', '')],
      ['edited, with a line above', was.replace(one, one.replace('<i ', '<i id="mine" ')).replace('<main>\n', '<main>\n  <p>New</p>\n')],
    ]) {
      app.put('src/App.tsx', text)
      const sheet = app.read('src/index.css')
      assert.throws(() => store.draftRevert(app.repo, app.sizes, 'Declar'), what === 'copied' ? /^Error: src\/App\.tsx uses \S+ now, so undoing this would break it/ : { message: 'src/App.tsx was edited in the same place since, so undoing this could lose that edit. Nothing was changed. Remove that edit first, then undo.' }, what)
      assert.equal(app.read('src/App.tsx'), text); assert.equal(app.read('src/index.css'), sheet)
    }
  })
}

const lost = (file: string) => ({ message: file + ' was edited in the same place since, so undoing this could lose that edit. Nothing was changed. Remove that edit first, then undo.' })
test('The same block twice, only one of them the change’s own: the undo refuses, and never guesses', () => {
  const app = cleaned('Tailwind 4'), was = app.read('src/App.tsx'), one = was.split('\n')[1]
  // Someone copied a line the change wrote, and the lines moved: 4 in the file, 3 of them the change's. The new names are taken by hand
  // to the stylesheet, so nothing but the lines themselves can stop it
  for (const text of [was.replace('<main>\n', '<main>\n  <p>New</p>\n' + one + '\n'), was.replace('<main>\n', '<main>\n  <p>New</p>\n').replace('</main>\n', one + '\n</main>\n')]) {
    app.put('src/App.tsx', text)
    assert.throws(() => store.draftRevert(app.repo, app.sizes, 'Declar'), lost('src/App.tsx')); assert.equal(app.read('src/App.tsx'), text)
  }
})
test('Two files, only the second edited since: the first stays as it is too, and so do the system and the changes', () => {
  const path = join(root, 'two' + count++), put = (file: string, text: string) => { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }, read = (file: string) => readFileSync(join(path, file), 'utf8')
  for (const [file, text] of Object.entries({ ...apps['Tailwind 4'], 'src/main.tsx': "import './index.css'\n", 'src/A.tsx': page, 'src/B.tsx': page })) put(file, text)
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path); store.initSystem(repo, { mode: 'blank' })
  const id = (systemTool(repo, 'make_cleanup', { typed: [{ value: '#9BDF26', name: 'brand', uses: 'pills' }] }, { author: 'Declar' }) as { id: string }).id
  store.decideProposal(repo, id, 'apply')
  for (const [edited, other] of [['src/B.tsx', 'src/A.tsx'], ['src/A.tsx', 'src/B.tsx']]) {
    const good = read(edited), files = ['src/A.tsx', 'src/B.tsx', 'src/index.css', '.declar/system.json']
    put(edited, good.replace('<i ', '<i id="mine" ').replace('<main>\n', '<main>\n  <p>New</p>\n')); put(other, read(other).replace('<main>\n', '<main>\n  <p>Also new</p>\n'))
    const all = files.map(read), changes = JSON.stringify(store.proposalsOf(repo))
    assert.throws(() => store.draftRevert(repo, id, 'Declar'), lost(edited)); assert.deepEqual(files.map(read), all); assert.equal(JSON.stringify(store.proposalsOf(repo)), changes)
    put(edited, good)
  }
  // Edited after the undo was drafted, before its Apply: nothing is written there either
  const undo = store.draftRevert(repo, id, 'Declar').id; put('src/B.tsx', read('src/B.tsx').replace('<i ', '<i id="mine" '))
  const all = ['src/A.tsx', 'src/B.tsx', 'src/index.css', '.declar/system.json'].map(read)
  assert.throws(() => store.decideProposal(repo, undo, 'apply')); assert.deepEqual(['src/A.tsx', 'src/B.tsx', 'src/index.css', '.declar/system.json'].map(read), all)
})
