// The stress pass (E2E_SIZE=WxH): every page an end-to-end script opens at the usual 1440x900 (or with no size) starts at
// E2E_SIZE instead; a page a script opens at a size of its own keeps it. Where the window folds the conversation (the rail's
// Conversation button under 1120, the Conversation tab on a phone), a step on something in the conversation opens it first,
// and a step on the page closes it first (or picks the Page tab). Without E2E_SIZE nothing changes.
export const size = process.env.E2E_SIZE ? Object.fromEntries(process.env.E2E_SIZE.split('x').map((v, i) => [i ? 'height' : 'width', Number(v)])) : undefined

let busy = false
/** The pages opened at E2E_SIZE */
const resized = new WeakSet()
const inConversation = '.left, .d-thread, .d-comp'
const composer = page => page.locator('.d-comp textarea').first()
/** Brings the part of the window a locator's element is in to the front, before a step on it */
async function reveal(locator) {
  if (busy) return
  busy = true
  try {
    const page = locator.page()
    // From 1120 the conversation and the page are both on screen: nothing to bring to the front
    if ((page.viewportSize()?.width ?? 0) >= 1120) return
    // A page the script opened at a size of its own (a phone at 390) runs that size's own flow, as it does without E2E_SIZE
    if (!resized.has(page)) return
    // The first run (#/welcome, #/first) is one column at every width, with no conversation to fold: nothing to bring to the front
    if (/#\/(welcome|first)\b/.test(page.url())) return
    // Something not there yet may be about to appear on the page (the token panel after a click): give it a moment, then judge
    // its side. What doesn't come is taken to be in the folded conversation, which isn't drawn until it opens.
    let count = await locator.count().catch(() => 0)
    if (!count) { await locator.first().waitFor({ state: 'attached', timeout: 1500 }).catch(() => {}); count = await locator.count().catch(() => 0) }
    // Where the element is drawn: the first match the page shows, else the first one at all (the folded conversation draws nothing)
    const inside = count ? await locator.evaluateAll((all, s) => { const e = all.find(e => e.getBoundingClientRect().width) ?? all[0]; return !!e.closest(s) }, inConversation).catch(() => false) : true
    // A dialog or a menu floats over both sides: a step in it moves nothing
    if (count && await locator.first().evaluate(e => !!e.closest('.d-dialog, [role=dialog], .d-menu, .srcm')).catch(() => false)) return
    const open = await composer(page).isVisible().catch(() => false)
    if (process.env.E2E_SIZE_LOG) console.log('reveal', String(locator).slice(0, 90), { count, inside, open, ob: await page.locator('.ob').count() })
    if (inside && !open) await conversation(page)
    else if (!inside && open) await pageSide(page)
  } finally { busy = false }
}
let patched = false
function patch(page) {
  if (patched) return
  patched = true
  const proto = Object.getPrototypeOf(page.locator('body'))
  for (const name of ['click', 'fill', 'press', 'type', 'pressSequentially', 'check', 'hover', 'waitFor', 'innerText', 'allInnerTexts']) {
    const act = proto[name]
    proto[name] = async function (...args) { await reveal(this); return act.apply(this, args) }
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
    // Opened at E2E_SIZE, by the harness or by a script that reads E2E_SIZE itself (e2e-change)
    if (usual || !fixed && rest.viewport?.width === size.width && rest.viewport?.height === size.height) resized.add(page)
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
