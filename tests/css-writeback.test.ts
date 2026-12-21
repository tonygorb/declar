// D117 (design sc-reach-apply-css, sc-reach-publish-css): a token change edits the app's own stylesheet line that holds the token,
// the one the browser uses, in that line's notation; Apply writes it with the system file, and an own edit saves it at once.
// The stylesheet is shadcn's layout as nextjs/saas-starter ships it: an older @layer base block, then the unlayered blocks that win.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { colorLike, writeBack } from '../shared/css-writeback.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-writeback-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const css = [
  '@import "tailwindcss";',              // 1
  '@layer base {',                       // 2
  '  :root {',                           // 3
  '    --destructive: 0 84.2% 60.2%;',   // 4
  '  }',                                 // 5
  '}',                                   // 6
  ':root {',                             // 7
  '  --destructive: hsl(0 84.2% 60.2%);',// 8
  '  --radius: 0.6rem;',                 // 9
  '}',                                   // 10
  '.dark {',                             // 11
  '  --destructive: hsl(0 62.8% 30.6%);',// 12
  '}',                                   // 13
  '@theme inline {',                     // 14
  '  --color-destructive: var(--destructive);', // 15
  '}', ''].join('\n')
const hsl = (h: number, s: number, l: number) => ({ colorSpace: 'hsl', components: [h, s, l] })
const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) })
const destructive = { type: 'color', value: hsl(0, 84.2, 60.2), modes: { Dark: hsl(0, 62.8, 30.6) }, description: '' }

test('The line the browser uses changes, in its own notation; the older @layer line is left and said so', () => {
  const now = { ...destructive, value: hex('#c81e1e') }
  const { code, report } = writeBack([{ path: 'app/globals.css', text: css }], [{ kind: 'token', id: 'destructive', value: now }] as never, [destructive] as never, ['Light', 'Dark'])
  assert.deepEqual(code, [{ kind: 'code', id: 'app/globals.css', value: { edits: [{ line: 8, before: '  --destructive: hsl(0 84.2% 60.2%);', after: '  --destructive: hsl(0 73.9% 45.1%);' }] } }])
  assert.deepEqual(report[0].rows, [{ line: 8, variable: '--destructive', token: 'destructive', mode: 'Light', now: 'hsl(0 84.2% 60.2%)', after: 'hsl(0 73.9% 45.1%)' }])
  assert.deepEqual(report[0].left, [{ line: 4, variable: '--destructive', why: 'an older @layer base block the app doesn’t use' }])
})

test('Dark changes the .dark line; a size keeps its unit; an unchanged value and an undeclared token write nothing', () => {
  const dark = { ...destructive, modes: { Dark: hsl(0, 70, 40) } }
  const radius = { type: 'dimension', value: { value: 0.6, unit: 'rem' }, description: '' }
  const { code } = writeBack([{ path: 'a.css', text: css }], [
    { kind: 'token', id: 'destructive', value: dark }, { kind: 'token', id: 'radius', value: { ...radius, value: { value: 0.5, unit: 'rem' } } },
    { kind: 'token', id: 'brand', value: { type: 'color', value: hex('#000000'), description: '' } }] as never, [destructive, radius, null] as never, ['Light', 'Dark'])
  const edits = code[0].kind === 'code' ? code[0].value!.edits : []
  assert.deepEqual(edits.map(e => [e.line, e.after]), [[9, '  --radius: 0.5rem;'], [12, '  --destructive: hsl(0 70% 40%);']])
})

test('A token pointed at another reaches the stylesheet: its variable when the file holds it in the same notation, else the color itself (test round 9, Elif and Priya)', () => {
  const sheet = [':root {', '  --primary: hsl(240 6% 10%);', '  --ring: hsl(240 10% 4%);', '  --bare: 240 10% 4%;', '}'].join('\n')
  const was = { type: 'color', value: hsl(240, 10, 4), description: '' }
  const line = (id: string, target: string) => { const { code } = writeBack([{ path: 'a.css', text: sheet }], [{ kind: 'token', id, value: { ...was, value: '{' + target + '}' } }] as never, [was] as never, ['Light'], key => key === 'blue.800' ? hex('#1e40af') : hsl(240, 6, 10)); return code[0]?.kind === 'code' ? code[0].value!.edits[0].after : undefined }
  assert.equal(line('ring', 'primary'), '  --ring: var(--primary);')
  assert.equal(line('ring', 'blue.800'), '  --ring: hsl(225.9 70.7% 40.2%);')
  assert.equal(line('bare', 'primary'), '  --bare: 240 6% 10%;', 'a bare triple never reads a whole color')
})

