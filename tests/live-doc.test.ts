// What a live component's page says beside it, and what happens when one can't be shown. Needs no app and no agent
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-live-doc-')))
process.env.DECLAR_DATA_DIR = join(root, 'data')
after(() => rmSync(root, { recursive: true, force: true }))
const { liveDoc } = await import('../server/live-doc.ts'), { allDrawn, examplePrompt, failedExample, keepExamples, keptExamples, rulesOf, takeExamples, unshownIn, wantedExamples } = await import('../server/examples.ts')
const { asksLive, shortly, startRequest } = await import('../server/live-run.ts'), { namesFor, wrapperOf } = await import('../server/live.ts'), { choicesOf } = await import('../server/props.ts'), { getRepo } = await import('../server/store.ts')
type System = Parameters<typeof liveDoc>[1]

let n = 0
/** A made-up app, and a system with these components: each its name and file */
function made(files: Record<string, string>, components: Record<string, [name: string, source: string, example?: string]>) {
  const dir = join(root, 'app-' + n++)
  for (const [f, text] of Object.entries({ 'package.json': '{"dependencies":{"react":"18"}}', 'tsconfig.json': '{}', ...files })) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  const system = { version: 2, name: 'a', description: '', tokens: {}, components: Object.fromEntries(Object.entries(components).map(([id, [name, source, example = '']]) => [id, { name, description: '', source, example, story: '' }])) } as unknown as System
  return { repo: getRepo(dir), system }
}
const button = `import { cva } from "class-variance-authority"
const buttonVariants = cva("b", { variants: { variant: { default: "a", ghost: "b" }, size: { sm: "c", lg: "d" } }, defaultVariants: { variant: "default", size: "sm" } })
export function Button({ variant, size, disabled = false, ...props }: { variant?: "default" | "ghost"; size?: "sm" | "lg"; disabled?: boolean }) { return <button className={buttonVariants({ variant, size })} disabled={disabled} {...props} /> }
`
const example = (body: string, from = '{ Button }') => `"use client";\nimport ${from} from "../components/button";\nexport default function Example(props) { return ${body} }`

