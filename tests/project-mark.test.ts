import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectMarks } from '../shared/workspace.ts'

// sc-project-color round 2: six hues after Default, the design's --mark-* values and --red-600
test('project colors are the six design hues, in the frame order', () => {
  assert.deepEqual(Object.keys(projectMarks), ['Blue', 'Teal', 'Green', 'Orange', 'Purple', 'Red'])
  assert.equal(projectMarks.Red, '#CF2F36')
})
