// A component's picture (24 Dec): whole and sharp from wherever it sits, never a neighbor, a closed part or another element
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { browser, shoot, type Marks } from '../server/capture.ts'
import { readPng } from '../server/compare.ts'
import { Album, picturesOf } from '../server/pictures.ts'

test('Pictures come whole from below the fold and out of a scroll box, a closed part gives none, and the page is left as it was', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-pictures-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), `<!doctype html><style>body{margin:0;background:#fff;font:16px sans-serif}
    .bar{position:sticky;top:0;height:60px;background:red;z-index:9}.badge{display:inline-block;padding:8px 12px;background:#00f;color:#fff}.badge.loud{background:#080}
    .card{width:400px;height:300px;background:#ddd}.shut{height:0;overflow:hidden}.tall{height:1500px}</style>
    <div class="bar">Bar</div><div class="shut"><div class="note">Hidden words</div></div><div class="tall"></div>
    <div style="height:120px;overflow:auto;width:300px"><div class="card">Card words</div></div><p><b class="badge">Plain</b> <b class="badge loud">Loud</b></p>`)
  let b
  try { b = await browser({ path: dir } as never) } catch (error) { t.skip('no Chrome, Edge or Playwright browser here: ' + String((error as Error).cause).replace(/\s+/g, ' ').slice(0, 900)); return }
  try {
    const context = await b.newContext({ viewport: { width: 1440, height: 900 } })
    const probe = { vars: {}, findings: [], components: [{ name: 'Card', selector: '.card' }, { name: 'Note', selector: '.note' },
      { name: 'Badge', selector: '.badge', variants: { prop: 'variant', words: ['plain', 'loud'] }, choices: [{ prop: 'variant', words: ['plain', 'loud'] }] }] } as never
    let taken: Awaited<ReturnType<typeof picturesOf>> = [], left = ''
    const marks: Marks = await shoot(context, pathToFileURL(join(dir, 'index.html')).href, join(dir, 'shot.png'), false, probe, undefined, { taken: async (page, _marks, found) => {
      taken = await picturesOf(page, probe, found, new Album(), dir, n => 'c' + n + '.png', () => 'rgb(255, 255, 255)')
      left = await page.evaluate(() => [...document.querySelectorAll('[style]')].map(el => el.getAttribute('style')).filter(s => /important/.test(s!)).join())
    } })
    const card = taken.find(item => item.name === 'Card')!.pic!
    assert.deepEqual([card.w, card.h, card.crop], [404, 304, undefined])
    const png = readPng(join(dir, card.file))!
    assert.deepEqual([png.width, png.height], [808, 608])
    // Its own gray in every corner inside the 2px around it: the sticky bar and the scroll box don't cut it
    for (const [x, y] of [[795, 60], [795, 10], [10, 595], [795, 595]]) assert.equal(png.data[(y * png.width + x) * png.channels], 0xdd)
    assert.equal(taken.find(item => item.name === 'Note'), undefined)
    assert.deepEqual(taken.find(item => item.name === 'Badge')!.choices?.map(c => c.word), ['loud'])
    assert.equal(left, '')
    // Note isn't on it, and without React's names Declar can't be sure
    assert.deepEqual(marks.components.map(c => [c.name, c.count, c.unsure]), [['Card', 1, undefined], ['Note', 0, true], ['Badge', 2, undefined]])
    assert.ok(marks.components.every(c => !c.crop))
    assert.ok(existsSync(join(dir, 'shot.png')))
  } finally { await b.close() }
})
