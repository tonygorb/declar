// Inputs where the component cleanup accepts a rewrite that changes the app (23 Dec review). Each states the right behavior: the
// places are left alone, or the result keeps what the app did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { makePart, readParts } from '../server/parts.ts'

type Files = Record<string, string>
const L = 'rounded bg-red-600 px-3 text-white', M = 'rounded border px-3 text-black'
const B = `<button type="button" className="${L}">Go</button>`
const three = (el: string, n = 3) => Array(n).fill(el).join('\n')
const page = (body: string, before = '') => `${before}export function Page({ items, a, edit }: any) {\n  return <main>${body}</main>\n}\n`
const react = (version: string) => ({ dependencies: { react: version } })

/** The changed files by path, or undefined when nothing is offered or it is refused */
function make(files: Files, { pkg = react('19.0.0') as object, name = 'ZzPart', all = false, purpose = undefined as string | undefined } = {}): Files | undefined {
  const path = mkdtempSync(join(tmpdir(), 'declar-attack-'))
  try {
    for (const [file, text] of Object.entries({ 'package.json': JSON.stringify(pkg), ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
    execFileSync('git', ['init', '-q'], { cwd: path })
    const repo = { id: 'attack-' + path.slice(-6), name: 'attack', path } as Parameters<typeof readParts>[0]
    const groups = readParts(repo).groups
    if (!groups.length) return undefined
    let made
    try { made = makePart(repo, { name, title: 'Part', purpose, looks: (all ? groups : groups.slice(0, 1)).map((g, i) => ({ id: g.id, ...(all ? { variant: 'v' + i } : {}) })) }) } catch { return undefined }
    return Object.fromEntries(made.files.map(f => [f.path, f.after]))
  } finally { rmSync(path, { recursive: true, force: true }) }
}
const refused = (files: Files, options?: Parameters<typeof make>[1]) => { const out = make(files, options); assert.equal(out, undefined, 'accepted:\n' + Object.entries(out ?? {}).map(([f, t]) => '--- ' + f + '\n' + t).join('\n')) }
/** Refused is fine; when it is made, it has to hold */
const refusedOr = (out: Files | undefined, check: (files: Files) => void) => { if (out) check(out) }
const partOf = (out: Files) => Object.entries(out).find(([, t]) => /export function (ZzPart|Icon|Loading)\b/.test(t))!

test('control: a plain repeated button is still made', () => assert.ok(make({ 'components/a.tsx': page(three(B)) })))

// ---------- Elements a parent reads or changes
test('a direct child of Radix Slot keeps its look', () => refused({ 'components/a.tsx': page(three(`<Slot className="mt-2">${B}</Slot>`), `import { Slot } from '@radix-ui/react-slot'\n`) }))
test('a child of a wrapper that passes asChild inside is left alone', () => refused({
  'components/tip.tsx': `import * as T from '@radix-ui/react-tooltip'\nexport function Tip({ children }: any) { return <T.Root><T.Trigger asChild className="cursor-help">{children}</T.Trigger></T.Root> }`,
  'components/a.tsx': page(three(`<Tip>${B}</Tip>`), `import { Tip } from './tip'\n`) }))
test('React 18: the same wrapper needs the ref', () => refused({
  'components/menu.tsx': `import * as D from '@radix-ui/react-dropdown-menu'\nexport function Menu({ children }: any) { return <D.Root><D.Trigger asChild>{children}</D.Trigger></D.Root> }`,
  'components/a.tsx': page(three(`<Menu>${B}</Menu>`), `import { Menu } from './menu'\n`) }, { pkg: react('^18.3.1') }))
test('a wrapper that clones through a helper of its file is seen', () => refused({
  'components/w.tsx': `import { cloneElement } from 'react'\nconst decorate = (c: any) => cloneElement(c, { className: c.props.className + ' ring' })\nexport function Wrap({ children }: any) { return <div>{decorate(children)}</div> }`,
  'components/a.tsx': page(three(`<Wrap>${B}</Wrap>`), `import { Wrap } from './w'\n`) }))
test('a parent that reads its children’s props is seen', () => refused({
  'components/w.tsx': `export function Tabs({ children }: any) { return <div>{children.map((c: any) => <b key={c.key}>{c.props.title}</b>)}{children}</div> }`,
  'components/a.tsx': page(`<Tabs>${three(`<section title="A" className="${L}">x</section>`)}</Tabs>`, `import { Tabs } from './w'\n`) }))
test('a parent that reads another prop’s element is seen', () => refused({
  'components/w.tsx': `export function Row({ icon }: any) { return <div className={icon.props.className}>{icon}</div> }`,
  'components/a.tsx': page(three(`<Row icon={${B}} />`), `import { Row } from './w'\n`) }))

// ---------- What a name means
test('a tag shadowed in an inner scope is not the imported one', () => {
  const out = make({ 'components/icon.tsx': 'export function Icon(p: any) { return <svg {...p} /> }',
    'components/a.tsx': page(three(`<Icon className="${L}" />`) + `{items.map(({ Icon, id }: any) => <Icon key={id} className="${L}" />)}`, `import { Icon } from './icon'\n`) })
  refusedOr(out, files => assert.match(files['components/a.tsx'], /=> <Icon key=\{id\}/))
})
test('two apps’ own @/ui/button are not one component', () => {
  const config = '{"compilerOptions":{"paths":{"@/*":["./*"]}}}', use = page(three(`<Button className="${L}">x</Button>`, 2), `import { Button } from '@/ui/button'\n`)
  refused({ 'web/tsconfig.json': config, 'admin/tsconfig.json': config, 'web/ui/button.tsx': 'export function Button(p: any) { return <button {...p} /> }', 'admin/ui/button.tsx': 'export function Button(p: any) { return <a {...p} /> }', 'web/a.tsx': use, 'admin/a.tsx': use })
})

// ---------- The look
test('a component that merges classes gets them in the order each place wrote', () => {
  const out = make({ 'components/button.tsx': `import { twMerge } from 'tailwind-merge'\nexport function Button({ className, ...p }: any) { return <button className={twMerge('px-1', className)} {...p} /> }`,
    'components/a.tsx': page(`<Button className="bg-red-600 w-full w-auto">A</Button><Button className="bg-red-600 w-auto w-full">B</Button><Button className="bg-red-600 w-full w-auto">C</Button>`, `import { Button } from './button'\n`) })
  assert.equal(out, undefined, 'B asked for w-full last and now gets w-auto')
})
test('styled-jsx only scopes tags written in its own file', () => refused({ 'components/a.jsx': page(three('<button className="card big blue">Go</button>') + '<style jsx>{`.card { color: red }`}</style>').replace(': any', '') }))
test('Emotion’s css prop stays on its element', () => refused({ 'components/a.tsx': page(three(`<button className="${L}" css={{ color: 'red' }}>Go</button>`), `/** @jsxImportSource @emotion/react */\nimport { x } from './x'\n`), 'components/x.ts': 'export const x = 1' }))
test('a class with a backslash is written as Tailwind will find it', () => {
  const cls = `before:content-['\\201C'] text-lg font-bold`
  refusedOr(make({ 'components/a.tsx': page(three(`<p className="${cls}">Go</p>`)) }), files => assert.ok(partOf(files)[1].includes(cls), partOf(files)[1]))
})

// ---------- React keeps state only while the type stays the same
test('an input under two returns with the same parents keeps what was typed', () => refused({ 'components/a.tsx': `export function Page({ edit }: any) {\n  if (edit) return <form><input className="${L}" /></form>\n  return <form><input className="${M}" /></form>\n}\nexport const Other = () => <p>${three(`<input className="${L}" />`, 2)}</p>\n` }))
test('an input in the other branch’s list keeps what was typed', () => refused({ 'components/a.tsx': `export function Page({ items, edit }: any) {\n  return <ul>{edit ? items.map((i: any) => <input key={i} className="${L}" />) : items.map((i: any) => <input key={i} className="${M}" />)}</ul>\n}\nexport const Other = () => <p>${three(`<input className="${L}" />`, 2)}</p>\n` }))
test('a library that also runs on React 18 keeps its refs', () => refused({ 'components/a.tsx': page(three(`<button ref={a} className="${L}">x</button>`)) }, { pkg: { peerDependencies: { react: '^18 || ^19' }, devDependencies: { react: '^19.0.0' } } }))
test('a Preact package in a React repo is not read as React', () => refused({ 'package.json': JSON.stringify(react('19.0.0')), 'apps/s/package.json': JSON.stringify({ dependencies: { preact: '10.0.0' } }), 'apps/s/components/a.tsx': page(three(`<button ref={a} className="${L}">x</button>`)) }))

// ---------- Where the file goes, and how it is imported
test('a new file is never a Next.js page', () => refusedOr(make({ 'pages/index.tsx': page(three(B)).replace('export', 'export default') }), files => assert.doesNotMatch(partOf(files)[0], /^pages\//)))
test('a new file never takes a name Next.js gives a meaning', () => { for (const name of ['Icon', 'Loading']) refusedOr(make({ 'app/page.tsx': page(three(B)).replace('export', 'export default') }, { name }), files => assert.doesNotMatch(partOf(files)[0], /^app\/(icon|loading)\.tsx$/)) })
const src = { 'src/lib/x.ts': 'export const x = 1', 'src/components/card.tsx': 'export const c = 1', 'src/app/a.tsx': page(three(B), `import { x } from '@/lib/x'\n`) }
test('an alias is read with its baseUrl', () => refusedOr(make({ ...src, 'tsconfig.json': '{"compilerOptions":{"baseUrl":"src","paths":{"@/*":["*"]}}}' }), files => assert.doesNotMatch(files['src/app/a.tsx'], /'@\/src\//)))
test('an alias in a comment is not read', () => refusedOr(make({ ...src, 'tsconfig.json': '{ "compilerOptions": { "paths": {\n  // "@/*": ["./src/components/*"],\n  "@/*": ["./src/*"] } } }' }), files => assert.doesNotMatch(files['src/app/a.tsx'], /'@\/zz-part'/)))
test('an app that writes .js in its imports doesn’t get .tsx', () => refusedOr(make({ 'components/x.ts': 'export const x = 1', 'components/a.tsx': page(three(B), `import { x } from './x.js'\n`) }), files => assert.doesNotMatch(files['components/a.tsx'], /zz-part\.tsx'/)))
test('a comment that has to come first stays first', () => { for (const first of ['// @ts-nocheck\n', '/** @jsxImportSource @emotion/react */\n']) refusedOr(make({ 'components/a.tsx': page(three(B), first) }), files => assert.ok(files['components/a.tsx'].startsWith(first), files['components/a.tsx'])) })
test('the classic JSX runtime needs React in the new file', () => refusedOr(make({ 'tsconfig.json': '{"compilerOptions":{"jsx":"react"}}', 'components/a.tsx': page(three(B), `import React from 'react'\n`) }), files => assert.match(partOf(files)[1], /import (\* as )?React\b/)))

// ---------- Types
test('a prop the tag requires stays with each use, or is optional', () => refusedOr(make({ 'components/a.tsx': page(three(`<Link href="/signup" className="${L}">Go</Link>`), `import Link from 'next/link'\n`) }),
  files => assert.ok(/<ZzPart href="\/signup"/.test(files['components/a.tsx']) || /Partial<|Omit</.test(partOf(files)[1]), partOf(files)[1])))
test('the variant prop doesn’t meet one the tag has', () => refusedOr(make({ 'components/button.tsx': `import type { ComponentProps } from 'react'\nexport function Button({ variant = 'solid', ...p }: { variant?: 'solid' | 'line' } & ComponentProps<'button'>) { return <button data-v={variant} {...p} /> }`,
  'components/a.tsx': page(three(`<Button className="${L}">Go</Button>`) + three(`<Button className="${L} border-2">Go</Button>`), `import { Button } from './button'\n`) }, { all: true }),
  files => assert.ok(!/variant\?:/.test(partOf(files)[1]) || /Omit</.test(partOf(files)[1]), partOf(files)[1])))
test('a default import nothing reads any more goes, its neighbours stay', () => refusedOr(make({ 'components/button.tsx': 'export const size = 1\nexport default function Button(p: any) { return <button {...p} /> }', 'components/a.tsx': page(three(`<Button className="${L}">{size}</Button>`), `import Button, { size } from './button'\n`) }),
  files => assert.doesNotMatch(files['components/a.tsx'], /import Button,/)))

// ---------- Found in a real browser by the testing round (23 Dec)
const under = (w: string, use = `<W>${B}</W>`, extra: Files = {}) => ({ 'components/w.tsx': w, 'components/a.tsx': page(three(use), `import { W } from './w'\n`), ...extra })
test('a parent has to put its children in the markup and nothing else', () => {
  for (const w of [
    `export function W({ children }: any) { return <div>{children.map((k: any) => k.type === 'button' ? <b>{k}</b> : k)}</div> }`,
    `export function W({ children }: any) { return <div>{[].concat(children)}</div> }`,
    `export function W({ children: kids }: any) { return <div>{kids.map((k: any) => k)}</div> }`,
    `export function W(props: any) { const { children: kids } = props; return <div>{kids[0]}</div> }`,
    `export function W(props: any) { return <div>{read(props)}</div> }\nconst read = (p: any) => p.children.type`,
    `import { read } from './read'\nexport function W({ children }: any) { return <div>{read(children)}</div> }`,
    `import { V } from './v'\nexport const W = ({ children }: any) => <V><p>{children}</p></V>`
  ]) refused(under(w, undefined, { 'components/read.ts': 'export const read = (c: any) => c.type', 'components/v.tsx': 'export function V({ children }: any) { return <i>{children.props.children.type}</i> }' }))
})
test('a parent that only places its children is no reason to leave a part', () => {
  for (const w of [
    `export function W({ children, className, ...rest }: any) { return <div className={className} {...rest}>{children}</div> }`,
    `export const W = (props: any) => <section {...props} />`,
    `import { forwardRef } from 'react'\nexport const W = forwardRef((props: any, ref) => <div ref={ref}>{props.title && <b>{props.title}</b>}{props.children}</div>)`,
    `import * as D from '@radix-ui/react-dialog'\nfunction W({ children, ...p }: any) { return <D.Portal><D.Content {...p}>{children}<D.Close>x</D.Close></D.Content></D.Portal> }\nexport { W }`,
    `import { createContext } from 'react'\nconst C = createContext(0)\nexport default function X() { return null }\nexport function W({ children }: any) { if (!children) return null; return <C.Provider value={1}>{children}</C.Provider> }`
  ]) assert.ok(make(under(w)), w)
})
test('one that walks through a plain element to it is seen', () => refused(under(`export function W({ children }: any) { return <div>{children.props.children.type}</div> }`, `<W><div>${B}</div></W>`)))
test('an element given in another prop follows the same rule', () => {
  refused(under(`export function W({ action }: any) { return <div>{action.type === 'button' ? 'yes' : 'no'}</div> }`, `<W action={${B}} />`))
  assert.ok(make(under(`export function W({ action }: any) { return <div>{action && <p>{action}</p>}</div> }`, `<W action={${B}} />`)))
})
test('typed text is kept when two branches share their parents, however deep', () => {
  const x = (c: string) => `<form><p><label className="${c}">Name<input /></label></p></form>`
  refused({ 'components/a.tsx': page(`{edit ? ${x(L)} : ${x(M)}}${three(`<label className="${L}">x</label>`, 2)}`) })
})
test('files a tool writes, and code shown as text, are left alone', () => {
  refused({ 'src/generated/a.tsx': page(three(B)) })
  refused({ 'src/a.tsx': page(three(B), '// This file is auto-generated. Do not edit.\n') })
  refused({ 'src/samples/a.tsx': page(three(B)), 'src/b.tsx': `import code from './samples/a.tsx?raw'\nexport const Code = () => <pre>{code}</pre>` })
  refused({ 'src/samples/a.tsx': page(three(B)), 'src/b.tsx': `import { readFileSync } from 'node:fs'\nexport const Code = () => <pre>{readFileSync('src/samples/a.tsx', 'utf8')}</pre>` })
})
test('classes are written letter for letter, or not at all', () => {
  for (const cls of [`before:content-['\\201C']`, `[&>b]:text-red-500`]) { const out = make({ 'components/a.tsx': page(three(`<p className="${cls} text-lg font-bold">Go</p>`)) }); assert.ok(out && partOf(out)[1].includes(`className="${cls} text-lg font-bold"`), cls) }
  assert.ok(partOf(make({ 'components/a.tsx': page(three(`<p className='before:content-["x"] text-lg font-bold'>Go</p>`)) })!)[1].includes(`className='before:content-["x"] text-lg font-bold'`))
  refused({ 'components/a.tsx': page(three('<p className="[&amp;&gt;b]:text-red-500 text-lg font-bold">Go</p>')) })
  refused({ 'components/a.tsx': page(three(`<p className={"before:content-['\\\\201C'] text-lg font-bold"}>Go</p>`)) })
  const order = (a: string, b: string) => make({ 'components/a.tsx': page(three(`<p className="${a}">Go</p>`, 2) + `<p className="${b}">Go</p>`) })
  assert.equal(order('tag-a big blue', 'big tag-a blue'), undefined)
})
test('purposes the code itself tells apart are never one component', () => {
  const b = (says: string, on: string) => `<button className="${L}" onClick={${on}}>${says}</button>`
  refused({ 'components/a.tsx': page(b('Delete', 'a') + b('Sale', 'a') + b('Cancel', 'a')) })
  refused({ 'components/a.tsx': page(three(`<div className="${L}">Price</div>`, 2) + `<div role="alert" className="${L}">Failed</div>`) })
  assert.ok(make({ 'components/a.tsx': page(b('Delete', 'a') + b('Remove', 'a') + b('Delete', 'edit')) }))
})

test('a translated app’s pages have an address; pages with a value in theirs don’t', () => {
  const next = { dependencies: { next: '16.0.0', react: '19.0.0' } }, at = (folder: string) => ({ [`src/app/${folder}/page.tsx`]: page(three(B)) })
  assert.ok(make(at('[locale]/(site)/login'), { pkg: next }))
  assert.ok(make(at('(app)/[lang]'), { pkg: next }))
  refused(at('orders/[id]'), { pkg: next })
})
test('a part never takes a name code already uses', () => { for (const name of ['Object', 'React', 'Page', 'Fragment']) refused({ 'components/a.tsx': page(three(B)) }, { name }) })
test('where a link leads, and what a button does, stay at the place', () => {
  const out = make({ 'components/a.tsx': page(three(`<a href="/buy" title="Buy" className="${L}">Go</a>`)) })!
  assert.doesNotMatch(partOf(out)[1], /\/buy|title=/); assert.equal(out['components/a.tsx'].match(/href="\/buy" title="Buy"/g)?.length, 3)
})
test('a purpose with a character that has no place in a comment is cleaned, never a reason to refuse', () => {
  const out = make({ 'components/a.tsx': page(three(B)) }, { purpose: 'Shows “or” — the label */ alert(1) /* `x`\nof a divider' })!
  assert.match(partOf(out)[1], /\/\*\* Shows “or” — the label alert\(1\) x of a divider \*\//)
})

// ---------- Screens in .js files (Create React App, older Next.js)
const inJs = (body: string, before = '') => page(body, before).replace(': any', '')
test('markup in .js files is read, and the component is a .js file too', () => {
  const out = make({ 'src/index.js': `import { Page } from './screens/a'\nexport default Page`, 'src/components/Card.js': `export function Card() { return <i /> }`, 'src/components/Row.js': `export function Row() { return <i /> }`, 'src/screens/a.js': inJs(three(B)) }, { pkg: react('18.2.0') })!
  const [file, text] = partOf(out)
  assert.equal(file, 'src/components/ZzPart.js'); assert.doesNotMatch(text, /: (string|any)|interface|\btype [A-Z]/, 'no types in a .js file')
  assert.match(out['src/screens/a.js'], /from ['"]\.\.\/components\/ZzPart['"]/)
})
test('beside .jsx files the component is .jsx, beside .tsx it is .tsx', () => {
  for (const end of ['jsx', 'tsx']) assert.equal(partOf(make({ ['src/components/Card.' + end]: `export function Card() { return <i /> }`, ['src/components/Row.' + end]: `export function Row() { return <i /> }`, 'src/screens/a.js': inJs(three(B)) })!)[0], 'src/components/ZzPart.' + end)
})
test('an app that writes the ending of its imports gets it too', () => {
  const out = make({ 'src/components/Card.js': `export function Card() { return <i /> }`, 'src/components/Row.js': `export function Row() { return <i /> }`, 'src/screens/a.js': inJs(three(B), `import { Card } from '../components/Card.js'\n`) })!
  assert.match(out['src/screens/a.js'], /from ['"]\.\.\/components\/ZzPart\.js['"]/)
})
test('a .js app that imports React in every file gets a component that does', () => assert.match(partOf(make({ 'src/a.js': inJs(three(B), `import React from 'react'\n`) }, { pkg: react('^16.13.1') })!)[1], /import (\* as )?React\b/))
test('HTML in a string, a .js file in another dialect and a built file are not markup', () => {
  refused({ 'src/a.js': `export const html = '${three(B).replace(/\n/g, '')}'` })
  refused({ 'src/a.js': '// @flow\ntype P = {| id: number |}\n' + inJs(three(B)).replace('({ items, a, edit })', '(p: P)') })
  refused({ 'build/static/js/main.js': inJs(three(B)), 'src/a.js': 'export const x = 1' })
})
test('Next.js pages in .js files have their addresses', () => {
  const path = mkdtempSync(join(tmpdir(), 'declar-js-'))
  try {
    for (const [file, text] of Object.entries({ 'package.json': JSON.stringify({ dependencies: { react: '18', next: '13' } }), 'pages/index.js': inJs(three(B)), 'pages/shop/cart.js': inJs(B), 'pages/api/x.js': 'export default () => 1' })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
    execFileSync('git', ['init', '-q'], { cwd: path })
    assert.deepEqual(readParts({ id: 'js-' + path.slice(-6), name: 'js', path } as Parameters<typeof readParts>[0]).groups[0].pages, ['/', '/shop/cart'])
  } finally { rmSync(path, { recursive: true, force: true }) }
})
test('a folder named pages holds addresses in Next.js, and in another app its router does', () => {
  const pagesOf = (files: Files) => {
    const path = mkdtempSync(join(tmpdir(), 'declar-js-'))
    try {
      for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
      execFileSync('git', ['init', '-q'], { cwd: path })
      return readParts({ id: 'js-' + path.slice(-6), name: 'js', path } as Parameters<typeof readParts>[0]).groups[0].pages
    } finally { rmSync(path, { recursive: true, force: true }) }
  }
  const app = { 'package.json': JSON.stringify(react('18')), 'src/pages/ForgotPassword.js': inJs(three(B)) }
  assert.deepEqual(pagesOf({ ...app, 'src/App.js': `import { Route } from 'react-router-dom'\nimport { Page } from './pages/ForgotPassword'\nexport const App = () => <><Route path="/forgot-password" element={<Page />} /><Route path="/app/*" /></>` }), ['/forgot-password'])
  assert.deepEqual(pagesOf(app), ['/ForgotPassword'], 'with no router to read, the folder is the best there is')
  assert.deepEqual(pagesOf({ ...app, 'src/App.js': `import { Route } from 'react-router-dom'\nimport { Page } from './pages/ForgotPassword'\nexport const App = () => <Route path="/"><Route path="ForgotPassword" element={<Page />} /></Route>` }), ['/ForgotPassword'], 'an address written in pieces')
})
