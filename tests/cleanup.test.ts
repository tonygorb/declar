import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { colorRolesDraft, type Swap } from '../shared/color-roles.ts'
import { classSwapper } from '../server/class-colors.ts'

// One file as the whole app
const swapClasses: Swap = (source, names) => classSwapper([source])(source, names)
const root = mkdtempSync(join(tmpdir(), 'declar-cleanup-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

// D124 (sc-clean-change), colors only since 23 Dec (the maintainer: "so we wont break their apps"): names for the colors classes write, at
// the same values, and nothing else in the app's code
const sheet = { path: 'src/app/globals.css', text: ':root {\n  --background: #fff;\n}\n.dark {\n  --background: #000;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n' }
const share = { path: 'src/app/share.tsx', text: [
  'export function Share() {',
  '  return <div>',
  '    <button type="submit" onClick={send} className="rounded-full text-[11px] bg-[#9BDF26]">Made with</button>',
  '    <Logo color="#9bdf26" />',
  '    <p className={cn("hover:text-[#9bdf26]/50", on && "border-[#9BDF26]!")}>a</p>',
  '  </div>',
  '}'].join('\n') }
const typed = { value: '#9BDF26', name: 'brand', uses: 'logo and pill' }

test('colors typed out in classes get a name and one home; everything else on the line stays', () => {
  const { draft, origin } = colorRolesDraft(swapClasses, { clean: true, names: [], questions: [], typed: [typed], title: 'Clean up share' }, [], [sheet, share], sheet, ['Light', 'Dark'], () => false)
  const code = Object.fromEntries(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits]] : []))
  assert.deepEqual(code['src/app/globals.css'].map(e => e.after.split('\n').slice(1)), [['  --brand: #9BDF26;'], ['  --brand: #9BDF26;'], ['  --color-brand: var(--brand);']])
  assert.deepEqual(code['src/app/share.tsx'].map(e => e.line + ' ' + e.after.trim()), [
    '3 <button type="submit" onClick={send} className="rounded-full text-[11px] bg-brand">Made with</button>',
    '5 <p className={cn("hover:text-brand/50", on && "border-brand!")}>a</p>'])
  assert.deepEqual(origin.roles.map(r => [r.name, r.value, r.classes, r.typed]), [['brand', '#9BDF26', 3, true]])
  assert.deepEqual([origin.clean, origin.left], [true, 1])
  assert.doesNotMatch(draft.rationale, /moves|on your screens/)
  const brand = draft.changes.find(c => c.kind === 'token' && c.id === 'brand')
  assert.ok(brand?.kind === 'token' && brand.value?.modes?.Dark, 'the same value in every mode')
})

