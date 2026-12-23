import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leftLine, placesLeft, restLines, restOf } from '../shared/left-colors.ts'

test('one sentence for every color that was left, a count for each reason', () => {
  assert.equal(leftLine({ jobs: 17, mode: 7 }, 'reply'), 'I left 24 colors as they are: 17 do different jobs, and 7 show only in Light or only in Dark.')
  assert.equal(leftLine({ jobs: 17, mode: 7 }, 'page'), '24 colors were left as they are: 17 do different jobs, and 7 show only in Light or only in Dark.')
  assert.equal(leftLine({ jobs: 8, same: 1 }, 'reply'), 'I left 9 colors as they are: 8 do different jobs, and 1 looks the same as a name you already have.')
  assert.equal(leftLine({ jobs: 1, mode: 1, all: 'Dark', half: 3, risky: 1, unnamed: 2 }, 'reply'), 'I left 8 colors as they are: 1 does different jobs, 1 shows only in Dark, 3 can take a name in fewer than half of their places, 1 could look different with a name, and 2 didn’t get a clear name.')
  assert.equal(leftLine({ same: 1 }, 'reply'), 'I left 1 color as it is, because it looks the same as a name you already have.')
  assert.equal(leftLine({ jobs: 8 }, 'reply'), '8 colors do different jobs in different places, so they were left as they are.')
  assert.equal(leftLine({}, 'page'), '')
})
test('the places a new name doesn’t reach, by file', () => {
  const rest = placesLeft([
    { path: 'src/index.css', text: ':root { --brand: #9BDF26; }\n.a { @apply bg-blue-500; color: #9bdf26 }\n.b { color: var(--color-blue-500) }' },
    { path: 'src/a.tsx', text: '<p className="bg-primary text-blue-500/50 border-blue-5000 bg-[#9BDF26FF]">' }], ['blue-500', '#9BDF26', 'red-600'])
  assert.deepEqual(rest, [{ value: 'blue-500', files: [{ path: 'src/index.css', places: 2 }, { path: 'src/a.tsx', places: 1 }] }, { value: '#9BDF26', files: [{ path: 'src/index.css', places: 1 }] }])
  assert.equal(restOf(rest, 'blue-500'), 3); assert.equal(restOf(rest, 'red-600'), 0)
  assert.deepEqual(restLines(rest), { line: '4 places don’t use the new names yet. If you change one of these colors later, change those places too.', files: ['src/index.css, 3 places', 'src/a.tsx, 1 place'] })
  assert.equal(restLines([{ value: 'x', files: [{ path: 'a', places: 1 }] }])!.line, '1 place doesn’t use its new name yet. If you change that color later, change this place too.')
  assert.equal(restLines([]), undefined)
})
