import test from 'node:test'
import assert from 'node:assert/strict'
import { repeatedLooks } from '../shared/parts.ts'
import { importsOf, provesSame, readPart, whyNot } from '../shared/part-proof.ts'
import { applySpans, lineEditsOf, writePart } from '../shared/part-write.ts'

const resolve = (_from: string, name: string) => name.replace(/^(\.\/|@\/)/, '')
const comp = (name: string, body: string) => ({ path: name + '.tsx', text: body })
const button = comp('DangerButton', `import type { ComponentProps } from 'react'
export function DangerButton({ ...props }: ComponentProps<'button'>) {
  return <button type="button" className="rounded bg-red-600 px-3 text-white" {...props} />
}
`)
const part = readPart(button, 'DangerButton', resolve)!
const page = (jsx: string, imports = '') => ({ path: 'page.tsx', text: `import { useRef } from 'react'\n${imports}export function Page({ busy, remove, rest, ok }) {\n  const ref = useRef(null)\n  return <div>${jsx}</div>\n}\n` })
const from = `import { DangerButton } from './DangerButton'\n`
const proves = (before: string, after: string, imports = from) => provesSame(page(before), page(after, imports), part, 'DangerButton DangerButton', resolve)
const cls = 'className="rounded bg-red-600 px-3 text-white"'

test('a use that draws the same markup is proven', () => {
  assert.ok(part)
  assert.equal(proves(`<button type="button" ${cls} onClick={remove} disabled={busy} ref={ref}>Delete</button>`, '<DangerButton onClick={remove} disabled={busy} ref={ref}>Delete</DangerButton>'), undefined)
  // Classes in another order, an attribute in another place, a string in braces: the same element
  assert.equal(proves('<button onClick={remove} className={"px-3 bg-red-600 rounded text-white"} type={"button"}>Delete</button>', '<DangerButton onClick={remove}>Delete</DangerButton>'), undefined)
})

// The edits f2429c7 accepted, 22 Dec: each one has to stay refused
const full = `<button type="button" ${cls} onClick={remove} disabled={busy} ref={ref} aria-label="Delete file" {...rest}>Delete</button>`
const refused: [string, string, string, string?][] = [
  ['a lost handler', full, '<DangerButton disabled={busy} ref={ref} aria-label="Delete file" {...rest}>Delete</DangerButton>'],
  ['a lost disabled', full, '<DangerButton onClick={remove} ref={ref} aria-label="Delete file" {...rest}>Delete</DangerButton>'],
  ['a lost ref', full, '<DangerButton onClick={remove} disabled={busy} aria-label="Delete file" {...rest}>Delete</DangerButton>'],
  ['lost spread props', full, '<DangerButton onClick={remove} disabled={busy} ref={ref} aria-label="Delete file">Delete</DangerButton>'],
  ['a lost label', full, '<DangerButton onClick={remove} disabled={busy} ref={ref} {...rest}>Delete</DangerButton>'],
  ['a changed label', full, '<DangerButton onClick={remove} disabled={busy} ref={ref} aria-label="Delete" {...rest}>Delete</DangerButton>'],
  ['changed words', full, '<DangerButton onClick={remove} disabled={busy} ref={ref} aria-label="Delete file" {...rest}>Remove</DangerButton>'],
  ['a type it never had', `<button ${cls} onClick={remove}>Delete</button>`, '<DangerButton onClick={remove}>Delete</DangerButton>'],
  ['another type', `<button type="submit" ${cls}>Delete</button>`, '<DangerButton>Delete</DangerButton>'],
  ['a link made a button', `<a href="/x" ${cls}>Delete</a>`, '<DangerButton>Delete</DangerButton>'],
  ['a link made a button, href kept', `<a href="/x" type="button" ${cls}>Delete</a>`, '<DangerButton href="/x">Delete</DangerButton>'],
  ['a conditional class', `<button type="button" className={busy ? 'rounded bg-red-600 px-3 text-white' : 'rounded'}>Delete</button>`, '<DangerButton>Delete</DangerButton>'],
  ['another class', `<button type="button" className="rounded bg-red-600 px-4 text-white">Delete</button>`, '<DangerButton>Delete</DangerButton>'],
  ['no import', `<button type="button" ${cls}>Delete</button>`, '<DangerButton>Delete</DangerButton>', ''],
  ['another import', `<button type="button" ${cls}>Delete</button>`, '<DangerButton>Delete</DangerButton>', `import { DangerButton } from './other'\n`],
  ['a lost condition', `{busy && <button type="button" ${cls}>Delete</button>}`, '<DangerButton>Delete</DangerButton>'],
  ['a condition turned around', `{busy && <button type="button" ${cls}>Delete</button>}`, '{!busy && <DangerButton>Delete</DangerButton>}'],
  ['another handler', `<button type="button" ${cls} onClick={remove}>Delete</button>`, '<DangerButton onClick={ok}>Delete</DangerButton>'],
  ['a lost key', `<button key={busy} type="button" ${cls}>Delete</button>`, '<DangerButton>Delete</DangerButton>'],
  ['an edit beside it', `<p>One</p><button type="button" ${cls}>Delete</button>`, '<p>Two</p><DangerButton>Delete</DangerButton>'],
  ['a second import', `<button type="button" ${cls}>Delete</button>`, '<DangerButton>Delete</DangerButton>', from + `import './tracking'\n`],
  ['props moved across a spread', `<button type="button" ${cls} {...rest} onClick={remove}>Delete</button>`, '<DangerButton onClick={remove} {...rest}>Delete</DangerButton>'],
  ['a look that came after the spread', `<button {...rest} type="button" ${cls}>Delete</button>`, '<DangerButton {...rest}>Delete</DangerButton>']
]
for (const [name, before, after, imports] of refused) test('refused: ' + name, () => assert.ok(proves(before, after, imports ?? from), name))