// The safety check of 22 Dec: each of these was accepted, and each could change or break the app
const colors = new Map([['[#9bdf26]', 'brand'], ['orange-500', 'brand']])
const same = (text: string, path = 'app/page.tsx') => { const out = swapClasses({ path, text }, colors); assert.equal(out.text, text, text); assert.equal(out.swapped.size, 0) }
test('a color anywhere but a class is never changed', () => {
  for (const line of [
    'ctx.fillStyle = "#9BDF26"', 'const soft = "#9BDF26" + "80"', 'if (user.color === "#9BDF26") mark()', 'db.save({ color: "#9BDF26" })',
    'const [r, g, b] = hexToRgb("#9BDF26")', 'export const viewport = { themeColor: "#9BDF26" }', 'const s = `1px solid #9BDF26`',
    'const a = <input type="color" defaultValue="#9BDF26" />', 'const a = <Logo color="#9BDF26" style={{ color: "#9BDF26" }} />',
    // A class that isn't known to be one, or is compared, looked up, called with, or joined to something else
    'const map = { hot: "bg-orange-500" }', 'const a = <i className={x === "bg-orange-500" ? "p-1" : "p-2"} />', 'const a = <i className={looks["bg-orange-500"]} />',
    'const a = <i className={pick("bg-orange-500")} />', 'const a = <i className={"bg-orange-500" + shade} />', 'const a = <i className={`bg-orange-500${shade} bg-${name}-500`} />',
    'const a = <code>text-orange-500</code>', 'const sample = \'<p className="text-orange-500">\'', 'const a = <p title="bg-orange-500" />', '// className="bg-orange-500"',
    'const a = <i className="bg-orange-5000 my-bg-orange-500 bg-[#9BDF2680]" />', 'this file { does not parse className="bg-orange-500"']) same(line)
  same('export const c = "bg-[#9BDF26]"', 'lib/colors.ts')
  same('<pre class="x"><i class="bg-orange-500"></i></pre><!-- <i class="bg-orange-500"> --><script>const a = \'<i class="bg-orange-500">\'</script>', 'index.html')
})
test('an email, a share image and a native app read no stylesheet, so their classes stay', () => {
  const line = '<i className="bg-orange-500" />'
  for (const from of ['@react-email/components', 'next/og', '@vercel/og', 'react-native']) same('import { X } from "' + from + '"\nexport default () => ' + line)
  same('export default () => ' + line, 'src/emails/welcome.tsx')
})
test('a class is changed where it is one: attributes, cn and cva, variants, opacity and !important', () => {
  const swap = (text: string, path = 'a.tsx') => swapClasses({ path, text }, colors).text
  assert.equal(swap('const v = cva("text-orange-500", { variants: { size: { a: "dark:hover:bg-orange-500/50" } } })'), 'const v = cva("text-brand", { variants: { size: { a: "dark:hover:bg-brand/50" } } })')
  assert.equal(swap('const a = <i className={`p-1 ${on ? "!bg-orange-500" : "bg-[#9BDF26]/[0.5]"} text-orange-500 `} />'), 'const a = <i className={`p-1 ${on ? "!bg-brand" : "bg-brand/[0.5]"} text-brand `} />')
  assert.equal(swap('<template><i class="bg-orange-500 p-1"></i></template>', 'a.vue'), '<template><i class="bg-brand p-1"></i></template>')
})

// 23 Dec: Tailwind 4 writes classes in the order of their names and the last one shows, so a new name can change the winner
test('a class whose new name would change which color shows is left as it is', () => {
  const swap = (text: string, ...more: { path: string; text: string }[]) => { const file = { path: 'app/page.tsx', text }; return classSwapper([file, ...more])(file, colors).text }
  // Orange wins over gray by name; brand would lose
  for (const text of ['<i className={`bg-gray-100 ${on ? "bg-orange-500" : ""}`} />', '<i className={clsx("bg-gray-100", on && "bg-orange-500")} />', '<i className={"bg-gray-100 " + (on ? "bg-orange-500 " : " ")} />', '<i className="bg-gray-100 bg-orange-500" />']) assert.equal(swap(text), text)
  // Never both at once, another part of the element, or the same order as before
  assert.equal(swap('<i className={on ? "bg-gray-100" : "bg-orange-500"} />'), '<i className={on ? "bg-gray-100" : "bg-brand"} />')
  assert.equal(swap('<i className="bg-gray-100 text-orange-500 hover:bg-orange-500" />'), '<i className="bg-gray-100 text-brand hover:bg-brand" />')
  assert.equal(swap('<i className={clsx("bg-white", on && "bg-orange-500")} />'), '<i className={clsx("bg-white", on && "bg-brand")} />')
  assert.equal(swap('<i className="text-[11px] text-[#9BDF26] text-sm" />'), '<i className="text-[11px] text-brand text-sm" />')
  // Classes given from elsewhere can hold any color the app writes
  const box = { path: 'ui/box.tsx', text: 'export function Box({ className }) { return <div className={"bg-gray-100 " + className} /> }' }
  assert.equal(swap('<Box className="bg-orange-500" />', box), '<Box className="bg-orange-500" />')
  assert.equal(swap('<i className={"bg-orange-500 " + className} />', box), '<i className={"bg-orange-500 " + className} />')
  // An icon from a package brings no color of the app's
  assert.equal(swap('<Check className="bg-orange-500" />', box), '<Check className="bg-brand" />')
  // tailwind-merge keeps the last color given, whatever its name
  const cn = { path: 'lib/utils.ts', text: "import { twMerge } from 'tailwind-merge'\nexport function cn(...i) { return twMerge(clsx(i)) }" }
  const card = { path: 'ui/card.tsx', text: 'export function Box({ className }) { return <div className={cn("bg-gray-100", className)} /> }' }
  assert.equal(swap('<i className={cn("bg-gray-100", on && "bg-orange-500")} />', cn), '<i className={cn("bg-gray-100", on && "bg-brand")} />')
  assert.equal(swap('<Box className="bg-orange-500" />', cn, card), '<Box className="bg-brand" />')
  assert.equal(swap('<Box className="bg-orange-500" />', cn, box), '<Box className="bg-orange-500" />')
})
test('a color whose class the code looks for by name is refused', () => {
  const draft = (more: string) => () => colorRolesDraft(classSwapper([share]), { names: [], questions: [], typed: [typed] }, [], [sheet, share, { path: 'a.ts', text: more }], sheet, [], () => false)
  for (const more of ["document.querySelector('.bg-\\\\[\\\\#9BDF26\\\\]')", "el.classList.add('bg-[#9BDF26]')", "if (el.className.includes('bg-[#9BDF26]')) go()"]) assert.throws(draft(more), /looks for the class/, more)
  assert.doesNotThrow(draft("const other = 'bg-[#9BDF26]'"))
})

