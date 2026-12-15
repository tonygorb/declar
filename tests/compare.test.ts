import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { changeText, crop, diffBox, factsWhy, readPng, readSaid, writePng } from '../server/compare.ts'

const image = (width: number, height: number, paint?: (x: number, y: number) => number[]) => {
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint?.(x, y) ?? [255, 255, 255, 255], (y * width + x) * 4)
  return { width, height, channels: 4, data }
}

test('a PNG Declar writes reads back the same, and the changed area is the box around the pixels that moved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-compare-'))
  const a = image(200, 100), b = image(200, 100, (x, y) => x >= 50 && x < 70 && y >= 10 && y < 30 ? [20, 20, 20, 255] : [255, 255, 255, 255])
  writeFileSync(join(dir, 'a.png'), writePng(a)); writeFileSync(join(dir, 'b.png'), writePng(b))
  const ra = readPng(join(dir, 'a.png'))!, rb = readPng(join(dir, 'b.png'))!
  assert.deepEqual(rb.data, b.data)
  assert.deepEqual(diffBox(ra, rb), { x: 25, y: 10, w: 10, h: 20 })
  // A font's smoothing settling (a channel moving by 8 or less) is no change
  assert.equal(diffBox(ra, image(200, 100, () => [250, 247, 255, 255])), undefined)
  assert.equal(diffBox(ra, image(100, 100)), undefined)
  writeFileSync(join(dir, 'c.png'), crop(rb, { x: 25, y: 10, w: 10, h: 20 }))
  const cut = readPng(join(dir, 'c.png'))!
  assert.equal(cut.width, 20); assert.equal(cut.height, 20); assert.equal(cut.data[0], 20)
})

const facts = { mode: 'Dark', commits: [{ short: '8e7908b', subject: 'Make the hero art follow Dark' }], files: [{ path: 'src/styles.css', added: 4, removed: 0, lines: [] }], gone: ['Hero art stays light in Dark'], added: [] }

test('with no agent, the page says the facts only (design answer 14 Dec 08:30, B)', () => {
  const text = changeText(facts)
  assert.equal(text.why, 'Your app changed outside Declar: commit 8e7908b, “Make the hero art follow Dark”, adds 4 lines to src/styles.css. Check no longer finds “Hero art stays light in Dark” on this screen.')
  assert.equal(text.before, 'Dark · Approved')
  assert.equal(text.after, 'Dark · Make the hero art follow Dark')
  assert.equal(text.files[0].note, '+4 lines')
  // One line is "+1 line" (sc-review-compare's file header counts lines)
  assert.equal(changeText({ ...facts, files: [{ path: 'a.css', added: 1, removed: 0, lines: [] }] }).files[0].note, '+1 line')
  assert.equal(changeText({ ...facts, files: [{ path: 'a.css', added: 1, removed: 1, lines: [] }] }).files[0].note, '+1 −1 lines')
  assert.equal(text.by, 'facts')
  assert.equal(factsWhy({ ...facts, commits: [], files: [], gone: [] }), 'Your app changed outside Declar: changes not committed yet.')
  assert.equal(factsWhy({ ...facts, commits: [...facts.commits, { short: 'aaaaaaa', subject: 'Older' }], files: [facts.files[0], { path: 'b.css', added: 1, removed: 2, lines: [] }], gone: [] }),
    'Your app changed outside Declar: 2 commits, the latest 8e7908b, “Make the hero art follow Dark”, changes 2 files.')
})

test('the agent adds what it sees after the facts; an answer that is not the JSON asked for counts as none', () => {
  const said = readSaid('Here it is: {"why": "The hero art now follows Dark.", "before": "hero art stays light.", "after": "the hero art follows Dark", "files": {"src/styles.css": "the hero art follows Dark"}}')
  const text = changeText(facts, said)
  assert.match(text.why, /on this screen\. The hero art now follows Dark\.$/)
  assert.equal(text.before, 'Dark · hero art stays light')
  assert.equal(text.files[0].note, '+4 lines · the hero art follows Dark')
  assert.equal(text.by, 'agent')
  assert.equal(readSaid('I could not see the pictures.'), undefined)
  assert.equal(readSaid('{"why": ""}'), undefined)
})
