import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeValues, fontSizeUses } from '../shared/check.ts'
import { borderDraft, elevationDraft, motionDraft, typeScaleDraft } from '../shared/code-tokens.ts'
import { emptySystem } from '../shared/system.ts'
import { revertDraft } from '../shared/changes.ts'

const css = `:root {
  --ink: #111;
}
.card { box-shadow: 0 1px 2px rgba(0,0,0,0.1); border: 1px solid var(--ink); }
.pop { box-shadow: 0 8px 24px rgba(0,0,0,0.2); outline: 2px solid #000; }
.tip { box-shadow: 0 1px 2px rgba(0,0,0,0.1); }
.btn { transition: background 0.15s ease, color .15s ease-out; }
.spin { animation: spin 0.9s linear infinite; }
.menu { transition: opacity 200ms cubic-bezier(0.4, 0, 0.2, 1) 50ms; }
`
const sources = [{ path: 'app.css', text: css }]
const system = emptySystem('t')
const apply = (text: string, draft: ReturnType<typeof elevationDraft>) => {
  const lines = text.split('\n')
  for (const change of draft!.changes) if (change.kind === 'code') for (const edit of [...change.value!.edits].sort((a, b) => b.line - a.line)) {
    assert.equal(lines.slice(edit.line - 1, edit.line - 1 + edit.before.split('\n').length).join('\n'), edit.before)
    lines.splice(edit.line - 1, edit.before.split('\n').length, ...edit.after.split('\n'))
  }
  return lines.join('\n')
}

test('elevation tokens are named by blur and every place reads its token', () => {
  const draft = elevationDraft(system, sources)!
  const tokens = draft.changes.filter(c => c.kind === 'token')
  assert.deepEqual(tokens.map(c => c.id), ['elevation.1', 'elevation.2'])
  const out = apply(css, draft)
  assert.match(out, /^:root \{\n  --elevation-1: 0 1px 2px rgba\(0,0,0,0.1\);\n  --elevation-2: 0 8px 24px rgba\(0,0,0,0.2\);\n  --ink: #111;/)
  assert.match(out, /\.card \{ box-shadow: var\(--elevation-1\);/)
  assert.match(out, /\.tip \{ box-shadow: var\(--elevation-1\); \}/)
  assert.equal(codeValues([{ path: 'app.css', text: out }]).shadows.length, 0)
})

test('border widths become width tokens and the style and color stay', () => {
  const draft = borderDraft(system, sources)!
  assert.deepEqual(draft.changes.filter(c => c.kind === 'token').map(c => c.id), ['border.1', 'border.2'])
  const out = apply(css, draft)
  assert.match(out, /border: var\(--border-1\) solid var\(--ink\)/)
  assert.match(out, /outline: var\(--border-2\) solid #000/)
})

test('motion tokens: durations by length, easings by name; delays stay', () => {
  const draft = motionDraft(system, sources)!
  assert.deepEqual(draft.changes.filter(c => c.kind === 'token').map(c => c.id), ['duration.fast', 'duration.base', 'duration.slow', 'easing.ease', 'easing.ease-out', 'easing.linear', 'easing.custom-1'])
  const out = apply(css, draft)
  assert.match(out, /transition: background var\(--duration-fast\) var\(--easing-ease\), color var\(--duration-fast\) var\(--easing-ease-out\);/)
  assert.match(out, /animation: spin var\(--duration-slow\) var\(--easing-linear\) infinite;/)
  assert.match(out, /transition: opacity var\(--duration-base\) var\(--easing-custom-1\) 50ms;/)
})

test('reverting a change that defines variables puts every line back', () => {
  const draft = elevationDraft(system, sources)!
  const applied = apply(css, draft)
  const revert = revertDraft({ ...draft, before: draft.changes.map(() => null) })
  assert.equal(apply(applied, revert as never), css)
})

test('a type scale: each distinct font size becomes font.size.N, smallest first, and every place reads its token', () => {
  const text = `:root {\n  --ink: #111;\n}\nh1 { font-size: 32px; }\np { font-size: 14px; }\nsmall { font-size: 0.75rem; }\n.lead { font-size: 14px; }\n.x { font-size: var(--ink); }\n`
  const draft = typeScaleDraft(system, [{ path: 'app.css', text }])!
  assert.deepEqual(draft.changes.filter(c => c.kind === 'token').map(c => c.id), ['font.size.1', 'font.size.2', 'font.size.3'])
  const out = apply(text, draft as never)
  assert.match(out, /^:root \{\n  --font-size-1: 0.75rem;\n  --font-size-2: 14px;\n  --font-size-3: 32px;\n  --ink: #111;/)
  assert.match(out, /h1 \{ font-size: var\(--font-size-3\); \}/)
  assert.match(out, /\.lead \{ font-size: var\(--font-size-2\); \}/)
  assert.equal(fontSizeUses([{ path: 'app.css', text: out }]).length, 0)
  assert.equal(typeScaleDraft(system, [{ path: 'app.css', text: out }]), undefined)
})

test('values are written where they stand when several rules share a line, also inside a longer value', () => {
  const text = ':root {\n  --ink: #111;\n}\n.a { width: 114px; margin: 14px; font-size: 14px; } .b { font-size: 12px; } .c { font-size: 14px; }\n.d { left: 11px; border: 1px solid red; } .e { border: 2px solid red; outline: 1px solid red; }\n'
  const one = [{ path: 'app.css', text }]
  const sizes = apply(text, typeScaleDraft(system, one)!)
  assert.ok(sizes.includes('.a { width: 114px; margin: 14px; font-size: var(--font-size-2); } .b { font-size: var(--font-size-1); } .c { font-size: var(--font-size-2); }'), sizes)
  const borders = apply(text, borderDraft(system, one)!)
  assert.ok(borders.includes('.d { left: 11px; border: var(--border-1) solid red; } .e { border: var(--border-2) solid red; outline: var(--border-1) solid red; }'), borders)
})