test('a typed color the system already has reads that token; one that differs in a mode is refused', () => {
  const have = { path: 'src/app/globals.css', text: ':root {\n  --lime: #9bdf26;\n}\n@theme inline {\n  --color-lime: var(--lime);\n}\n' }
  const draft = (dark: string) => colorRolesDraft(swapClasses, { clean: true, names: [], questions: [], typed: [{ ...typed, name: 'lime' }] }, [], [have, share], have, ['Light', 'Dark'], name => name === 'lime', (name, mode) => name === 'lime' ? mode === 'Dark' ? dark : '#9bdf26' : undefined)
  const { draft: made, origin } = draft('#9BDF26')
  assert.deepEqual(made.changes.map(c => c.kind + ' ' + c.id), ['code src/app/share.tsx'])
  assert.deepEqual(origin.roles.map(r => [r.name, r.classes, r.had]), [['lime', 3, true]])
  assert.throws(() => draft('#88CC11'), /isn’t #9BDF26 in every mode/)
})

test('names Tailwind uses itself, or the app already has as a class, are refused', () => {
  const name = (name: string, more = '') => () => colorRolesDraft(swapClasses, { names: [], questions: [], typed: [{ ...typed, name }] }, [], [sheet, { ...share, text: share.text + more }], sheet, [], () => false)
  for (const word of ['white', 'black', 'transparent', 'current', 'center', 'left', 'sm', 'base', 'solid', 'none', 'spacing', 'red-500', 'clip-soft', 'x-line']) assert.throws(name(word), /is a word Tailwind uses itself/, word)
  assert.throws(name('brand', '\nconst a = <i className="text-brand" />'), /already has a class named brand/)
  for (const word of ['brand', 'ink-muted', 'surface-subtle', 'danger', 'success']) assert.doesNotThrow(name(word), word)
})

function app(name: string, files: Record<string, string>) {
  const path = join(root, name)
  for (const [file, text] of Object.entries(files)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank' })
  return repo
}
const css = '@import "tailwindcss";\n:root {\n  --bg: #fff;\n}\n@theme inline {\n  --color-bg: var(--bg);\n}\n'
const button = '    <button type="submit" onClick={send} disabled={busy} ref={r} {...props} aria-label="Save" className="bg-[#9BDF26]">Save</button>'
const page = 'export default () => <form>\n' + button + '\n    <a href="/x" className="bg-[#9BDF26] px-3">Go</a><i className="text-[11px]" />\n</form>\n'
const own = { author: 'Declar' }
test('no agent can send a button, an input, a link, a text size or a component edit through the cleanup, or a page edit by another way', () => {
  const repo = app('refused', { 'app/globals.css': css, 'app/page.tsx': page, 'lib/pay.ts': 'export const price = 10\n' })
  const edit = { path: 'app/page.tsx', line: 2, before: button, after: '    <Button>Delete</Button>' }
  const pay = { line: 1, before: 'export const price = 10', after: 'export const price = 1' }
  for (const extra of [
    { copies: [{ title: 'x', where: 'y', into: 'Button', edits: [edit] }] },
    { component: [{ path: 'lib/pay.ts', what: 'w', unit: 'u', edits: [pay] }] },
    { sizes: [{ value: 'text-[11px]', name: 'caption' }] }])
    assert.throws(() => systemTool(repo, 'make_cleanup', { typed: [typed], ...extra }, own), /[Uu]nrecognized/)
  for (const [id, change] of [['app/page.tsx', edit], ['lib/pay.ts', pay]] as const)
    assert.throws(() => systemTool(repo, 'propose_change', { title: 't', rationale: 'r', changes: [{ kind: 'code', id, value: { edits: [{ line: change.line, before: change.before, after: change.after }] } }] }, own), /can only edit a CSS, SCSS or Less file/)
  // The colors tool drops what isn't its own
  const made = systemTool(repo, 'make_cleanup', { typed: [typed] }, own) as { id: string; classesNamed: number }
  assert.equal(made.classesNamed, page.split('bg-[#9BDF26]').length - 1, 'the number told is the number of classes edited')
  store.decideProposal(repo, made.id, 'apply')
  const now = readFileSync(join(repo.path, 'app/page.tsx'), 'utf8')
  assert.equal(now, page.replaceAll('bg-[#9BDF26]', 'bg-brand'))
  assert.equal(readFileSync(join(repo.path, 'lib/pay.ts'), 'utf8'), 'export const price = 10\n')
  // Revert gives every file back as it was
  store.decideProposal(repo, store.draftRevert(repo, made.id, 'Declar').id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), page)
  assert.equal(readFileSync(join(repo.path, 'app/globals.css'), 'utf8'), css)
})
test('an app with no Tailwind stylesheet gets no new names: another tool may read its classes', () => {
  const repo = app('none', { 'app/globals.css': ':root {\n  --bg: #fff;\n}\n', 'app/page.tsx': page })
  assert.throws(() => systemTool(repo, 'make_cleanup', { typed: [typed] }, own), /No stylesheet here starts Tailwind 4/)
})
test('an app that starts Tailwind in two stylesheets gets no new names: a page may load the one without them', () => {
  const repo = app('two', { 'a/globals.css': css, 'a/page.tsx': page, 'b/globals.css': css })
  assert.throws(() => systemTool(repo, 'make_cleanup', { typed: [typed] }, own), /in more than one stylesheet/)
  assert.throws(() => systemTool(repo, 'make_color_tokens', { names: [{ value: 'white', name: 'paper' }] }, own), /in more than one stylesheet/)
})
test('a cleanup drafted before it kept to colors can’t be applied, even when it holds only code', () => {
  const repo = app('older', { 'app/globals.css': css, 'app/page.tsx': page })
  const token = { kind: 'token' as const, id: 'brand', value: { type: 'color' as const, value: { colorSpace: 'srgb', components: [0, 0, 0] } } }
  const code = { kind: 'code' as const, id: 'app/page.tsx', value: { edits: [{ line: 2, before: button, after: '<Button>Delete</Button>' }] } }
  for (const change of [token, code]) {
    const draft = store.draftProposal(repo, { title: 'Clean up', rationale: 'x', changes: [change] } as never, 'Declar', undefined, { kind: 'color-roles', roles: [], questions: [], stay: [], copies: [] } as never)
    assert.throws(() => store.decideProposal(repo, draft.id, 'apply'), /drafted by an older version/)
  }
  assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), page)
})
test('Apply and Undo note the stylesheet to touch where Next’s dev server kept styles; another app gets no note', () => {
  const noted = (name: string, next: boolean) => {
    const repo = app(name, { 'app/globals.css': css, 'app/page.tsx': page }); if (next) mkdirSync(join(repo.path, '.next/dev'), { recursive: true })
    const id = (systemTool(repo, 'make_cleanup', { typed: [typed] }, own) as { id: string }).id, of = (id: string) => store.proposalsOf(repo).find(p => p.id === id)!
    store.decideProposal(repo, id, 'apply')
    const back = store.draftRevert(repo, id, 'Declar').id
    assert.equal(of(back).stylesKept, undefined); store.decideProposal(repo, back, 'apply')
    assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), page)
    return [of(id).stylesKept, of(back).stylesKept]
  }
  assert.deepEqual(noted('styles-kept', true), ['app/globals.css', 'app/globals.css'])
  assert.deepEqual(noted('no-next', false), [undefined, undefined])
})
test('a cleanup that only points classes at tokens the system has asks no questions, and still waits for the system it was drafted on', () => {
  const lime = { type: 'color' as const, value: { colorSpace: 'srgb', components: [155 / 255, 223 / 255, 38 / 255], hex: '#9bdf26' } }
  const repo = app('reuse', { 'app/globals.css': css.replace('--bg: #fff;', '--bg: #fff;\n  --lime: #9bdf26;').replace('--color-bg: var(--bg);', '--color-bg: var(--bg);\n  --color-lime: var(--lime);'), 'app/page.tsx': page })
  const set = (value: unknown) => store.decideProposal(repo, store.draftProposal(repo, { title: 't', rationale: 'r', changes: [{ kind: 'token', id: 'lime', value }] } as never, 'Declar').id, 'apply')
  set(lime)
  const input = { typed: [{ ...typed, name: 'lime' }] }
  assert.throws(() => systemTool(repo, 'make_cleanup', { ...input, questions: [{ value: '#9BDF26', text: 'Is it the brand?' }] }, own), /questions/)
  const plain = systemTool(repo, 'make_cleanup', input, own) as { id: string }
  set({ ...lime, value: { colorSpace: 'srgb', components: [1, 0, 0], hex: '#ff0000' } })
  assert.throws(() => store.decideProposal(repo, plain.id, 'apply'), /The system changed since/)
  assert.equal(readFileSync(join(repo.path, 'app/page.tsx'), 'utf8'), page)
})

