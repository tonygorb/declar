import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browser, shoot } from '../server/capture.ts'

// Only the declaration that wins counts (usability color-usage-c5905ef): `button { background: var(--color-action) }` doesn't
// count for a secondary button whose `button.secondary { background: var(--color-page) }` wins. Each element once per token.
test('a capture counts a token only where its declaration wins the cascade', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-cascade-'))
  writeFileSync(join(dir, 'index.html'), `<!doctype html><style>
    :root { --color-brand: #304ee2; --color-page: #fff; --color-action: var(--color-brand); --color-ink: #111 }
    button { background: var(--color-action); color: var(--color-ink); padding: 8px }
    button.secondary { background: var(--color-page) }
    .loud { background: var(--color-page) !important }
    #hero button { background: var(--color-action) }
    @media (max-width: 10px) { button { background: var(--color-page) } }
    é.état, b.état { color: var(--color-ink) } @layer base { .card { background: var(--color-page) } }
    .card { background: var(--color-brand); padding: 8px }
  </style>
  <button>Buy</button><b class="état">é</b><button class="secondary">Save</button><button class="secondary" style="background: red">Inline</button>
  <div id="hero"><button class="secondary">Hero</button><button class="loud">Loud</button></div><div class="card">Card</div>`)
  let b
  try { b = await browser({ path: dir } as never) } catch (error) { t.skip('no Chrome, Edge or Playwright browser here: ' + String((error as Error).cause).replace(/\s+/g, ' ').slice(0, 900)); return }
  try {
    const context = await b.newContext({ viewport: { width: 1440, height: 900 } })
    const vars = { '--color-brand': 'color.brand', '--color-page': 'color.page', '--color-action': 'color.action', '--color-ink': 'color.ink' }
    const marks = await shoot(context, pathToFileURL(join(dir, 'index.html')).href, join(dir, 'shot.png'), false, { vars, through: { 'color.action': ['color.brand'] }, components: [], findings: [] } as never)
    const count = Object.fromEntries(marks.tokens.map(token => [token.key, token.count]))
    // action: Buy, and Hero (an id beats the class); not the two secondaries outside #hero, not Loud (!important page)
    assert.equal(count['color.action'], 2)
    // brand: those two through the alias, plus the card (unlayered beats the layer)
    assert.equal(count['color.brand'], 3)
    // page: the secondary and Loud; the inline red one and the card count for nothing; the @media rule doesn't apply
    assert.equal(count['color.page'], 2)
    assert.equal(count['color.ink'], 6)  // the five buttons and the b with a non-ASCII class (a selector in any script can't stall the reader)
    // Each place is marked for the spotlight viewer: the element (its tag, no component here), the property as written, in reading order
    const action = marks.tokens.find(token => token.key === 'color.action')!.boxes!
    assert.deepEqual(action.map(box => box.el + ' ' + box.prop), ['button background', 'button background'])
    assert.ok(action[0].crop.y < action[1].crop.y || (action[0].crop.y === action[1].crop.y && action[0].crop.x < action[1].crop.x))
    assert.equal(marks.tokens.find(token => token.key === 'color.brand')!.boxes!.length, 3)
  } finally { await b.close() }
})