test('a component that does anything else is never read as one that only draws', () => {
  for (const body of [
    `export function X({ ...props }) { track(); return <button className="a" {...props} /> }`,
    `export function X({ ...props }) { return props.x ? <button {...props} /> : null }`,
    `export async function X({ ...props }) { return <button className="a" {...props} /> }`,
    `export const X = memo(function X({ ...props }) { return <button className="a" {...props} /> })`,
    `export function X(props) { return <button className="a" {...props} /> }`,
    `export function X({ onClick: go, ...props }) { return <button className="a" onClick={go} {...props} /> }`
  ]) assert.equal(readPart(comp('X', body), 'X', resolve), undefined, body)
})
test('a component that drops or works out a prop is no match', () => {
  const at = (body: string, before: string, after: string) => { const p = readPart(comp('X', body), 'X', resolve)!; return provesSame(page(before), page(after, `import { X } from './X'\n`), p, 'X X', resolve) }
  assert.match(at(`export function X({ children }) { return <p className="a">{children}</p> }`, '<p className="a" id="b">Hi</p>', '<X id="b">Hi</X>')!, /drop id/)
  assert.match(at(`export function X({ children }) { return <p className="a">{children}</p> }`, '<p className="a">Hi</p>', '<X {...rest}>Hi</X>')!, /children come from a prop|spreads/)
  assert.match(at(`export function X({ ...props }) { return <p className={pick(props)} {...props} /> }`, '<p className="a">Hi</p>', '<X>Hi</X>')!, /works out className/)
  assert.equal(at(`export function X({ children, onClick }) { return <p className="a" onClick={onClick}>{children}</p> }`, '<p className="a" onClick={remove}>Hi</p>', '<X onClick={remove}>Hi</X>'), undefined)
  assert.equal(at(`export function X({ title, children }) { return <section className="a"><h2 className="b">{title}</h2>{children}</section> }`, '<section className="a"><h2 className="b">Plans</h2><i>x</i></section>', '<X title="Plans"><i>x</i></X>'), undefined)
  assert.match(at(`export function X({ title, children }) { return <section className="a"><h2 className="b">{title}</h2>{children}</section> }`, '<section className="a"><h2 className="b">Plans</h2><i>x</i></section>', '<X title="Plan"><i>x</i></X>')!, /became/)
})