// 22 Dec, Declar on its own code: :root on one line got its new lines after the closing brace, which broke the rule under it
const apply = (css: string, edits: { line: number; before: string; after: string }[]) => {
  const lines = css.split('\n')
  for (const edit of [...edits].sort((a, b) => b.line - a.line)) { assert.equal(lines[edit.line - 1], edit.before); lines[edit.line - 1] = edit.after }
  return lines.join('\n')
}
const clean = (css: string, more: { path: string; text: string }[] = []) => {
  const file = { path: 'app.css', text: css }
  const { draft } = colorRolesDraft(swapClasses, { names: [], questions: [], typed: [{ value: '#9BDF26', name: 'brand', uses: 'logo' }] }, [], [file, share, ...more], file, ['Light', 'Dark'], () => false)
  const change = draft.changes.find(c => c.kind === 'code' && c.id === 'app.css')
  return apply(css, change?.kind === 'code' ? change.value!.edits : []).replace('\n\n@theme inline {\n  --color-brand: var(--brand);\n}', '')
}

test('new lines go inside :root however it is written, and every other rule stays as it was', () => {
  const after = 'html, body { margin: 0; }\n'
  assert.equal(clean(':root { --a: 1px; }\n' + after), ':root { --a: 1px;\n  --brand: #9BDF26;\n}\n' + after)
  assert.equal(clean(':root{--a:1px}html{margin:0}\n'), ':root{--a:1px;\n  --brand: #9BDF26;\n}html{margin:0}\n')
  assert.equal(clean(':root{--a:1px}.dark{--a:2px}\n'), ':root{--a:1px;\n  --brand: #9BDF26;\n}.dark{--a:2px;\n  --brand: #9BDF26;\n}\n')
  assert.equal(clean(':root {\n  --a: 1px;\n  --b: 2px\n}\n' + after), ':root {\n  --a: 1px;\n  --b: 2px;\n  --brand: #9BDF26;\n}\n' + after)
  assert.equal(clean(':root {\n  --a: 1px; }\n' + after), ':root {\n  --a: 1px;\n  --brand: #9BDF26;\n}\n' + after)
  // A brace or a semicolon in a comment or a string is text; the comment after the last value stays beside it
  assert.equal(clean(':root {\n  --a: "}"; /* } ; */\n}\n' + after), ':root {\n  --a: "}"; /* } ; */\n  --brand: #9BDF26;\n}\n' + after)
})

