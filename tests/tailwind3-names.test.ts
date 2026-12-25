// The colors cleanup on Tailwind 3: a new name goes in the app's tailwind.config, where its classes read it (server/tailwind-colors.ts
// configHome). What each form compiles to was read from real 3.3.6 and 3.4.17 builds.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-tailwind3-names-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
// The scripted agent answers, never a real one
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { codeSystem } = await import('../server/adopt.ts')
const { compose } = await import('../server/composer.ts')
const { systemTool } = await import('../server/tools.ts')
const { namesBlocked, writesByHand } = await import('../server/standard.ts')
const { configBlocked } = await import('../server/tailwind-colors.ts')
const { sameColor } = await import('../shared/color-roles.ts')
const { classSwapper, order3 } = await import('../server/class-colors.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const start = '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n'
const page = 'export default () => <main>\n  <i className="bg-[#9BDF26] p-2" />\n  <i className="hover:text-[#9bdf26]/50" />\n  <i className="bg-[#9BDF26] bg-opacity-50" />\n</main>\n'
const plain = "/** @type {import('tailwindcss').Config} */\nexport default {\n  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],\n  theme: {\n    extend: {},\n  },\n  plugins: [],\n};\n"
const shadcn = "module.exports = {\n  darkMode: ['class'],\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {\n      colors: {\n        background: 'hsl(var(--background))',\n        primary: { DEFAULT: 'hsl(var(--primary))' }, // the app's own\n      },\n    },\n  },\n  plugins: [require('tailwindcss-animate')],\n}\n"
const layered = start + '@layer base {\n  :root {\n    --background: 0 0% 100%;\n    --primary: 222 47% 11%;\n  }\n  .dark {\n    --background: 222 47% 11%;\n    --primary: 0 0% 100%;\n  }\n}\n'
function app(name: string, config: string | Record<string, string>, css = start, text = page, more: Record<string, string> = {}) {
  const path = join(root, name)
  const files = { 'src/index.css': css, 'src/main.tsx': "import './index.css'\n", 'src/App.tsx': text, ...(typeof config === 'string' ? { 'tailwind.config.js': config } : config), ...more }
  for (const [file, body] of Object.entries(files)) { mkdirSync(join(path, file, '..'), { recursive: true }); writeFileSync(join(path, file), body) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank' })
  const found = codeSystem(repo)
  if (found) store.decideProposal(repo, store.draftProposal(repo, { title: 'Import', rationale: 'x', changes: found.changes }, 'Declar').id, 'apply')
  const read = (file: string) => readFileSync(join(path, file), 'utf8')
  return { repo, read, same: () => { for (const [file, body] of Object.entries(files)) assert.equal(read(file), body, file) } }
}
const own = { author: 'Declar' }
const brand = { value: '#9BDF26', name: 'brand', uses: 'buttons' }
const clean = (repo: ReturnType<typeof app>['repo'], typed: object[] = [brand], more = {}) => (systemTool(repo, 'make_cleanup', { typed, ...more }, own) as { id: string }).id
const tokens = (repo: ReturnType<typeof app>['repo']) => store.readSystem(repo).system.tokens

test('an app with no :root: the color goes in the config as it is, the stylesheet stays, and Revert puts every file back', () => {
  const { repo, read, same } = app('bolt', plain)
  assert.equal(writesByHand(repo), true)
  const id = clean(repo)
  same()
  store.decideProposal(repo, id, 'apply')
  assert.equal(read('tailwind.config.js'), plain.replace('extend: {},', "extend: {\n      colors: { brand: '#9BDF26' }\n    },"))
  assert.equal(read('src/index.css'), start)
  assert.equal(read('src/App.tsx'), page.replace(/\[#9bdf26\]/gi, 'brand'))
  assert.deepEqual((tokens(repo)['color.brand'].extensions as Record<string, unknown>)['org.declar.code'], { theme: 'colors.brand', file: 'tailwind.config.js' })
  // Importing the app again finds the same token under the same name
  const again = codeSystem(repo)!.system.tokens['color.brand']
  assert.deepEqual([again.value, again.extensions], [tokens(repo)['color.brand'].value, tokens(repo)['color.brand'].extensions])
  store.decideProposal(repo, store.draftRevert(repo, id, 'Declar').id, 'apply')
  same()
  assert.equal(tokens(repo)['color.brand'], undefined)
})
test('an app whose config reads variables: the color is three numbers under :root and .dark, and the config lets a class fade it', () => {
  const { repo, read, same } = app('shadcn', shadcn, layered)
  const id = clean(repo)
  const origin = store.workspace(repo).proposals.find(p => p.id === id)!.origin as { blocks: string[]; config: string }
  assert.deepEqual([origin.blocks, origin.config], [[':root', '.dark'], 'tailwind.config.js'])
  store.decideProposal(repo, id, 'apply')
  assert.equal(read('src/index.css'), layered.replaceAll('--primary: 222 47% 11%;', '--primary: 222 47% 11%;\n    --brand: 155 223 38;').replace('--primary: 0 0% 100%;', '--primary: 0 0% 100%;\n    --brand: 155 223 38;'))
  assert.equal(read('tailwind.config.js'), shadcn.replace("// the app's own\n", "// the app's own\n        brand: 'rgb(var(--brand) / <alpha-value>)',\n"))
  const again = codeSystem(repo)!.system.tokens.brand
  assert.ok(sameColor(again.value, tokens(repo).brand.value))
  store.decideProposal(repo, store.draftRevert(repo, id, 'Declar').id, 'apply')
  same()
})
test('the config Lovable and shadcn write (prefix: "", satisfies Config) is read and takes a name', () => {
  const config = `import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: { center: true, padding: "2rem", screens: { "2xl": "1400px" } },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        ink: "#111111",
      },
      borderRadius: { lg: "var(--radius)" },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
`
  const css = layered.replaceAll('--primary:', '--border: 214 32% 91%;\n    --primary-foreground: 210 40% 98%;\n    --primary:')
  const { repo, read, same } = app('lovable', { 'tailwind.config.ts': config }, css)
  assert.equal(namesBlocked(repo), undefined)
  assert.ok(tokens(repo)['color.ink'], 'its own colors are imported')
  const id = clean(repo)
  store.decideProposal(repo, id, 'apply')
  assert.equal(read('tailwind.config.ts'), config.replace('ink: "#111111",\n', 'ink: "#111111",\n        brand: "rgb(var(--brand) / <alpha-value>)",\n'))
  store.decideProposal(repo, store.draftRevert(repo, id, 'Declar').id, 'apply')
  same()
})
test('a color with its own transparency goes in the config even there: a variable would lose it', () => {
  const { repo, read } = app('faded', shadcn, layered, page.replace(/#9bdf26/gi, '#9BDF2680'))
  store.decideProposal(repo, clean(repo, [{ ...brand, value: '#9BDF2680' }]), 'apply')
  assert.match(read('tailwind.config.js'), /brand: '#9BDF2680',/)
  assert.equal(read('src/index.css'), layered)
})
test('a config Declar can’t edit safely is refused with the reason, and nothing is written', () => {
  const refuses = (name: string, config: string | Record<string, string>, says: RegExp) => {
    const { repo, same } = app(name, config)
    assert.match(namesBlocked(repo)!, says); assert.equal(writesByHand(repo), false)
    assert.throws(() => clean(repo), error => says.test((error as Error).message))
    same()
  }
  refuses('two', { 'tailwind.config.js': plain, 'packages/b/tailwind.config.js': plain }, /^This app has 2 Tailwind config files/)
  refuses('preset', plain.replace('  plugins', "  presets: [require('./preset')],\n  plugins"), /because it brings in settings from another file/)
  refuses('spread', plain.replace('extend: {}', 'extend: { colors: { ...palette } }'), /because it brings in settings from another file/)
  refuses('function', plain.replace('extend: {}', 'extend: { colors: palette() }'), /because code that Declar doesn’t run puts the file together/)
  refuses('arrow', plain.replace('extend: {},', "extend: {},\n    colors: ({ theme }) => ({ ink: theme('ink') }),"), /because code that Declar doesn’t run puts the file together/)
  refuses('built', 'module.exports = make()\n', /because code that Declar doesn’t run puts the file together/)
  refuses('prefix', plain.replace('  plugins', "  prefix: 'tw-',\n  plugins"), /because it puts a prefix on every class/)
  refuses('prefix-code', plain.replace('  plugins', '  prefix: process.env.PREFIX,\n  plugins'), /because it puts a prefix on every class/)
  refuses('own', plain.replace('extend: {}', "textColor: { ink: '#111111' },\n    extend: {}"), /because it has a separate list of text colors \(textColor\), so/)
  refuses('none', {}, /has no Tailwind config file/)
})
test('asked for corners, the same reasons are about names, not colors, with no color-only ending; asked for colors they stay as they were', async () => {
  const own3 = plain.replace('extend: {}', "textColor: { ink: '#111111' },\n    extend: {}"), prefix = plain.replace('  plugins', "  prefix: 'tw-',\n  plugins")
  const theme = 'node_modules/tailwindcss/theme.css', ask = async (name: string, config: string, text: string) => {
    const { repo, same } = app(name, config, start, page, { [theme]: '@theme default {\n  --color-red-500: #f00;\n}\n' })
    await compose(repo, { provider: 'claude', text }, () => undefined, AbortSignal.timeout(60000)); same()
    return store.threads(repo)[0].messages.at(-1)!
  }
  const corners = await ask('ask-own', own3, 'Clean up my corners.'), colors = await ask('ask-own-colors', own3, 'Clean up my colors.'), tw = await ask('ask-prefix', prefix, 'Clean up my corners.')
  assert.equal(corners.text.split('\n\n')[0], 'Declar can’t add names to tailwind.config.js, because it has a separate list of text colors (textColor). Nothing was changed.')
  assert.deepEqual(corners.next?.map(n => n.label), ['Copy request', 'Check again']); assert.equal(corners.next![1].action, 'again:Clean up my corners.')
  assert.equal(colors.text.split('\n\n')[0], 'Declar can’t add color names to tailwind.config.js, because it has a separate list of text colors (textColor), so some classes couldn’t use the new names. Nothing was changed.')
  assert.equal(colors.next![1].action, 'again:Clean up my colors.')
  assert.equal(tw.text, 'Declar can’t safely add names to tailwind.config.js, because it puts a prefix on every class. Nothing was changed.\n\nThere’s no safe quick fix for this one, so your code stays as it is.')
})
test('a name the config already says, for a color or anything else, is taken', () => {
  for (const [name, extend] of [['text', "textColor: { brand: { 500: '#111111' } }"], ['back', "backgroundColor: { brand: '#111111' }"], ['size', "fontSize: { brand: '20px' }"], ['image', "backgroundImage: { 'brand': 'none' }"], ['group', "colors: { brand: { 500: '#111111' } }"]]) {
    const { repo } = app('taken-' + name, plain.replace('extend: {}', 'extend: { ' + extend + ' }'))
    assert.throws(() => clean(repo), /already has a class named brand/, name)
  }
})
test('a typed color the config or Tailwind has is read by that name, and nothing is added', () => {
  const { repo, read } = app('reuse', plain.replace('extend: {}', "extend: { colors: { lime: { brand: '#9bdf26' } } }"), start, page + '// <i className="text-blue-600 bg-[#2563eb]" />\nexport const B = () => <i className="text-blue-600 bg-[#2563eb]" />\n')
  const config = read('tailwind.config.js')
  store.decideProposal(repo, clean(repo, [{ ...brand, name: 'color.lime-brand' }, { value: '#2563EB', name: 'color.blue-600', uses: 'links' }]), 'apply')
  assert.equal(read('tailwind.config.js'), config)
  assert.match(read('src/App.tsx'), /bg-lime-brand p-2[\s\S]*hover:text-lime-brand\/50[\s\S]*text-blue-600 bg-blue-600"/)
})
test('a variable the config wraps without a place for transparency isn’t reused where classes fade colors', () => {
  const css = layered.replaceAll('--primary: 222 47% 11%;', '--primary: 82 74% 51%;').replaceAll('--primary: 0 0% 100%;', '--primary: 82 74% 51%;')
  const hex = '#9FDF25', typed = [{ value: hex, name: 'primary', uses: 'buttons' }], text = page.replace(/#9bdf26/gi, hex)
  const { repo } = app('fades', shadcn, css, text)
  assert.throws(() => clean(repo, typed), /#9FDF25 looks the same as primary, which this app already has/)
})
test('a follow-up that gives the new color another value reaches the config, or its variable, before and after it is applied', async () => {
  const teal = { colorSpace: 'srgb', components: [13 / 255, 148 / 255, 136 / 255] }
  for (const [name, config, css, id, file, before, after] of [['bolt-teal', plain, start, 'color.brand', 'tailwind.config.js', /brand: '#0D9488'/i, /brand: '#[0-9A-F]{6}'/i], ['shadcn-teal', shadcn, layered, 'brand', 'src/index.css', /--brand: 13 148 136;[\s\S]*--brand: 13 148 136;/, /--brand: 13 148 136;/]] as const) {
    const { repo, read, same } = app(name, config, css)
    const first = clean(repo)
    const next = store.draftProposal(repo, { title: 'Teal', rationale: 'x', changes: [{ kind: 'token', id, value: { type: 'color', value: teal, description: '' } }] }, 'Declar')
    store.foldIntoDraft(repo, first, next.id, false, true)
    store.decideProposal(repo, first, 'apply')
    assert.match(read(file), before, name); assert.match(read(file), after, name)
    assert.doesNotMatch(read(file), /9BDF26|155 223 38/i)
    store.decideProposal(repo, store.draftRevert(repo, first, 'Declar').id, 'apply')
    same()
  }
})
test('Tailwind 3 sorts its classes by plain characters: a name that would change which color shows is left out', () => {
  assert.deepEqual(['gray-50', 'gray-100', 'brand/50', 'brand', '[#fff]', 'black'].sort(order3), ['[#fff]', 'black', 'brand', 'brand/50', 'gray-100', 'gray-50'])
  const swap = (cls: string, to: string) => { const f = { path: 'src/a.tsx', text: '<i className="' + cls + '" />' }; return classSwapper([f], order3)(f, new Map([['[#9bdf26]', to]])).text }
  // [ comes before every letter, so gray wins now; with brand it still does, with surface it wouldn't
  assert.equal(swap('bg-[#9bdf26] bg-gray-100', 'brand'), '<i className="bg-brand bg-gray-100" />')
  assert.equal(swap('bg-[#9bdf26] bg-gray-100', 'surface'), '<i className="bg-[#9bdf26] bg-gray-100" />')
})
test('a class that keeps its typed color is reported with its place, whether or not others are named', () => {
  const text = 'export default () => <main>\n  <i className="bg-[#9BDF26] p-2" />\n  <i className="bg-[#9BDF26] bg-black" />\n  <i className="bg-[#111] bg-zinc-100" />\n</main>\n'
  const { repo } = app('still', plain, start, text)
  const made = systemTool(repo, 'make_cleanup', { typed: [{ ...brand, name: 'surface' }] }, own) as { classesNamed: number; stillTyped: unknown; stillTypedNote: string }
  assert.deepEqual([made.classesNamed, made.stillTyped], [1, [{ value: '#9BDF26', places: ['src/App.tsx:3'] }]])
  assert.match(made.stillTypedNote, /Tell the person which places stay typed/)
  assert.throws(() => clean(repo, [{ value: '#111', name: 'zz', uses: 'x' }]), /The classes: #111 at src\/App\.tsx:4\. Leave it out/)
  const all = systemTool(app('all-named', plain).repo, 'make_cleanup', { typed: [brand] }, own) as object
  assert.equal('stillTyped' in all, false)
})
test('comments and commas in the config stay where they were', () => {
  const extend = (body: string) => plain.replace('extend: {}', 'extend: ' + body)
  const write = (name: string, body: string) => { const a = app(name, extend(body)); const id = clean(a.repo); store.decideProposal(a.repo, id, 'apply'); const text = a.read('tailwind.config.js'); store.decideProposal(a.repo, store.draftRevert(a.repo, id, 'Declar').id, 'apply'); a.same(); return text }
  assert.equal(write('note', '{ /* colors here */ }'), extend("{ /* colors here */\n      colors: { brand: '#9BDF26' }\n    }"))
  assert.equal(write('tail', "{\n      colors: {\n        ink: '#111111' // text\n      }\n    }"), extend("{\n      colors: {\n        ink: '#111111', // text\n        brand: '#9BDF26'\n      }\n    }"))
  assert.equal(write('line', "{ colors: { ink: '#111111' } }"), extend("{ colors: { ink: '#111111', brand: '#9BDF26' } }"))
})
test('once applied, the name is a token like any other: its new value goes on its line, and both reverts restore every byte', () => {
  const teal = { colorSpace: 'srgb', components: [13 / 255, 148 / 255, 136 / 255] }
  for (const [name, config, css, id, file] of [['later', plain.replace('extend: {}', "extend: { // ours\n      spacing: { gap: '3px' }, /* keep */\n    }"), start, 'color.brand', 'tailwind.config.js'], ['later-variable', shadcn, layered, 'brand', 'src/index.css']] as const) {
    const { repo, read, same } = app(name, config, css), first = clean(repo)
    store.decideProposal(repo, first, 'apply')
    const applied = read(file)
    const next = store.draftProposal(repo, { title: 'Teal', rationale: 'x', changes: [{ kind: 'token', id, value: { ...tokens(repo)[id], value: teal, modes: undefined } }] }, 'Declar').id
    store.decideProposal(repo, next, 'apply')
    assert.equal(read(file).toLowerCase(), applied.toLowerCase().replaceAll('#9bdf26', '#0d9488').replace('155 223 38', '13 148 136').replace('155 223 38', '13 148 136'))
    store.decideProposal(repo, store.draftRevert(repo, next, 'Declar').id, 'apply')
    assert.equal(read(file), applied)
    store.decideProposal(repo, store.draftRevert(repo, first, 'Declar').id, 'apply')
    same()
  }
})

const blues = (n: number) => 'export default () => <main>\n' + '  <i className="bg-blue-600 p-2 hover:bg-blue-600/50 dark:bg-blue-600" />\n'.repeat(n) + '</main>\n'
const names = (repo: ReturnType<typeof app>['repo'], colors: object[]) => systemTool(repo, 'make_cleanup', { colors }, own) as { id: string; roles: number; classesNamed: number; tailwindColorsLeft: number; stillTyped?: { value: string; places: string[] }[] }
test('Tailwind 3: one of Tailwind’s own colors gets a role name, its old token leaves with its last class, and Revert brings both back', () => {
  for (const [name, config, css, id] of [['palette', plain, start, 'color.brand'], ['palette-vars', shadcn, layered, 'brand']] as const) {
    const { repo, read, same } = app(name, config, css, blues(4))
    const was = structuredClone(tokens(repo))
    assert.ok(was['color.blue-600'])
    const list = systemTool(repo, 'read_code_only', { part: 'Color' }, own) as { groups: { values: { key: string; uses: number }[] }[] }
    assert.deepEqual(list.groups[0].values.map(v => [v.key, v.uses]), [['blue-600', 12]])
    const made = names(repo, [{ value: 'blue-600', name: 'brand' }])
    assert.deepEqual([made.roles, made.classesNamed, made.tailwindColorsLeft, made.stillTyped], [1, 12, 0, undefined])
    store.decideProposal(repo, made.id, 'apply')
    assert.equal(read('src/App.tsx'), blues(4).replaceAll('blue-600', 'brand'))
    assert.match(read('tailwind.config.js'), id === 'brand' ? /brand: 'rgb\(var\(--brand\) \/ <alpha-value>\)'/ : /brand: '#2563EB'/i)
    if (id === 'brand') assert.equal(read('src/index.css').match(/--brand: 37 99 235;/g)?.length, 2)
    assert.ok(tokens(repo)[id])
    assert.equal(tokens(repo)['color.blue-600'], undefined)
    assert.equal((store.proposalsOf(repo).find(p => p.id === made.id)!.writeBack ?? []).length, 0)
    store.decideProposal(repo, store.draftRevert(repo, made.id, 'Declar').id, 'apply')
    same()
    assert.deepEqual(tokens(repo), was)
  }
})
test('Tailwind 3: a file that is kept keeps the color, and so does its token', () => {
  const { repo, read } = app('palette-keep', plain, start, blues(4), { 'src/Chart.tsx': blues(1) })
  const made = names(repo, [{ value: 'blue-600', name: 'brand', keep: ['src/Chart.tsx'] }])
  assert.deepEqual([made.classesNamed, made.stillTyped], [12, undefined])
  store.decideProposal(repo, made.id, 'apply')
  assert.equal(read('src/Chart.tsx'), blues(1))
  assert.ok(tokens(repo)['color.blue-600'] && tokens(repo)['color.brand'])
})
test('Tailwind 3: a revised cleanup that names another color puts the first one’s token back in the system', () => {
  const { repo } = app('palette-revise', plain, start, blues(3) + blues(3).replaceAll('blue-600', 'red-500'))
  const made = names(repo, [{ value: 'blue-600', name: 'brand' }])
  systemTool(repo, 'make_cleanup', { colors: [{ value: 'red-500', name: 'danger' }], id: made.id }, own)
  store.decideProposal(repo, made.id, 'apply')
  assert.deepEqual(['color.blue-600', 'color.red-500', 'color.brand', 'color.danger'].map(id => !!tokens(repo)[id]), [true, false, false, true])
})
test('a color used beside another keeps its name there and the place is told; one the config or a theme() reads keeps its token', () => {
  const text = blues(4) + 'export const B = () => <i className="bg-blue-600 bg-blue-700" />\n'
  const { repo } = app('palette-still', plain, start, text)
  assert.deepEqual(names(repo, [{ value: 'blue-600', name: 'brand' }]).stillTyped, [{ value: 'blue-600', places: ['src/App.tsx:7'] }])
  const themed = app('palette-theme', plain, start + '.a { color: theme(\'colors.blue.600\'); }\n', blues(4)).repo
  store.decideProposal(themed, names(themed, [{ value: 'blue-600', name: 'brand' }]).id, 'apply')
  assert.ok(tokens(themed)['color.blue-600'])
})
test('each reason an agent can fix comes with a request that names the real files; a prefix has none', () => {
  const ask = (...configs: [string, string][]) => configBlocked(configs.map(([path, text]) => ({ path, text })))?.request
  assert.match(ask()!, /^This app uses Tailwind 3 but has no Tailwind config file\. Find where/)
  assert.match(ask(['tailwind.config.js', plain], ['old/tailwind.config.js', plain])!, /: tailwind\.config\.js and old\/tailwind\.config\.js\. Find out which one the app builds with\. If nothing uses the other one, delete it\. If both are used, change nothing/)
  assert.match(ask(['a.ts', plain.replace('extend: {}', 'extend: { colors: ({ theme }) => ({ ink: theme("ink") }) }')])!, /^In a\.ts, code works out some of the settings/)
  assert.match(ask(['a.ts', plain.replace('  plugins', "  presets: [require('./p')],\n  plugins")])!, /^a\.ts brings in settings from another file/)
  assert.match(ask(['a.ts', plain.replace('extend: {}', "textColor: { ink: '#111' }")])!, /^In a\.ts, move textColor from theme to theme\.extend, so text classes/)
  const prefix = configBlocked([{ path: 'a.ts', text: plain.replace('  theme', "  prefix: 'tw-',\n  theme") }])!
  assert.match(prefix.why, /puts a prefix on every class/); assert.equal(prefix.request, undefined)
  assert.equal(configBlocked([{ path: 'a.ts', text: plain }]), undefined)
})
test('white and black never start the offer', () => {
  assert.equal(writesByHand(app('offer-white', plain, start, blues(5).replaceAll('blue-600', 'white')).repo), false)
})
test('one of Tailwind’s own colors starts the cleanup offer from 10 uses, on Tailwind 3', () => {
  assert.deepEqual([3, 4].map(n => writesByHand(app('offer-' + n, plain, start, blues(n)).repo)), [false, true])
})
test('shadcn’s [class*=\'size-\'] beside a color doesn’t keep it typed; a selector that asks for the color does', () => {
  const text = page.replace('p-2', "p-2 [&_svg:not([class*='size-'])]:size-4")
  assert.ok(clean(app('looks', plain, start, text).repo))
  assert.throws(() => clean(app('looked', plain, start, text, { 'src/find.ts': 'export const all = \'[class*="bg-[#9BDF26]"]\'\n' }).repo), /looks for the class/)
})
