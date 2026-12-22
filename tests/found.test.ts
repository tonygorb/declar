import assert from 'node:assert/strict'
import test from 'node:test'
import { selectorByName, selectorOf, styledClasses } from '../server/found.ts'

const styled = styledClasses(['/* .old */ .btn, .btn.primary { color: red } .card > .person:hover { background: url(a.png) }'])
const of = (name: string, code: string) => selectorOf({ name, source: 'src/' + name + '.tsx' }, code, styled)

// How a component is found on a page (server/found.ts)
test('reads the classes a stylesheet styles, not comments or file names', () => {
  assert.deepEqual([...styled].sort(), ['btn', 'card', 'person', 'primary'])
})
test('finds a component by the class its own code puts on the page, whatever its name', () => {
  assert.equal(of('ActionButton', 'export function ActionButton({ children }) { return <button className="btn">{children}</button> }'), '.btn')
  assert.equal(of('ActionButton', 'export const ActionButton = ({ main }) => <button className={cx(\'btn\', main && \'primary\')} />'), '.btn')
})
test('needs every class the code always has, so one component never shows as another', () => {
  assert.equal(of('Person', 'export function Person() { return <div className="card person" /> }'), '.card.person')
  assert.equal(of('Person', 'export function Person({ on }) { return <div className={on ? "card person" : "card"} /> }'), '.card')
})
test('reads a data-slot, a CSS module and a set of utility classes', () => {
  assert.equal(of('Label', 'function Label(p) { return <LabelRoot data-slot="label" className={cn("flex gap-2", p.className)} /> }'), '[data-slot="label"]')
  assert.equal(of('Bar', 'export function Bar() { return <div className={styles.bar} /> }'), '[class*="_bar_"]')
  assert.equal(of('Pill', 'export function Pill() { return <span className="px-2.5 rounded-full text-xs" /> }'), 'span.px-2\\.5.rounded-full.text-xs')
})
test('reads the named component in a file of several, and an example written as an element', () => {
  assert.equal(of('Two', 'function One() { return <i className="btn" /> }\nexport function Two() { return <b className="card" /> }'), '.card')
  assert.equal(selectorOf({ name: 'Button', source: 'src/app.css', example: '<button className="btn primary">Publish</button>' }, undefined, styled), '.btn')
})
test('a component wrapped in another is found by its own first element inside', () => {
  assert.equal(of('Card', 'export function Card({ on }) { return <><Tray on={!!on} line={<b className="btn" />}><div className={cx("card", on && "person")} /></Tray></> }'), '.card')
})
test('a component that returns more than one element is found by what they share, or not at all', () => {
  assert.equal(of('Card', `export function Card({ off }) { if (off) return <div className="card off" />\n return <div className="card person" /> }`), '.card')
  assert.equal(of('Card', `export function Card({ phone }) { if (phone) return createPortal(<div className="btn" />, document.body)\n return <div className="card" /> }`), undefined)
  assert.equal(of('Card', `export function Card({ size }) {\n  const cls = 'card s-' + size\n  return <svg className={cls} /> }`), '.card')
})
test('says nothing when the code does not, and a name matches whole words only', () => {
  assert.equal(of('Plain', 'export function Plain() { return <div /> }'), undefined)
  assert.ok(selectorByName('Settings row').includes('.settings-row'))
  assert.ok(!selectorByName('Row').includes('[class*="row"]'))
})