test('a component’s page has its choices, the code to copy, and where the app uses it', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button, 'src/a.tsx': 'import { Button } from "@/components/button"\nexport const A = () => <><Button /><Button /></>', 'src/b.tsx': 'import { Button } from "./components/button"\nexport const B = () => <Button />' }, { button: ['Button', 'src/components/button.tsx'] })
  keepExamples(repo, () => ({ made: { button: { code: example('<Button variant="ghost" onClick={() => 1} {...props}>{props.children ?? "Save"}</Button>'), of: 'x', takes: true } }, not: {} }))
  const doc = liveDoc(repo, system, 'button')!
  assert.deepEqual(doc.controls.filter(c => c.kind === 'choice').map(c => [c.prop, c.words, c.start ?? c.usual]), [['variant', ['default', 'ghost'], 'ghost'], ['size', ['sm', 'lg'], 'sm']])
  assert.deepEqual(doc.uses, [{ file: 'src/a.tsx', count: 2 }, { file: 'src/b.tsx', count: 1 }])
  assert.equal(doc.usage[0], 'import { Button } from "@/components/button"\n\n')
  assert.equal(doc.words, 'Save')
  assert.doesNotMatch(doc.usage.filter(p => typeof p === 'string').join(''), /onClick/)
})
test('a file’s one default thing is brought in without braces, and a package whose name ends the same isn’t taken for the file', () => {
  const { repo, system } = made({ 'src/components/table.tsx': 'export default function Table() { return <table /> }', 'src/a.tsx': 'import { Table } from "@tanstack/react-table"\nexport const x = 1' }, { table: ['Table', 'src/components/table.tsx'] })
  keepExamples(repo, () => ({ made: { table: { code: example('<Table {...props} />', 'Table').replace('/button', '/table'), of: 'x' } }, not: {} }))
  assert.equal(liveDoc(repo, system, 'table')!.usage[0], 'import Table from "/src/components/table"\n\n')
})
test('a component written only in a stylesheet gets an example from its own rules, and shows them', () => {
  const css = '.d { color: red }\n.btn { height: 26px }\n@media (hover: hover) { .btn:hover { color: blue } }\n.btn-group { gap: 1px }\n.tag { color: gray }'
  assert.equal(rulesOf(css, '<button className="btn">Save</button>'), '.btn { height: 26px }\n@media (hover: hover) { .btn:hover { color: blue } }')
  const { repo, system } = made({ 'src/a.css': css }, { button: ['Button', 'src/a.css', '<button className="btn">Save</button>'], tag: ['Tag', 'src/a.css', '<span className="tag">New</span>'] })
  const wanted = wantedExamples(repo, system)
  assert.deepEqual(wanted.map(w => w.id), ['button', 'tag'])
  const asked = examplePrompt(wanted, { typed: true, packages: new Set(), root: '' })
  // The address is each component's own: a made-up one in the rules was copied as it stood, for apps with no src folder
  const { repo: flat, system: own } = made({ 'ui/button.tsx': button }, { button: ['Button', 'ui/button.tsx'] }), said = examplePrompt(wantedExamples(flat, own), { typed: true, packages: new Set(), root: '' })
  assert.match(said, /Component: Button, imported from "\/ui\/button"/); assert.doesNotMatch(said, /\/src\//)
  assert.match(asked, /\.btn \{ height/); assert.match(asked, /\.tag \{ color/); assert.doesNotMatch(asked, /btn-group/)
  assert.deepEqual(liveDoc(repo, system, 'button')!.usage, ['<button className="btn">Save</button>'])
})
test('each part’s looks are its own', () => {
  const text = 'const sideButtonVariants = cva("", { variants: { variant: { a: "", b: "" } } })\nexport function Side() { return <div /> }\nexport function SideButton({ variant }) { return <button className={sideButtonVariants({ variant })} /> }'
  assert.deepEqual(choicesOf(text, 'Side'), [])
  assert.deepEqual(choicesOf(text, 'SideButton').map(c => c.words), [['a', 'b']])
})
test('one that fails is written once more, and then the person is told', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button }, { button: ['Button', 'src/components/button.tsx'] }), answer = (body: string, more?: object) => JSON.stringify({ files: { button: example(body).replace('../', '/src/') }, ...more })
  keepExamples(repo, () => takeExamples(repo, '', wantedExamples(repo, system), answer('<Button {...props} />', { more: { button: [{ title: 'Big', file: example('<Button size="lg" />').replace('../', '/src/') }] } })))
  assert.deepEqual(Object.keys(allDrawn(keptExamples(repo).made)), ['button', 'button~0'])
  failedExample(repo, 'button~0', 'x')
  assert.deepEqual(Object.keys(allDrawn(keptExamples(repo).made)), ['button'])
  failedExample(repo, 'button', '\x1b[31mIt drew nothing.\x1b[39m')
  const again = wantedExamples(repo, system)
  assert.equal(again[0].again?.why, 'It drew nothing.')
  keepExamples(repo, () => takeExamples(repo, '', again, answer('<Button {...props} />')))
  failedExample(repo, 'button', 'It drew nothing.')
  assert.equal(keptExamples(repo).not.button.last, true)
  assert.deepEqual(wantedExamples(repo, system), [])
  assert.match(unshownIn(repo, ['component:button', 'token:a'])[0], /"It drew nothing\."/); assert.deepEqual(unshownIn(repo, ['component:other', 'button']), [])
})
test('an example that asks for a file its package doesn’t have is refused before it can stop the page', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button, 'package.json': '{"dependencies":{"react":"18","kit":"1"}}', 'node_modules/kit/package.json': '{"name":"kit"}', 'node_modules/kit/a.js': '' }, { button: ['Button', 'src/components/button.tsx'] })
  const kept = (from: string) => takeExamples(repo, '', wantedExamples(repo, system), JSON.stringify({ files: { button: `import { K } from "${from}"; export default function Example() { return <K /> }` } }))
  assert.ok(kept('kit/a').made.button)
  assert.match(kept('kit/b').not.button.why, /kit\/b, which the app doesn’t have/)
})
test('why one can’t be shown is said in a few words, with a fix only where one could help', () => {
  for (const [why, say, fix] of [['Nothing to draw: it only sets a value', 'It has nothing to draw', false], ['useX must be used within XProvider', 'It needs something only your app sets up', true], ['It reads the session from the server', 'It needs data from your app’s server', true],
    ['Cannot read properties of undefined', 'It stopped with an error', true], ['Failed to fetch dynamically imported module: http://x.localhost/src/declar-live/e1-side-nav.tsx', 'It stopped with an error', true], ['The example may not use globalThis.', 'I couldn’t write an example for it', true], ['The example imports next/router-context, which the app doesn’t have.', 'I couldn’t write an example for it', true]] as const) assert.deepEqual(shortly(why), { say, fix }, why)
})
test('the request for a person’s own agent never asks to turn off a sign-in, and holds no key', () => {
  for (const stuck of ['start', 'signin'] as const) {
    const said = startRequest(stuck, 'Error: bad key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789')
    assert.match(said, /[Dd]on’t turn off or weaken the sign-in/); assert.doesNotMatch(said, /abcdefghijklmnop/)
  }
})
test('names an app writes while it runs come from its own system, and only when its stylesheets don’t give them', () => {
  const own = '@import url("https://fonts.googleapis.com/css2?family=A");\n:root { --ink: red }'
  assert.equal(namesFor(['a { color: var(--ink) }'], own), ':root { --ink: red }')
  assert.equal(namesFor([':root { --ink: blue } a { color: var(--ink) }'], own), '')
  assert.equal(namesFor(['a { color: var(--other) }'], own), '')
})
test('a class that sets the letters for all inside it is put around a component, and a component’s own class isn’t', () => {
  const others = Array.from({ length: 99 }, (_, i) => `.y${i} { color: red }`).join('\n'), under = (name: string, tag: string) => Array.from({ length: 25 }, (_, i) => `:where(.${name} ${tag}) .x${i} { gap: 0 }`).join('\n')
  assert.equal(wrapperOf([others, '.d { font: 14px A; color: red }', under('d', 'button')]), 'd')
  assert.equal(wrapperOf([others, '.card { font: 14px A; color: red }', under('card', '.title')]), undefined)
})
test('the code to copy works as it is shown: an example that keeps something is given whole, and props taken apart read the same', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button }, { button: ['Button', 'src/components/button.tsx'] })
  const code = (text: string) => { keepExamples(repo, () => ({ made: { button: { code: text, of: 'x', takes: true } }, not: {} })); return liveDoc(repo, system, 'button')! }
  const held = code('"use client";\nimport { useState } from "react";\nimport { Button } from "../components/button";\nexport default function Example(props) { const [on, setOn] = useState(false); return <Button variant={on ? "ghost" : "default"} onClick={() => setOn(!on)} {...props}>Save</Button> }')
  const shown = held.usage.map(p => typeof p === 'string' ? p : '').join('')
  assert.match(shown, /import \{ useState \} from "react"/); assert.match(shown, /const \[on, setOn\] = useState\(false\)/)
  const apart = code('"use client";\nimport { Button } from "../components/button";\nexport default function Example({ children, ...rest }) { return <Button variant="ghost" {...rest}>{children ?? "Save"}</Button> }')
  assert.equal(apart.words, 'Save'); assert.equal(apart.controls.find(c => c.prop === 'variant')?.start, 'ghost')
})
test('where a menu stands is a choice when the app sets it and its package lists the words; a part that is only another name has none', () => {
  const menu = 'import * as Menu from "kit"\nexport const DropdownMenu = Menu.Root\nexport function DropdownMenuContent({ className, ...props }) { return <Menu.Content className={className} {...props} /> }'
  const types = (words: string) => 'import * as React from "react";\nexport interface ContentProps { align?: ' + words + '; mode?: "a" | "b" }\nexport declare const Root: React.FC<{}>;\nexport declare const Content: React.FC<ContentProps>;'
  const doc = (words: string, set: string) => {
    const { repo, system } = made({ 'package.json': '{"dependencies":{"react":"18","kit":"1"}}', 'node_modules/kit/package.json': '{"name":"kit","types":"index.d.ts"}', 'node_modules/kit/index.d.ts': types(words), 'src/components/menu.tsx': menu, 'src/a.tsx': 'import { DropdownMenu, DropdownMenuContent } from "./components/menu"\nexport const A = () => <DropdownMenu><DropdownMenuContent ' + set + ' /></DropdownMenu>' }, { menu: ['DropdownMenu', 'src/components/menu.tsx'] })
    keepExamples(repo, () => ({ made: { menu: { code: 'import { DropdownMenu, DropdownMenuContent } from "../components/menu";\nexport default function Example(props) { return <DropdownMenu {...props}><DropdownMenuContent align="end" {...props.parts?.DropdownMenuContent} /></DropdownMenu> }', of: 'x', takes: true } }, not: {} }))
    return liveDoc(repo, system, 'menu')!.controls.map(c => [c.prop, c.words, c.start])
  }
  assert.deepEqual(doc('"start" | "center" | "end"', 'align="end" mode="a"'), [['align', ['start', 'center', 'end'], 'end']])
  assert.deepEqual(doc('"start" | "center" | "end"', ''), [], 'the app never sets it')
  assert.deepEqual(doc('string', 'align="end"'), [], 'its types don’t list the words')
})
test('a person’s “Ask Declar to fix” is one more try, with what went wrong, and no component’s own words bring another', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button }, { button: ['Button', 'src/components/button.tsx'] }), of = wantedExamples(repo, system)[0].of
  keepExamples(repo, () => ({ made: {}, not: { button: { why: 'It drew nothing.', of, last: true } } }))
  assert.deepEqual(wantedExamples(repo, system), [])
  keepExamples(repo, () => ({ made: {}, not: { button: { why: 'It drew nothing.', of, asked: true } } }))
  assert.deepEqual(wantedExamples(repo, system)[0].again, { why: 'It drew nothing.', asked: true })
  failedExample(repo, 'button', 'It drew nothing.')
  keepExamples(repo, had => had); assert.equal(keptExamples(repo).not.button.asked, true)
  for (const why of ['There is no example for it.', 'It drew nothing.', '']) { keepExamples(repo, () => ({ made: {}, not: { button: { why, of, last: true, asked: true } } })); assert.deepEqual(wantedExamples(repo, system), [], why) }
})
test('the import card offers the components with the screens only where a closed copy can start', () => {
  const { repo } = made({ 'src/a.tsx': 'export const a = 1' }, {})
  assert.equal(asksLive(repo), undefined)
})