test('A follow-up that gives the draft’s own new token another value changes the line that adds it, in every mode (test round 9, Priya: teal in the record, orange in the stylesheet)', () => {
  const path = join(root, 'fold')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'a.css'), [':root {', '  --radius: 1px;', '}', '.dark {', '  --x: 1px;', '}', ''].join('\n'))
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const brand = (light: string, dark: string) => ({ kind: 'token', id: 'fold-brand', value: { type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' } })
  const draft = store.draftProposal(repo, { title: 'Orange as a token', rationale: 'Same color.', changes: [brand('#ff6900', '#ff6900'), { kind: 'code', id: 'a.css', value: { edits: [
    { line: 2, before: '  --radius: 1px;', after: '  --radius: 1px;\n  --fold-brand: #ff6900;' }, { line: 5, before: '  --x: 1px;', after: '  --x: 1px;\n  --fold-brand: #ff6900;' }] } }] } as never, 'Declar')
  const newer = store.draftProposal(repo, { title: 'Teal', rationale: 'Brand is teal.', changes: [brand('#0f766e', '#5eb8ad')] } as never, 'Declar')
  store.foldIntoDraft(repo, draft.id, newer.id, false, true)
  const item = store.workspace(repo).proposals.find(p => p.id === draft.id)!
  const code = item.changes.find(c => c.kind === 'code')
  assert.deepEqual(code?.kind === 'code' && code.value!.edits.map(e => e.after.split('\n')[1]), ['  --fold-brand: #0f766e;', '  --fold-brand: #5eb8ad;'])
  assert.equal(item.rationale, 'Brand is teal.', 'one description, the latest')
})

test('Each notation stays itself', () => {
  const red = hex('#c81e1e')
  assert.equal(colorLike('#FF0000', red), '#C81E1E')
  assert.equal(colorLike('#ff0000', red), '#c81e1e')
  assert.equal(colorLike('rgb(255, 0, 0)', red), 'rgb(200, 30, 30)')
  assert.equal(colorLike('hsl(0, 100%, 50%)', red), 'hsl(0, 73.9%, 45.1%)')
  assert.match(colorLike('oklch(0.6 0.2 25)', red)!, /^oklch\(0\.5\d+ 0\.\d+ [\d.]+\)$/)
  assert.match(colorLike('oklch(60% 0.2 25)', red)!, /^oklch\(5\d(\.\d+)?% 0\.\d+ [\d.]+\)$/)
})

function repoWith(name: string) {
  const path = join(root, name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  mkdirSync(join(path, 'app'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'app/globals.css'), css)
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: { destructive } }, null, 2))
  return store.getRepo(path)
}

test('A drafted change carries the stylesheet line; Apply writes it with the system file', () => {
  const repo = repoWith('apply')
  const item = store.draftProposal(repo, { title: 'Darken destructive', rationale: 'Destructive text was 3.7 on background.', changes: [{ kind: 'token', id: 'destructive', value: { ...destructive, value: hex('#c81e1e') } }] }, 'Declar')
  assert.deepEqual(item.changes.map(c => c.kind), ['token', 'code'])
  assert.equal(item.writeBack?.[0].path, 'app/globals.css')
  assert.match(item.rationale, /app\/globals\.css holds this token, so the same lines change there, written the way the file writes them\.$/)
  store.decideProposal(repo, item.id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'app/globals.css'), 'utf8').split('\n')[7], '  --destructive: hsl(0 73.9% 45.1%);')
})

test('An own edit writes the line at once; saving it back takes the line back and leaves the version', () => {
  const repo = repoWith('own')
  const line = () => readFileSync(join(repo.path, 'app/globals.css'), 'utf8').split('\n')[7]
  const change = (value: unknown) => ({ title: 'destructive', rationale: 'Edited destructive.', changes: [{ kind: 'token', id: 'destructive', value: { ...destructive, value } }] })
  store.saveOwnEdit(repo, change(hex('#c81e1e')), 'Tom')
  assert.equal(line(), '  --destructive: hsl(0 73.9% 45.1%);')
  const version = store.workspace(repo).proposals.find(p => p.status === 'applied')!
  assert.equal(version.title, 'destructive in Light')
  assert.deepEqual(version.writeBack?.[0].rows.map(r => [r.now, r.after]), [['hsl(0 84.2% 60.2%)', 'hsl(0 73.9% 45.1%)']])
  store.saveOwnEdit(repo, change(hsl(0, 84.2, 60.2)), 'Tom')
  assert.equal(line(), '  --destructive: hsl(0 84.2% 60.2%);')
  assert.equal(store.workspace(repo).proposals.filter(p => p.status === 'applied').length, 0)
})

// Test round 8, Sam: the agent said it had no line number while the change page showed line 195
test('propose_change tells the agent the stylesheet lines Apply writes', async () => {
  const { systemTool } = await import('../server/tools.ts')
  const repo = repoWith('lines')
  const result = systemTool(repo, 'propose_change', { title: 'Darken destructive', rationale: 'Destructive text was 3.7 on background.', changes: [{ kind: 'token', id: 'destructive', value: { ...destructive, value: hex('#c81e1e') } }] }, {}) as { writes?: { path: string; lines: number[] }[] }
  assert.deepEqual(result.writes, [{ path: 'app/globals.css', lines: [8] }])
})
