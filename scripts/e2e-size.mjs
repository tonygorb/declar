// The stress pass (E2E_SIZE=WxH): every page an end-to-end script opens at the usual 1440x900 (or with no size) starts at
// E2E_SIZE instead; a page a script opens at a size of its own keeps it. Where the window folds the conversation (the rail's
// Conversation button under 1120, the Conversation tab on a phone), a step on something in the conversation opens it first,
// and a step on the page closes it first (or picks the Page tab). Without E2E_SIZE nothing changes.
export const size = process.env.E2E_SIZE ? Object.fromEntries(process.env.E2E_SIZE.split('x').map((v, i) => [i ? 'height' : 'width', Number(v)])) : undefined

let busy = false
const inConversation = '.left, .d-thread, .d-comp'
const composer = page => page.locator('.d-comp textarea').first()
/** Brings the part of the window a locator's element is in to the front, before a step on it */
async function reveal(locator, read = false) {
  if (busy) return
  busy = true
  try {
    const page = locator.page()
    // From 1120 the conversation and the page are both on screen: nothing to bring to the front
    if ((page.viewportSize()?.width ?? 0) >= 1120) return
    // An element that isn't there yet says nothing about which side it will be on: wait briefly for it, and move nothing if it
    // doesn't come (a wait for the Contrast page's rows on a phone opened the conversation over it, 17 Dec)
    let count = await locator.count().catch(() => 0)
    // A read (a wait, innerText) doesn't wait here: what it reads can be gone in a moment (a reply shown just before the page
    // moves on), so it moves the window only for an element already there
    if (!count && !read) { await locator.first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => {}); count = await locator.count().catch(() => 0) }
    if (!count) return
    const inside = await locator.first().evaluate((e, s) => !!e.closest(s), inConversation).catch(() => false)
    // A dialog or a menu floats over both sides: a step in it moves nothing
    if (count && await locator.first().evaluate(e => !!e.closest('.d-dialog, [role=dialog], .d-menu, .srcm')).catch(() => false)) return
    const open = await composer(page).isVisible().catch(() => false)
    if (inside && !open) await conversation(page)
    else if (!inside && open) await pageSide(page)
  } finally { busy = false }
}
const reads = ['waitFor']
let patched = false
function patch(page) {
  if (patched) return
  patched = true
  const proto = Object.getPrototypeOf(page.locator('body'))
  // innerText reads hidden text too, so a read of the text moves nothing (it could fold away a reply the page shows only briefly)
  for (const name of ['click', 'fill', 'press', 'type', 'pressSequentially', 'check', 'hover', 'waitFor']) {
    const act = proto[name]
    proto[name] = async function (...args) { await reveal(this, reads.includes(name)); return act.apply(this, args) }
  }
}

/** The browser, with each new page opened at E2E_SIZE from the start */
export function sized(browser) {
  if (!size) return browser
  const open = browser.newPage.bind(browser)
  browser.newPage = async (options = {}) => {
    // fixed: true keeps a page at its own size (a check of the desktop sidebar's mark)
    const { fixed, ...rest } = options
    const usual = !fixed && (!rest.viewport || rest.viewport.width === 1440 && rest.viewport.height === 900)
    const page = await open(usual ? { ...rest, viewport: size } : rest)
    patch(page)
    return page
  }
  return browser
}

/** Shows the conversation when the window folds it; a no-op where it is already on screen */
export async function conversation(page) {
  if (await composer(page).isVisible().catch(() => false)) return
  const was = busy; busy = true
  try {
    const tab = page.getByRole('tab', { name: 'Conversation' })
    if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(300); return }
    const rail = page.getByRole('button', { name: 'Conversation', exact: true })
    if (await rail.isVisible().catch(() => false)) { await rail.click(); await page.waitForTimeout(300) }
  } finally { busy = was }
}
/** Shows the page where the conversation covers it: the Page tab on a phone, the rail's Conversation button again under 1120 */
async function pageSide(page) {
  const tab = page.getByRole('tab', { name: 'Page' })
  if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(300); return }
  // Side by side, both are on screen: nothing to do
  // A page with no conversation (Home, a dialog over it) has no .left: don't wait for one
  const left = await page.locator('.left').first().boundingBox({ timeout: 500 }).catch(() => null)
  const main = await page.locator('main').first().boundingBox({ timeout: 500 }).catch(() => null)
  if (left && main && left.x + left.width <= main.x + 1) return
  const rail = page.getByRole('button', { name: 'Conversation', exact: true })
  if (await rail.isVisible().catch(() => false)) { await rail.click(); await page.waitForTimeout(300) }
}
