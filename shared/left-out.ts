// The pages a capture left out, each with its reason and one next step (24 Dec, Decided overnight; the design's page-count words).
// Pages, never pictures: Home in Dark is Home.

const plural = (n: number, one: string) => n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's')

export type LeftOutCapture = { id: string; name: string; path: string; status: string; error?: string; why?: 'signin' | 'address' | 'opens' | 'error' | 'blank' | 'link'; detail?: string; from?: string; /** Opened with the person's sign-in */ member?: boolean; /** server/review.ts knownAs */ known?: string }
export type LeftOut = { total: number; done: number; signin: number; /** "I captured 3 of your 8 pages. 4 of the others need a sign-in." */ first: string; /** One paragraph for the pages with something wrong */ then?: string
  /** What the person's own agent needs to fix them */ request?: string; /** The captures to try again */ retry: string[] }

/** The pages of a capture, each once: done when it was captured in any mode */
export function pagesIn<C extends LeftOutCapture>(captures: C[]) {
  const pages = new Map<string, C>()
  for (const c of captures) { const was = pages.get(c.path); if (!was || (was.status !== 'done' && c.status === 'done')) pages.set(c.path, c) }
  return [...pages.values()]
}
/** "/blog/:slug" as its file is named: "/blog/[slug]" */
export const addressName = (path: string) => path.replace(/:([\w-]+)/g, '[$1]').replace(/\*/g, '[...]')

/** What a capture's steps say it skipped: the limit it stopped at, and whether any page was */
export function skippedIn(steps: { text: string }[]) {
  const limit = steps.map(step => /^Stopped at (\d+) linked pages$/.exec(step.text)?.[1]).find(Boolean)
  return { limit: limit ? Number(limit) : undefined, any: steps.some(step => /^(Stopped at \d+ linked|Didn’t open )/.test(step.text)) }
}

export function leftOut(captures: LeftOutCapture[], agent: string, limit?: number): LeftOut | undefined {
  const pages = pagesIn(captures), done = pages.filter(c => c.status === 'done').length, out = pages.filter(c => c.status === 'failed' && c.error !== 'Stopped')
  if (!out.length && !limit) return undefined
  const of = (...why: (string | undefined)[]) => out.filter(c => why.includes(c.why))
  const signin = of('signin'), errors = of('error', 'link'), blank = of('blank'), opens = of('opens'), address = of('address'), other = of(undefined)
  const slow = other.filter(c => c.error === 'Still loading after 30s'), rest = other.filter(c => !slow.includes(c))
  const first = ['I captured ' + (out.length ? done + ' of your ' : '') + plural(pages.length, 'page') + '.']
  if (signin.length) first.push(signin.length + (signin.length < out.length ? ' of the others' : '') + (signin.length === 1 ? ' needs' : ' need') + ' a sign-in.')
  const then: string[] = [], them = (n: number) => ', so I left ' + (n === 1 ? 'it' : 'them') + ' out.'
  if (errors.length) then.push((errors.length === 1 ? errors[0].name + ' shows an error' : errors.length + ' show an error') + them(errors.length))
  if (blank.length) then.push((blank.length === 1 ? blank[0].name + ' is blank' : blank.length + ' are blank') + them(blank.length))
  // Right after the pages it is about: at the end it read as if the agent should find the addresses
  const broken = [...errors, ...blank]
  if (broken.length) then.push(agent + ' may be able to fix ' + (broken.length === 1 ? 'this' : 'these') + ' in your code. Copy the request, paste it there, then check again.')
  if (slow.length) then.push((slow.length === 1 ? slow[0].name + ' was' : slow.length + ' were') + ' still loading after 30 seconds' + them(slow.length))
  if (rest.length) then.push(rest.length === 1 ? rest[0].name + ' couldn’t be captured: ' + rest[0].error + '.' : rest.length + ' couldn’t be captured.')
  if (opens.length) then.push(opens.length === 1 ? opens[0].name + ' opens another page instead' + them(1) : opens.length + ' open another page instead' + them(opens.length))
  if (address.length) then.push(address.length === 1 ? addressName(address[0].path) + ' needs a real address. Use Add screen to add one.' : address.length + ' need a real address, like ' + addressName(address[0].path) + '. Use Add screen to add one.')
  if (limit) then.push('I stopped at ' + limit + ' linked pages. Use Add screen for any other.')
  return { total: pages.length, done, signin: signin.length, first: first.join(' '), ...(then.length ? { then: then.join(' ') } : {}), ...(broken.length ? { request: requestFor(broken) } : {}), retry: (broken.length ? broken : [...slow, ...rest]).map(c => c.id) }
}