test('a name the code already uses as a variable is refused', () => {
  assert.throws(() => clean(':root { --a: 1px; }\nbody { color: var(--brand); }\n'), /The code already uses --brand/)
})

test('a change is written whole or not at all: a file that can\u2019t be written puts the others back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-whole-')), a = join(dir, 'a.css'), b = join(dir, 'b.css'), fresh = join(dir, 'new.css')
  writeFileSync(a, 'a'); writeFileSync(b, 'b'); chmodSync(b, 0o444)
  assert.throws(() => store.putCode(new Map([[fresh, 'n'], [a, 'A'], [b, 'B']])), /couldn’t write b\.css: it’s read-only\. Nothing was changed\./)
  assert.equal(readFileSync(a, 'utf8') + readFileSync(b, 'utf8') + existsSync(fresh), 'abfalse')
  chmodSync(b, 0o644)
  assert.throws(() => store.putCode(new Map([[a, 'A'], [fresh, 'n']]), () => { throw new Error('no system file') }), /no system file/)
  assert.equal(readFileSync(a, 'utf8') + existsSync(fresh), 'afalse')
  store.putCode(new Map<string, string | null>([[fresh, 'n'], [a, 'A'], [b, null]]))
  assert.equal(readFileSync(a, 'utf8') + readFileSync(fresh, 'utf8') + existsSync(b), 'Anfalse')
  rmSync(dir, { recursive: true, force: true })
})