test('the code to copy never uses a name it doesn’t make or bring in, whatever way the example reaches a part’s props', () => {
  const menu = 'export function Menu(props) { return <ul {...props} /> }\nexport function MenuItem({ inset = false, ...props }: { inset?: boolean }) { return <li data-inset={inset} {...props} /> }\n'
  const said = (code: string) => {
    const { repo, system } = made({ 'src/components/menu.tsx': menu }, { menu: ['Menu', 'src/components/menu.tsx'] })
    keepExamples(repo, () => ({ made: { menu: { code: 'import { useState } from "react";\nimport { Menu, MenuItem } from "../components/menu";\n' + code, of: 'x', takes: true } }, not: {} }))
    const doc = liveDoc(repo, system, 'menu')!
    return { doc, text: doc.usage.map(p => typeof p === 'string' ? p : 'attrs' in p ? '[' + p.attrs + ']' : 'WORDS').join('') }
  }
  const item = '<Menu {...props}><MenuItem {...part("MenuItem")}>One</MenuItem></Menu>'
  for (const helper of ['const part = (name) => props.parts?.[name];', 'const part = name => (props.parts ?? {})[name] ?? {};', 'function part(name: string) { return props.parts?.[name] }', 'const part = (name: string) => (props as any).parts?.[name];']) {
    // It keeps something, so the whole example is given; and one that doesn't
    for (const kept of ['', 'const [open] = useState(true);']) {
      const { doc, text } = said('export default function Example(props) {\n  ' + helper + '\n  ' + kept + '\n  return ' + (kept ? item.replace('One', '{open ? "One" : "Two"}') : item) + '\n}')
      assert.doesNotMatch(text, /\bprops\b|\bpart\b/, helper + text)
      assert.match(text, /<MenuItem\[MenuItem\]>/, helper + text)
      assert.ok(doc.controls.some(c => c.part === 'MenuItem' && c.prop === 'inset'), helper)
    }
  }
  // On one line, and ways that can't be read: the component itself, brought in and used once
  assert.match(said('export default function Example(props) { const part = name => props.parts?.[name]; return ' + item + ' }').text, /<MenuItem\[MenuItem\]>One/)
  for (const odd of ['const part = (name) => ({ ...props.parts?.[name] }); const more = part("Menu");', 'const all = props.parts, part = name => all?.[name];'])
    for (const kept of ['', 'const [open] = useState(true);'])
      assert.equal(said('export default function Example(props) { ' + odd + kept + ' return ' + (kept ? item.replace('One', '{open ? "One" : "Two"}') : item) + ' }').text, 'import { Menu } from "/src/components/menu"\n\n<Menu[] />', odd)
  assert.match(said('export default function Example(props) { const part = name => { const all = props.parts; return all?.[name] }; return ' + item + ' }').text, /<Menu\[\]><MenuItem>One<\/MenuItem><\/Menu>$/)
  // Given to the last of a list only: the list is whole, without it
  const list = said('const rows = ["One", "Two"];\nexport default function Example(props: any) {\n  const [open] = useState(true);\n  const last = (i: number, name: string) =>\n    i === rows.length - 1 ? props.parts?.[name] : undefined;\n  return <Menu {...props}>{rows.map((row, i) => <MenuItem key={row} {...last(i, "MenuItem")}>{open && row}</MenuItem>)}</Menu>\n}').text
  assert.match(list, /<MenuItem key=\{row\}>\{open && row\}<\/MenuItem>/)
  assert.doesNotMatch(list, /\bprops\b|\blast\b/)
  // What the browser gives isn't missing, and neither is a name of its own
  assert.match(said('const size = 2;\nexport default function Example(props) { const [n] = useState(() => window.innerWidth); const rows = [1].map((x) => x * size); return <Menu {...props}>{rows.map(r => <MenuItem key={r}>{n}</MenuItem>)}</Menu> }').text, /window\.innerWidth/)
})