/** An app's error can repeat a key or a database address with its password: neither goes in words made to be pasted */
export const withoutSecrets = (text: string) => text
  // A header's whole line: a cookie holds several, and a sign-in header its own word first
  .replace(/((?:set-)?cookie|(?:proxy-)?authorization)(\\*["']?\s*[=:]\s*).+/gi, '$1$2…')
  .replace(/(\w+:\/\/)\S+@/g, '$1…@').replace(/(\w+:\/\/)[^\s/:@]+:(?!\d+(?:[/\s?#]|$))\S+/g, '$1…')
  .replace(/\b(bearer|basic)\s+[\w+/=.~-]{6,}/gi, '$1 …')
  // In an address, and last, after the word alone ("token abc123"): a value has a digit in it
  .replace(/([?&][\w.-]*(?:key|token|secret|password|sig|signature|auth|session|code)=)[^&\s"'<>]+/gi, '$1…')
  .replace(/((?:pass(?:word|wd|phrase)?|pwd|secret|token|credentials?|(?:api|access|private|secret|signing|encryption)[-_ ]?key)\\*["']?\s*[=:]\s*)(?!(["']?)(?:undefined|null|empty|missing|required|invalid)\2(?:[,;]?(?:\s|$)|[)}\]]))(?:\\+"[^"]*"|\\+'[^']*'|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:(?:token|secret|password|key)\s+)?\S+)/gi, '$1…')
  .replace(/\b(token|secret|password|key)(\s+["'`]?)(?=[^\s"'`<>]*\d)[^\s"'`<>]{6,}/gi, '$1$2…')
  .replace(/\b(?:sk|pk|rk|gh[pousr]|github_pat|glpat|whsec|npm|xox[abeprs]|AKIA|ASIA|AIza|eyJ)[-_\w.*]{6,}/g, '…')
  .replace(/[\w+/=-]{32,}/g, word => /\d/.test(word) && /[a-z]/i.test(word) ? '…' : word)

/** The request for the person's own agent. It names each page, what the app said and its file, and never asks for a check to be
 *  switched off: a page that needs a sign-in is not in it */
function requestFor(pages: LeftOutCapture[]) {
  const shown = pages.slice(0, 8), one = pages.length === 1
  const lines = shown.map(c => '- ' + addressName(c.known ?? c.path) + (c.from ? ' (' + c.from + ')' : '') + ': ' + (c.why === 'blank' ? 'it opens, but nothing shows' : c.member ? 'it shows an error once you’re signed in' : withoutSecrets(c.detail ?? c.error ?? '')))
  return (one ? 'A page in this app doesn’t open properly on the dev server:' : 'These pages in this app don’t open properly on the dev server:') + '\n' + lines.join('\n') + (pages.length > shown.length ? '\n- and ' + (pages.length - shown.length) + ' more' : '')
    + '\n\nFind the cause and fix it in the code. Keep what ' + (one ? 'the page shows and does' : 'each page shows and does') + '. Don’t hide the error, and don’t turn off or weaken the sign-in or any other check.'
    + '\nIf the cause is a setting this computer doesn’t have, like a key or a database address, don’t make one up. Tell me its name and where to add it.'
    + '\nWhen you’re done, open ' + (one ? 'the page' : 'each page') + ' again, check that it loads, and tell me what was wrong.'
}

/** Why a component has no picture, from what the capture and the code say; true: "Not found on your screens", said only where
 *  Declar would have known it (24 Dec, Decided overnight) */
export function noPicture(name: string, usage: { count: number; closed?: boolean; unsure?: boolean } | undefined, code?: { importedIn: number; uses?: number }) {
  if (usage?.closed && !usage.count && /dialog|modal|sheet|drawer|menu|popover|tooltip|hover-?card|select|command|combobox|toast|popup|lightbox/i.test(name)) return 'Only shows when it’s opened'
  if (!usage?.count && code && !code.importedIn && !code.uses) return 'No page uses this yet'
  return usage?.count || usage?.closed || usage?.unsure ? 'No picture yet' : true
}

/** What a sign-in brought, for the conversation that said how many pages waited for one */
export function afterSignIn(captures: LeftOutCapture[], steps: { text: string }[]) {
  const left = leftOut(captures, ''), pages = pagesIn(captures), done = pages.filter(c => c.status === 'done').length
  const now = left ? 'I have ' + done + ' of your ' + plural(pages.length, 'page') + ' now.' : 'I have ' + (skippedIn(steps).any ? '' : 'all ') + plural(done, 'page') + ' now.'
  return (captures.some(c => c.member && c.status === 'done') ? 'You signed in, so I could open more pages. ' : '') + now + (left?.signin ? ' ' + plural(left.signin, 'page') + ' still ' + (left.signin === 1 ? 'needs' : 'need') + ' a sign-in.' : '')
}
