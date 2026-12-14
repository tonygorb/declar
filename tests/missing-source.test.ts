import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findSourceAsk, fixFor, missingSources } from '../shared/check.ts'

// A component whose source file is gone is a Check finding (design answer, 14 Dec 09:45): the row reads "src/ui.tsx is no
// longer in your repo", Remove component drafts its removal, and Find it hands it to Declar
test('a component whose source file is gone is a finding with Remove component and Find it', () => {
  const system = { tokens: {}, components: {
    card: { name: 'Card', source: 'src/ui.tsx', description: '', example: '' },
    button: { name: 'Button', source: 'src/Button.tsx', description: '', example: '' },
    badge: { name: 'Badge', source: '', description: '', example: '' } } } as never
  const findings = missingSources(system, path => path === 'src/Button.tsx')
  assert.deepEqual(findings.map(f => [f.id, f.area, f.title, f.sub, f.action]), [['missing-source|card', 'Components', 'src/ui.tsx is no longer in your repo', 'Components · Card', 'Remove component']])
  const draft = fixFor(system, findings[0])!
  assert.equal(draft.title, 'Remove Card')
  assert.deepEqual(draft.changes, [{ kind: 'component', id: 'card', value: null }])
  assert.equal(findSourceAsk(findings[0], 'Card'), 'Card’s source file, src/ui.tsx, is no longer in the repo. Find where it moved or was renamed, and draft the new source path as a change.')
})