test('where Next’s dev server has run, a stylesheet changed with other files changes once more a moment later, and ends exact', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-next-'))), sheet = join(dir, 'app.css'), page = join(dir, 'page.tsx'), write = () => store.putCode(new Map([[sheet, 'b{}'], [page, 'new']]))
  const back = () => { writeFileSync(sheet, 'a{}'); writeFileSync(page, 'old') }, later = () => new Promise(r => setTimeout(r, 1700))
  back(); mkdirSync(join(dir, '.git')); write()
  assert.equal(readFileSync(sheet, 'utf8'), 'b{}', 'no such server: written once')
  back(); mkdirSync(join(dir, '.next/dev'), { recursive: true }); write()
  assert.equal(readFileSync(sheet, 'utf8'), 'b{}\n'); assert.equal(readFileSync(page, 'utf8'), 'new')
  await later(); assert.equal(readFileSync(sheet, 'utf8'), 'b{}')
  back(); write(); writeFileSync(sheet, 'mine'); await later()
  assert.equal(readFileSync(sheet, 'utf8'), 'mine', 'what the person wrote since stays')
  back(); assert.throws(() => store.putCode(new Map([[sheet, 'b{}'], [page, 'new']]), () => { throw new Error('no') }), /no/); await later()
  assert.equal(readFileSync(sheet, 'utf8'), 'a{}'); assert.equal(readFileSync(page, 'utf8'), 'old')
})

