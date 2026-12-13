// Loading and motion (D081, frame f-motion): the skeleton's 200 ms show-delay and 400 ms minimum, the timing tokens in Declar's
// own system, and reduced motion holding everything still.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { holdFor, showAfter, skeletonClock } from '../src/app/skeleton.ts'

// A hand-turned clock: timers run when the test moves time on
function fakeTime() {
  let now = 0, next = 1
  const due = new Map<number, { at: number; run: () => void }>()
  return {
    timers: { set: (run: () => void, ms: number) => { const id = next++; due.set(id, { at: now + ms, run }); return id }, clear: (id: unknown) => { due.delete(id as number) }, now: () => now },
    to(at: number) { for (;;) { const first = [...due.entries()].filter(([, t]) => t.at <= at).sort((a, b) => a[1].at - b[1].at)[0]; if (!first) break; due.delete(first[0]); now = first[1].at; first[1].run() } now = at },
  }
}

test('a load under 200 ms shows no skeleton at all', () => {
  const time = fakeTime(), seen: boolean[] = []
  const clock = skeletonClock(shown => seen.push(shown), time.timers)
  clock(true); time.to(150); clock(false); time.to(1000)
  assert.deepEqual(seen, [])
})

test('a skeleton shows after 200 ms and stays at least 400 ms', () => {
  const time = fakeTime(), seen: [number, boolean][] = []
  const clock = skeletonClock(shown => seen.push([time.timers.now(), shown]), time.timers)
  clock(true); time.to(250); clock(false); time.to(2000)
  assert.deepEqual(seen, [[showAfter, true], [showAfter + holdFor, false]])
})

test('a long load hides the skeleton as soon as it is done', () => {
  const time = fakeTime(), seen: [number, boolean][] = []
  const clock = skeletonClock(shown => seen.push([time.timers.now(), shown]), time.timers)
  clock(true); time.to(1500); clock(false); time.to(1500)
  assert.deepEqual(seen, [[200, true], [1500, false]])
})

const css = readFileSync(fileURLToPath(new URL('../src/app/app.css', import.meta.url)), 'utf8')
test('the timings are Declar’s tokens: one curve, 120, 160 and 240 ms, 1.6 s', () => {
  const tokens = JSON.parse(readFileSync(fileURLToPath(new URL('../.declar/system.json', import.meta.url)), 'utf8')).tokens
  assert.deepEqual(tokens.ease.value, [0.2, 0, 0, 1])
  assert.deepEqual([tokens['dur.fast'].value.value, tokens['dur.mid'].value.value, tokens.dur.value.value], [120, 160, 240])
  assert.deepEqual(tokens.shimmer.value, { value: 1.6, unit: 's' })
  assert.match(css, /\.d-menu \{ animation: d-menu-in var\(--dur-mid\) var\(--ease\)/)
  assert.match(css, /\.scrim > \.d-dialog \{ animation: d-dialog-in var\(--dur\) var\(--ease\)/)
  assert.match(css, /animation: d-sheen var\(--shimmer\) linear infinite/)
})

test('reduced motion: fades only, no sheen, spinners and the status line hold still', () => {
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce) {\n  .d-menu'))
  assert.match(reduced, /\.d-menu, \.scrim > \.d-dialog \{ animation-name: d-fade; \}/)
  assert.match(reduced, /\.skel i::after, \.sk::after \{ display: none; \}/)
  assert.match(reduced, /\.spn \{ animation: none; \}/)
  assert.match(reduced, /\.d-status-line \.shine \{ animation: none;/)
  assert.match(css, /@keyframes d-fade \{ from \{ opacity: 0; \} \}/)
})