test('what a component’s page says is kept until something it reads changes', () => {
  const { repo, system } = made({ 'src/components/button.tsx': button, 'src/a.tsx': 'import { Button } from "@/components/button"\nexport const A = () => <Button />' }, { button: ['Button', 'src/components/button.tsx'] })
  keepExamples(repo, () => ({ made: { button: { code: example('<Button {...props}>Save</Button>'), of: 'x', takes: true } }, not: {} }))
  const first = liveDoc(repo, system, 'button')!
  assert.equal(liveDoc(repo, system, 'button'), first)
  writeFileSync(join(repo.path, 'src/b.tsx'), 'import { Button } from "@/components/button"\nexport const B = () => <><Button /><Button /></>')
  assert.deepEqual(liveDoc(repo, system, 'button')!.uses.map(u => u.count), [2, 1])
  writeFileSync(join(repo.path, 'src/components/button.tsx'), button.replace('ghost: "b"', 'ghost: "b", loud: "c"'))
  assert.ok(liveDoc(repo, system, 'button')!.controls[0].words!.includes('loud'))
  keepExamples(repo, () => ({ made: { button: { code: example('<Button {...props}>Send</Button>'), of: 'x', takes: true } }, not: {} }))
  assert.match(liveDoc(repo, system, 'button')!.usage.filter(p => typeof p === 'string').join(''), /Send/)
})
