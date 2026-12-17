// The reply's contrast note counts findings as Check does, one per token (D100), so it never disagrees with "Checked it"
// (QA 17 Dec: my-system-17's reply said "9 pairs fail contrast" and Apply then said "3 contrast findings")
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { check } from '../shared/check.ts'
import { checkedLine, draftContrastNote } from '../shared/check-run.ts'
import { validateSystem } from '../shared/system.ts'

test('a draft reply counts contrast findings the way Checked it does', () => {
  const system = validateSystem(JSON.parse(readFileSync(new URL('./fixtures/preview/my-system-17.json', import.meta.url), 'utf8')))
  const findings = check(system, [], { only: { areas: ['Contrast'] } }).findings.filter(f => f.kind === 'contrast')
  assert.ok(findings.length > 0)
  const note = draftContrastNote(system)
  const count = Number(/^(\d+) contrast findings?\b/.exec(note)?.[1])
  assert.equal(count, findings.length, note)
  // The same words as the Checked it line
  assert.ok(checkedLine(findings, system.modes).includes(note.slice(0, note.search(/[,:]/))), note + ' vs ' + checkedLine(findings, system.modes))
  assert.match(note, /\. Apply stays on; Color › Contrast lists them\.$/)
})
