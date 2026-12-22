// Tailwind 4 keeps an app's values in @theme (tailwindcss.com/docs/theme): Import reads them as it reads :root, and a change edits
// the line inside the block (22 Dec: an app with its values only there came in with "No typography tokens yet")
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cssToResolver } from '../shared/css-tokens.ts'
import { writeBack } from '../shared/css-writeback.ts'
import { check } from '../shared/check.ts'
import { importTokens } from '../shared/system.ts'

const read = (css: string) => { const { resolver, modes, issues } = cssToResolver(css); return { modes, issues, tokens: importTokens(resolver, {}, { modes }).tokens } }
const types = (css: string) => Object.fromEntries(Object.entries(read(css).tokens).map(([key, token]) => [key, token.type]))
const values = `
  --color-brand: #ff6600;
  --font-body: "Inter", sans-serif;
  --text-lg: 1.25rem;
  --text-lg--line-height: 1.4;
  --font-weight-bold: 700;
  --leading-tight: 1.25;
  --radius-card: 12px;
  --shadow-card: 0 1px 2px rgb(0 0 0 / 0.1);
  --spacing: 0.25rem;
  --breakpoint-3xl: 120rem;
  --container-page: 72rem;
  --blur-glass: 12px;
  --ease-out-soft: cubic-bezier(0.2, 0, 0, 1);
`

test('Values set only in @theme come in as they do under :root, every type', () => {
  for (const rule of ['@theme', '@theme inline', '@theme static', '@theme default']) {
    const { tokens, issues } = read('@import "tailwindcss";\n' + rule + ' {' + values + '}')
    assert.deepEqual(issues, [])
    assert.deepEqual(tokens, read(':root {' + values + '}').tokens, rule)
    assert.equal(Object.keys(tokens).length, 13)
  }
  assert.equal(types('@theme {' + values + '}')['text.lg--line-height'], 'number')
})

test('A name @theme gives a variable from outside it is no second token; one @theme value pointing at another is', () => {
  const css = `:root { --primary: #111111; --radius: 0.5rem; } .dark { --primary: #eeeeee; }
@theme inline { --color-primary: var(--primary); --radius-sm: calc(var(--radius) - 4px); --radius-lg: var(--radius); --color-soft: color-mix(in oklab, var(--primary) 20%, transparent);
  --font-sans: var(--font-geist-sans); --font-heading: var(--font-sans); --font-mono: var(--font-mono);
  --color-brand: #ff6600; --color-action: var(--color-brand); }`
  const { tokens, modes, issues } = read(css)
  assert.deepEqual(modes, ['Light', 'Dark'])
  assert.deepEqual(issues, [])
  assert.deepEqual(Object.keys(tokens).sort(), ['color.action', 'color.brand', 'primary', 'radius'])
  assert.equal(tokens['color.action'].value, '{color.brand}')
})

test('The same variable in @theme, :root and .dark is one token, as the browser reads it', () => {
  const { tokens, modes } = read('@theme { --color-brand: #ff0000; --color-page: #ffffff; } :root { --color-brand: #00ff00; } .dark { --color-page: #000000; }')
  assert.deepEqual(modes, ['Light', 'Dark'])
  assert.equal(Object.keys(tokens).length, 2)
  assert.deepEqual((tokens['color.brand'].value as { components: number[] }).components, [0, 1, 0])
  assert.deepEqual((tokens['color.page'].modes!.Dark as { components: number[] }).components, [0, 0, 0])
  // With no :root at all, @theme is the first mode
  assert.deepEqual(read('.dark { --color-page: #000000; } @theme { --color-page: #ffffff; }').modes, ['Light', 'Dark'])
})

test('Keyframes inside @theme, a reset and a comment take no value with them; what can’t be read is said', () => {
  const { tokens, issues } = read(`@theme {
  --color-*: initial; --color-red-500: initial;
  /* --color-old: #123456; */
  --text-sm: 14px;
  @keyframes spin-slow { from { --x: 1px; rotate: 0deg } to { rotate: 360deg } }
  --font-display: Satoshi;
  --tracking-tight: -0.02em;
}`)
  assert.deepEqual(Object.keys(tokens).sort(), ['font.display', 'text.sm'])
  assert.equal(tokens['font.display'].type, 'fontFamily')
  assert.deepEqual(issues, ['--tracking-tight uses em, which DTCG dimensions do not allow (px or rem only).'])
})

