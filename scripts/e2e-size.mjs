// The stress pass (E2E_SIZE=WxH): every page an end-to-end script opens starts at that size, and a journey that types to
// Declar opens the conversation first where the window folds it (the rail's Conversation button under 1120, the
// Conversation tab on a phone). Without E2E_SIZE nothing changes.
export const size = process.env.E2E_SIZE ? Object.fromEntries(process.env.E2E_SIZE.split('x').map((v, i) => [i ? 'height' : 'width', Number(v)])) : undefined

/** The browser, with each new page opened at E2E_SIZE from the start */
export function sized(browser) {
  if (!size) return browser
  const open = browser.newPage.bind(browser)
  browser.newPage = (options = {}) => open({ ...options, viewport: size })
  return browser
}

/** Shows the conversation when the window folds it; a no-op where it is already on screen */
export async function conversation(page) {
  if (await page.getByLabel('Message Declar').or(page.getByLabel('Ask a follow-up')).first().isVisible().catch(() => false)) return
  const tab = page.getByRole('tab', { name: 'Conversation' })
  if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(300); return }
  const rail = page.getByRole('button', { name: 'Conversation', exact: true })
  if (await rail.isVisible().catch(() => false)) { await rail.click(); await page.waitForTimeout(300) }
}
