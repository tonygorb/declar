// Re-capture the pictures on the Guides pages (public/guides) from the design's own frames, Light and Dark, as WebP, 1x and 2x.
// Run it whenever a design frame a guide uses changes (build-questions, sc-guide-*: QA checks it), with the design running:
//   node scripts/guide-shots.mjs [design URL, default http://127.0.0.1:4710] [frame ...]
// With no frames named it captures every step screen in src/app/guides-data.json. Needs Google Chrome and cwebp.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const [design = 'http://127.0.0.1:4710', ...named] = process.argv.slice(2)
const data = JSON.parse(readFileSync(join(root, 'src/app/guides-data.json'), 'utf8'))
const frames = named.length ? named : [...new Set(Object.values(data.guides).flatMap(guide => guide.steps.map(step => step.shot)))]
const temp = mkdtempSync(join(tmpdir(), 'declar-guide-shots-'))
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  for (const frame of frames) for (const dark of [false, true]) {
    await page.goto(`${design}/concepts/screens/${frame}.html`)
    if (dark) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
    await page.waitForTimeout(350)
    const name = frame + (dark ? '.dark' : '')
    await page.screenshot({ path: join(temp, name + '.png') })
    // 2x as captured, and 1x scaled down from it (D066: served with srcset)
    execFileSync('cwebp', ['-quiet', '-q', '78', join(temp, name + '.png'), '-o', join(root, 'public/guides', name + '@2x.webp')])
    execFileSync('cwebp', ['-quiet', '-q', '78', '-resize', '1440', '900', join(temp, name + '.png'), '-o', join(root, 'public/guides', name + '.webp')])
  }
  console.log(`Captured ${frames.length} frames, Light and Dark, into public/guides`)
} finally {
  await browser.close()
  rmSync(temp, { recursive: true, force: true })
}
