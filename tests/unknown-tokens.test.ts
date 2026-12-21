import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withoutUnknownTokens } from '../shared/revision.ts'

// Agent eval lookup (final4, r7): white.a40 was named as an approved step; the system has white.a6, a8 and a12 only
test('a sentence naming a token the system lacks is left out, unless it offers it as new', () => {
  const tokens = new Set(['line', 'black.a6', 'black.a40', 'white.a6', 'white.a12'])
  const groups = new Set([...tokens].map(id => id.split('.')[0]))
  const text = 'Use `line`. It measures 1.1.\n\nThe nearest approved steps are `black.a40` and `white.a40`. I haven\u2019t measured those, and a `line.strong` token doesn\u2019t exist yet. I can draft `line.strong`. See `src/ui.tsx`.'
  const out = withoutUnknownTokens(text, id => tokens.has(id), groups)
  assert.doesNotMatch(out, /white\.a40/)
  assert.match(out, /Use `line`\. It measures 1\.1\./)
  assert.match(out, /doesn\u2019t exist yet/)
  assert.match(out, /I can draft `line\.strong`/)
  assert.match(out, /src\/ui\.tsx/)
})