test('A change edits the line inside @theme; a name for an outside variable stays as it is', () => {
  const text = ['@theme {', '  --color-brand: #ff6600;', '  --text-lg: 1.25rem;', '  --font-body: "Inter", sans-serif;', '  --color-primary: var(--primary);', '}', ':root { --primary: #111111; }', '.dark { --color-brand: #cc5200; }'].join('\n')
  const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) })
  const token = (type: string, value: unknown, modes?: unknown) => ({ type, value, description: '', ...(modes ? { modes } : {}) })
  const change = (id: string, was: unknown, now: unknown) => { const { code } = writeBack([{ path: 'a.css', text }], [{ kind: 'token', id, value: now }] as never, [was] as never, ['Light', 'Dark']); return code[0]?.kind === 'code' ? code[0].value!.edits.map(e => [e.line, e.after]) : [] }
  assert.deepEqual(change('color.brand', token('color', hex('#ff6600'), { Dark: hex('#cc5200') }), token('color', hex('#0f766e'), { Dark: hex('#5eb8ad') })), [[2, '  --color-brand: #0f766e;'], [8, '.dark { --color-brand: #5eb8ad; }']])
  assert.deepEqual(change('text.lg', token('dimension', { value: 1.25, unit: 'rem' }), token('dimension', { value: 1.5, unit: 'rem' })), [[3, '  --text-lg: 1.5rem;']])
  assert.deepEqual(change('font.body', token('fontFamily', ['Inter', 'sans-serif']), token('fontFamily', ['Onest', 'sans-serif'])).map(e => e[0]), [4])
  assert.deepEqual(change('color.primary', token('color', hex('#111111')), token('color', hex('#ff0000'))), [])
})

test('Where :root sets the same variable, the change edits the line the browser uses', () => {
  const text = '@theme {\n  --radius-card: 8px;\n}\n@layer base {\n  :root {\n    --radius-card: 12px;\n  }\n}'
  const token = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' }, description: '' })
  const { code } = writeBack([{ path: 'a.css', text }], [{ kind: 'token', id: 'radius.card', value: token(16) }] as never, [token(12)] as never, [])
  assert.deepEqual(code[0].kind === 'code' && code[0].value!.edits.map(e => e.line), [6])
})

test('shadcn’s own stylesheet comes in as before: 32 tokens', () => {
  assert.equal(Object.keys(read(readFileSync(new URL('./fixtures/shadcn/globals.css', import.meta.url), 'utf8')).tokens).length, 32)
})

test('Check: a value only Tailwind classes read is used, whatever its type; one no class names is not', () => {
  const css = '@theme {\n' + ['--text-lg: 1.25rem', '--text-lg--line-height: 1.4', '--leading-tight: 1.25', '--font-weight-heavy: 850', '--spacing: 0.25rem', '--spacing-gutter: 18px', '--breakpoint-wide: 90rem', '--container-page: 72rem', '--ease-soft: cubic-bezier(0.2, 0, 0, 1)', '--blur-glass: 12px', '--spacing-lost: 19px'].map(l => '  ' + l + ';').join('\n') + '\n}\n'
  const { tokens } = read(css)
  const system = { version: 1, name: 'T', tokens, components: {}, guidelines: '' } as never
  const page = { path: 'a.tsx', text: '<p className="text-lg leading-tight font-heavy p-4 -mt-gutter wide:flex max-w-page ease-soft backdrop-blur-glass" />' }
  const { findings } = check(system, [{ path: 'a.css', text: css }, page])
  assert.deepEqual(findings.filter(f => f.kind === 'unused').flatMap(f => (f as { tokens?: string[] }).tokens ?? [f.token]), ['spacing.lost'])
})
