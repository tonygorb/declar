// "Make every violet use the main color": every class follows it, in every way an app can hold its colors, or the answer says which stay
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { System } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-every-class-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { codeSystem } = await import('../server/adopt.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const start = '@import "tailwindcss";\n', light = '--color-accent: #7c3aed;\n  --color-page: #ffffff;', dark = '--color-accent: #a78bfa;\n  --color-page: #0f0f11;'
const inline = start + ':root {\n  --accent: #7c3aed;\n  --page: #ffffff;\n}\n\n.dark {\n  --accent: #a78bfa;\n  --page: #0f0f11;\n}\n\n@theme inline {\n  --color-accent: var(--accent);\n  --color-page: var(--page);\n}\n'
const plain = start + '@theme {\n  ' + dark + '\n}\n\n[data-theme="light"] {\n  ' + light + '\n}\n'
const page = `import './app.css'
const items = [{ box: 'bg-violet-500/10' }, { box: 'text-violet-500' }]
export const A = () => <><a className="bg-violet-500" /><a className="bg-violet-500" />{items.map(i => <i key={i.box} className={i.box} />)}</>
`
let n = 0
function app(css: string, tsx = page) {
  const path = join(root, 'app' + n++), put = (file: string, text: string) => { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  put('src/app.css', css); put('src/main.tsx', tsx); put('.gitignore', 'node_modules\n'); put('package.json', '{"dependencies":{"tailwindcss":"^4","react":"19"}}')
  put('node_modules/tailwindcss/theme.css', '@theme default {\n  --color-violet-500: #8b5cf6;\n  --color-violet-600: #7c3aed;\n}\n')
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path), read = codeSystem(repo) as unknown as { system?: System } & System | undefined, system = read?.system ?? read ?? { tokens: {} } as System
  put('.declar/system.json', JSON.stringify({ version: 2, name: 'App', description: '', components: {}, guidelines: {}, ...(system.modes?.length ? { modes: system.modes } : {}), tokens: system.tokens }))
  return { repo, system, css: () => readFileSync(join(path, 'src/app.css'), 'utf8'), tsx: () => readFileSync(join(path, 'src/main.tsx'), 'utf8') }
}
type Made = { id: string; throughStylesheet?: { value: string; places: string[] }[]; stillTyped?: { value: string; places: string[] }[] }
const merge = (a: ReturnType<typeof app>, into: string, values = ['violet-500']) => systemTool(a.repo, 'make_color_tokens', { names: [], merge: values.map(value => ({ value, into })), questions: [], title: 'Every violet uses the accent', why: 'You asked.' }, { author: 'Declar' }) as Made

test('A class in a list follows the token through one line in @theme inline, and the answer says so', () => {
  const a = app(inline), made = merge(a, 'accent')
  assert.deepEqual(made.throughStylesheet?.map(t => [t.value, t.places.length]), [['violet-500', 1]])
  const merged = store.workspace(a.repo).proposals.find(p => p.id === made.id)!.origin as unknown as { merged: { classes: number }[] }
  assert.equal(merged.merged[0].classes, 4)
  store.decideProposal(a.repo, made.id, 'apply')
  assert.match(a.tsx(), /className="bg-accent".*className="bg-accent"/)
  assert.match(a.tsx(), /'bg-violet-500\/10'/)
  assert.match(a.css(), /--color-page: var\(--page\);\n  --color-violet-500: var\(--accent\);\n}/)
})

test('Colors named in a plain @theme: the class is accent, the line reads the token, and no block is added', () => {
  const a = app(plain), made = merge(a, 'color.accent')
  store.decideProposal(a.repo, made.id, 'apply')
  assert.match(a.tsx(), /className="bg-accent"/)
  assert.match(a.css(), /@theme \{\n  --color-accent: #a78bfa;\n  --color-page: #0f0f11;\n  --color-violet-500: var\(--color-accent\);\n}/)
  assert.doesNotMatch(a.css(), /:root|@theme inline/)
  // The next look at the code finds nothing new
  const read = codeSystem(a.repo) as unknown as { system?: System } & System, system = store.readSystem(a.repo).system
  assert.deepEqual(Object.keys((read.system ?? read).tokens).filter(id => !system.tokens[id]), [])
  assert.equal(system.tokens['color.violet-500'].value, '{color.accent}')
})

test('A new color gets a name in an app with a plain @theme, and in one with only the import', () => {
  for (const css of [plain, start]) {
    const a = app(css), made = systemTool(a.repo, 'make_color_tokens', { names: [{ value: 'violet-500', name: 'brand' }], questions: [], title: 'Brand', why: 'You asked.' }, { author: 'Declar' }) as Made
    store.decideProposal(a.repo, made.id, 'apply')
    assert.match(a.css(), /:root \{\n  --brand: #8b5cf6;\n}\n\n@theme inline \{\n  --color-brand: var\(--brand\);\n}/i)
    assert.match(a.tsx(), /className="bg-brand"/)
  }
})

test('A shade kept because its hover would stop showing is said, never pointed at the token', () => {
  const a = app(inline, "import './app.css'\nconst go = { cls: 'bg-violet-500 hover:bg-violet-600' }\nexport const A = () => <><a className=\"text-violet-500\" /><b className=\"text-violet-600\" /><i className={go.cls} /></>\n")
  const made = merge(a, 'accent', ['violet-500', 'violet-600'])
  assert.deepEqual([made.throughStylesheet, made.stillTyped?.map(t => t.value)], [undefined, ['violet-500', 'violet-600']])
})

test('A theme that is dark first keeps its own colors, and a change of one reaches both looks', () => {
  const a = app(plain)
  assert.deepEqual([a.system.modes, (a.system.tokens['color.accent'].value as { components: number[] }).components.map(v => Math.round(v * 255))], [['Default', 'Light'], [167, 139, 250]])
  const orange = { colorSpace: 'srgb', components: [0.9764705882352941, 0.45098039215686275, 0.08627450980392157] }
  const id = store.draftProposal(a.repo, { title: 'Orange', rationale: 'You asked.', changes: [{ kind: 'token', id: 'color.accent', value: { ...a.system.tokens['color.accent'], value: orange, modes: { Light: orange } } }] } as never, 'You').id
  store.decideProposal(a.repo, id, 'apply')
  assert.equal(a.css().match(/--color-accent: #f97316;/g)?.length, 2)
})
