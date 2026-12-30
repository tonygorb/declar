import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// 13 Dec 09:38: asked to change a component, the agent reads the stylesheet that styles it and drafts that edit in the
// same change, instead of asking the person to paste a CSS line. Nothing is written before Apply.
const root = mkdtempSync(join(tmpdir(), 'declar-styles-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool, stepOf, classNamesIn } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const path = join(root, 'repo')
mkdirSync(join(path, 'src'), { recursive: true })
execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
writeFileSync(join(path, 'src', 'ui.tsx'), [
  "export function Button({ tone = 'secondary', className = '', ...props }) {",
  "  return <button type=\"button\" className={'button ' + tone + ' ' + className} {...props} />",
  '}',
  'export function Badge({ tone }) {',
  "  return <span className={`badge ${tone}`} />",
  '}', ''].join('\n'))
const css = ['.page { color: red }', '.button { display: inline-flex;', '  border-radius: var(--control-radius) }', '.button.primary { background: var(--blue) }', '.badge { padding: 2px }', '.button-like { x: 1 }', ':root { --radius-pill: 999px }', ''].join('\n')
writeFileSync(join(path, 'src', 'styles.css'), css)
const repo = store.getRepo(path)
store.initSystem(repo, { mode: 'starter' })
const system = store.readSystem(repo).system
const button = Object.keys(system.components).find(id => system.components[id].name === 'Button')!

test('class names come from the className literals of the component’s own code', () => {
  assert.deepEqual(classNamesIn("<button className={'button ' + tone + ' ' + className} />"), ['button'])
  assert.deepEqual(classNamesIn('<span className={`badge ${tone}`} /><i class="a b" />'), ['badge', 'a', 'b'])
})

test('read_styles returns the rules that style the component, with line numbers, and nothing else', () => {
  const read = systemTool(repo, 'read_styles', { id: button }, {}) as { classes: string[]; sheets: { file: string; rules: { line: number; text: string }[][] }[] }
  assert.deepEqual(read.classes, ['button'])
  assert.equal(read.sheets.length, 1)
  assert.equal(read.sheets[0].file, 'src/styles.css')
  assert.deepEqual(read.sheets[0].rules.map(rule => rule.map(l => l.line)), [[2, 3], [4]], 'not .page, .badge or .button-like')
  assert.deepEqual(stepOf('read_styles', { id: button }, read), { label: 'Read the styles of ' + button, detail: 'src/styles.css' })
})

test('the stylesheet edit goes into the same pending change; the file is written only on Apply', () => {
  const draft = systemTool(repo, 'propose_change', { title: 'Rounder buttons', rationale: 'Use the radius token.', changes: [
    { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 3, before: '  border-radius: var(--control-radius) }', after: '  border-radius: var(--radius-pill) }' }] } }
  ] }, { author: 'Declar' }) as { id: string }
  assert.equal(readFileSync(join(path, 'src', 'styles.css'), 'utf8'), css, 'nothing written while pending')
  store.decideProposal(repo, draft.id, 'apply')
  assert.match(readFileSync(join(path, 'src', 'styles.css'), 'utf8'), /border-radius: var\(--radius-pill\) \}/)
})

test('an edit that reads a token’s variable nothing sets is refused, unless the same change sets it', () => {
  const change = (...edits: { line: number; before: string; after: string }[]) => systemTool(repo, 'propose_change', { title: 'Small text', rationale: 'x', changes: [{ kind: 'token', id: 'text.small', value: { type: 'dimension', value: { value: 12, unit: 'px' }, description: 'x' } }, { kind: 'code', id: 'src/styles.css', value: { edits } }] }, { author: 'Declar' })
  const read = { line: 5, before: '.badge { padding: 2px }', after: '.badge { padding: 2px; font-size: var(--text-small) }' }
  assert.throws(() => change(read), /--text-small is read here and nothing in the app sets it/)
  assert.ok(change({ ...read, after: read.after.replace('--text-small', '--text-small, 12px') }))
  assert.ok(change(read, { line: 7, before: ':root { --radius-pill: 999px }', after: ':root { --radius-pill: 999px; --text-small: 12px }' }))
  assert.throws(() => change({ ...read, after: read.before + '\n.text-\\[13px\\] { font-size: 12px }' }), /overrides a class the code types[^]*merge_sizes/)
})

test('an agent’s code edit must be a stylesheet in the repo, and its lines must read as they do today', () => {
  const change = (id: string, line: number, before: string) => ({ title: 'x', rationale: 'x', changes: [{ kind: 'code', id, value: { edits: [{ line, before, after: 'y' }] } }] })
  assert.throws(() => systemTool(repo, 'propose_change', change('src/ui.tsx', 1, 'x'), {}), /only edit a CSS, SCSS or Less file/)
  assert.throws(() => systemTool(repo, 'propose_change', change('../other.css', 1, 'x'), {}))
  assert.throws(() => systemTool(repo, 'propose_change', change('src/styles.css', 1, '.page { color: blue }'), {}), /doesn’t read as your edit says/)
})

test('read_styles and a code edit never follow a link out of the repo', async () => {
  const { symlinkSync } = await import('node:fs')
  const outside = join(root, 'secret.css')
  writeFileSync(outside, '.button { secret: 1 }\n')
  symlinkSync(outside, join(path, 'src', 'linked.css'))
  const read = systemTool(repo, 'read_styles', { id: button }, {}) as { sheets: { file: string }[] }
  assert.deepEqual(read.sheets.map(sheet => sheet.file), ['src/styles.css'])
  assert.throws(() => systemTool(repo, 'propose_change', { title: 'x', rationale: 'x', changes: [{ kind: 'code', id: 'src/linked.css', value: { edits: [{ line: 1, before: '.button { secret: 1 }', after: 'y' }] } }] }, {}), /isn’t a file in this repo/)
})
