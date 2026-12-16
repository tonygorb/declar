// The stress pass (E2E_SIZE=WxH): every page an end-to-end script opens starts at that size, and a journey that types to
// Declar opens the conversation first where the window folds it (the rail's Conversation button under 1120, the
// Conversation tab on a phone). Without E2E_SIZE nothing changes.
export const size = process.env.E2E_SIZE ? Object.fromEntries(process.env.E2E_SIZE.split('x').map((v, i) => [i ? 'height' : 'width', Number(v)])) : undefined

/** The browser, with each new page opened at E2E_SIZE from the start */
export function sized(browser) {
  if (!size) return browser
  const open = browser.newPage.bind(browser)
  browser.newPage = async (options = {}) => {
    const page = await open({ ...options, viewport: size })
    // Typing to Declar opens the folded conversation first, wherever a script types to it
    const byLabel = page.getByLabel.bind(page)
    page.getByLabel = (label, opts) => {
      const found = byLabel(label, opts)
      if (label !== 'Message Declar' && label !== 'Ask a follow-up') return found
      for (const name of ['fill', 'press', 'click', 'type', 'pressSequentially', 'focus']) {
        const act = found[name].bind(found)
        found[name] = async (...args) => { await conversation(page); return act(...args) }
      }
      return found
    }
    return page
  }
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