test('that empty line never outlives the next thing Declar does, and never costs anyone an edit', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'declar-settle-'))), path = join(dir, 'app.css'), page = join(dir, 'page.tsx'), first = '/* ä */\na { color: red }\n\n', later = () => new Promise(r => setTimeout(r, 1700))
  const repo = { id: 'settle', path: dir, name: 'settle' } as Parameters<typeof store.codeEdits>[0]
  const line = (id: string, at: number, before: string, after: string) => ({ kind: 'code' as const, id, value: { edits: [{ line: at, before, after }] } })
  const go = [line('app.css', 2, 'a { color: red }', 'a { color: var(--c) }\nb {}'), line('page.tsx', 1, 'old', 'new')], undo = [line('app.css', 2, 'a { color: var(--c) }\nb {}', 'a { color: red }'), line('page.tsx', 1, 'new', 'old')]
  const put = (changes: typeof go) => store.putCode(store.codeEdits(repo, changes)), now = () => readFileSync(path), start = () => { writeFileSync(path, first); writeFileSync(page, 'old') }
  mkdirSync(join(dir, '.git')); mkdirSync(join(dir, '.next/dev'), { recursive: true })
  const applied = Buffer.from(first.replace('a { color: red }', 'a { color: var(--c) }\nb {}')), original = Buffer.from(first)
  start(); put(go); assert.ok(now().equals(Buffer.concat([applied, Buffer.from('\n')])), 'the line waits')
  put(undo); await later(); assert.ok(now().equals(original), 'Undo right after Apply: the same bytes')
  for (let i = 0; i < 3; i++) { put(go); put(undo) }
  await later(); assert.ok(now().equals(original), 'again and again: the same bytes')
  // A second Apply, with other files and alone
  put(go); put([line('app.css', 3, 'b {}', 'c {}'), line('page.tsx', 1, 'new', 'newer')]); await later()
  assert.ok(now().equals(Buffer.from(applied.toString().replace('b {}', 'c {}'))), 'a second Apply: only its own change')
  start(); put(go); put([line('app.css', 3, 'b {}', 'c {}')]); assert.ok(now().equals(Buffer.from(applied.toString().replace('b {}', 'c {}'))), 'the stylesheet alone: exact at once')
  await later(); assert.ok(now().equals(Buffer.from(applied.toString().replace('b {}', 'c {}'))))
  // Someone else's edit stays, byte for byte, through the wait and through Undo
  start(); put(go); const theirs = Buffer.from(now().toString().replace('/* ä */', '/* mine */')); writeFileSync(path, theirs)
  await later(); assert.ok(now().equals(theirs), 'their edit stays')
  start(); put(go); writeFileSync(path, theirs); put(undo); await later()
  assert.ok(now().equals(Buffer.from(theirs.toString().replace('a { color: var(--c) }\nb {}', 'a { color: red }'))), 'Undo right after their edit keeps it')
  // A second change that can't be written puts back the file without the line
  start(); put(go); assert.throws(() => store.putCode(store.codeEdits(repo, undo), () => { throw new Error('no') }), /no/); await later()
  assert.ok(now().equals(applied), 'a failed Undo leaves what was applied, exact')
  // Closing Declar in that moment
  start(); const script = 'process.env.DECLAR_DATA_DIR=' + JSON.stringify(join(dir, 'data')) + ';const s=await import(' + JSON.stringify(new URL('../server/store.ts', import.meta.url).href) + ');s.putCode(new Map([[' + JSON.stringify(path) + ',"x{}"],[' + JSON.stringify(page) + ',"new"]]));'
  for (const end of ['process.exit()', ...process.platform === 'win32' ? [] : ['process.kill(process.pid,"SIGTERM");await new Promise(r=>setTimeout(r,1000))']]) {
    try { execFileSync(process.execPath, ['--input-type=module', '-e', script + end], { stdio: 'pipe' }) } catch { /* a signal's own code */ }
    assert.equal(readFileSync(path, 'utf8'), 'x{}', 'closed at once: ' + end)
  }
  rmSync(dir, { recursive: true, force: true })
})
test('a cleaned color is named in a drawing and in the stylesheet\u2019s own rules too', () => {
  const css = '@import "tailwindcss";\nbody { color: #0B2016; background: #e9eeea; } /* #0b2016 */\n.dark body { color: #0b2016; }\n:root {\n  --old: #0b2016;\n}\n'
  const page = { path: 'src/A.tsx', text: 'export const A = () => <p className="text-[#0b2016]"><i className="text-[#0b2016]" /><b className="text-[#0b2016]" /><svg fill="#0b2016" /></p>\n' }
  const files = [{ path: 'src/a.css', text: css }, page]
  const { draft, origin } = colorRolesDraft(classSwapper(files), { names: [], questions: [], clean: true, typed: [{ value: '#0b2016', name: 'foreground', uses: 'text' }] }, [], files, files[0], ['Light', 'Dark'], () => false)
  const edits = (id: string) => draft.changes.flatMap(c => c.kind === 'code' && c.id === id && c.value ? c.value.edits.map(e => e.after) : []).join('\n')
  assert.match(edits('src/A.tsx'), /<p className="text-foreground">.*<svg fill="var\(--foreground\)" \/>/)
  assert.match(edits('src/a.css'), /^body \{ color: var\(--foreground\); background: #e9eeea; \} \/\* #0b2016 \*\/$/m)
  assert.doesNotMatch(edits('src/a.css'), /\.dark body|--old: var/)
  assert.equal(origin.roles[0].classes, 3)
})
