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
function make(files: Files, { pkg = react('19.0.0') as object, name = 'ZzPart', all = false } = {}): Files | undefined {
  const path = mkdtempSync(join(tmpdir(), 'declar-attack-'))
  try {
    for (const [file, text] of Object.entries({ 'package.json': JSON.stringify(pkg), ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
    execFileSync('git', ['init', '-q'], { cwd: path })
    const repo = { id: 'attack-' + path.slice(-6), name: 'attack', path } as Parameters<typeof readParts>[0]
    const groups = readParts(repo).groups
    if (!groups.length) return undefined
    let made
    try { made = makePart(repo, { name, title: 'Part', looks: (all ? groups : groups.slice(0, 1)).map((g, i) => ({ id: g.id, ...(all ? { variant: 'v' + i } : {}) })) }) } catch { return undefined }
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