const app: Record<string, string> = {
  'Slotted.tsx': `import { Slot } from '@radix-ui/react-slot'\nexport function Slotted({ ...props }) { return <Slot {...props} /> }`,
  'Card.tsx': `export function Card({ children }) { return <div>{children}</div> }`,
  'Cloner.tsx': `import { cloneElement } from 'react'\nexport function Cloner({ children }) { return cloneElement(children, { id: 'x' }) }`,
  'Wrap.tsx': `import { Cloner } from './Cloner'\nexport function Wrap({ children }) { return <Cloner>{children}</Cloner> }`
}
const around = (react = 19) => ({ resolve: (_: string, name: string) => /^\./.test(name) ? name.slice(2) + '.tsx' : name, source: (path: string) => app[path], react })
const blocked = (jsx: string, imports = '', react = 19) => {
  const source = { path: 'page.tsx', text: `${imports}\nexport function Page({ a, rest, r }) { return <main>${jsx}</main> }\nconst later = <i className="z z2" />\n` }
  return repeatedLooks([source, { ...source, path: 'b.tsx' }], (el, above, s, ast) => whyNot(el, above, s, importsOf(ast, s.path, around().resolve), around(react))).looks.find(l => /look/.test(l.className))!.copies[0].blocked
}
test('an element another component may change is left alone', () => {
  const b = '<button className="look">Go</button>'
  assert.equal(blocked(b), undefined)
  assert.equal(blocked(`{a && ${b}}`), undefined)
  assert.equal(blocked(`{[1].map(i => ${b})}`), undefined)
  assert.match(blocked(`<Trigger asChild>${b}</Trigger>`, `import { Trigger } from '@radix-ui/react-dialog'`)!, /puts its own props/)
  assert.match(blocked(`<Slotted>${b}</Slotted>`, `import { Slotted } from './Slotted'`)!, /may change it/)
  assert.match(blocked(`<Cloner>${b}</Cloner>`, `import { Cloner } from './Cloner'`)!, /may change it/)
  assert.match(blocked(`<Wrap>${b}</Wrap>`, `import { Wrap } from './Wrap'`)!, /may change it/)
  assert.match(blocked(`<Fancy>${b}</Fancy>`, `import { Fancy } from 'some-package'`)!, /may change it/)
  assert.equal(blocked(`<Card>${b}</Card>`, `import { Card } from './Card'`), undefined)
  assert.match(blocked(`<Fancy icon={${b}} />`, `import { Fancy } from 'some-package'`)!, /may change it/)
  assert.match(blocked(`{list(() => ${b})}`)!, /hands it on/)
  assert.match(blocked('<button {...rest} className="look">Go</button>')!, /before its look/)
  assert.equal(blocked('<button className="look" ref={r}>Go</button>'), undefined)
  assert.match(blocked('<button className="look" ref={r}>Go</button>', '', 18)!, /ref/)
  assert.match(blocked('<button className="look" {...rest}>Go</button>', '', 18)!, /ref/)
})

test('the component and its uses, as they are written', () => {
  const a = { path: 'app/a.tsx', text: `'use client'\n\nimport { Trash } from 'lucide-react'\n\nexport function A({ go }) {\n  return (\n    <div>\n      <button\n        type="button"\n        className="rounded px-3 bg-red-600"\n        onClick={go}\n      >\n        <Trash /> Delete\n      </button>\n      <button type="button" className="rounded px-3 border">Keep</button>\n    </div>\n  )\n}\n` }
  const w = writePart({ name: 'FileButton', tag: 'button', purpose: 'Acts on one file', file: 'components/file-button.tsx', specifier: () => '../components/file-button', variants: [{ name: 'delete', className: 'bg-red-600 px-3 rounded', places: [{ file: a.path, line: 8 }] }, { name: 'keep', className: 'border px-3 rounded', places: [{ file: a.path, line: 15 }] }] }, [a])
  assert.equal(w.file!.text, `import type { ComponentProps } from 'react'

const looks = {
  delete: 'rounded px-3 bg-red-600',
  keep: 'rounded px-3 border'
}

/** Acts on one file */
export function FileButton({ variant = 'delete', ...props }: ComponentProps<'button'> & { variant?: keyof typeof looks }) {
  return <button type="button" className={looks[variant]} {...props} />
}
`)
  const spans = w.edits.get(a.path)!, after = applySpans(a.text, spans)
  assert.equal(after, `'use client'\n\nimport { Trash } from 'lucide-react'\nimport { FileButton } from '../components/file-button'\n\nexport function A({ go }) {\n  return (\n    <div>\n      <FileButton\n        variant="delete"\n        onClick={go}\n      >\n        <Trash /> Delete\n      </FileButton>\n      <FileButton variant="keep">Keep</FileButton>\n    </div>\n  )\n}\n`)
  assert.deepEqual(lineEditsOf(a.text, spans).map(e => e.line), [3, 8, 10, 14, 15])
  const read = readPart(w.file!, 'FileButton', resolve)!
  assert.equal(provesSame(a, { path: a.path, text: after }, read, '../components/file-button FileButton', resolve), undefined)
  // The wrong variant draws another look
  assert.ok(provesSame(a, { path: a.path, text: after.replace('variant="keep"', 'variant="delete"') }, read, '../components/file-button FileButton', resolve))
})
