import type { Change } from '../shared/system.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-references-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
// The scripted agent (tests/fixtures): no model, but the real composer, MCP server and store
process.env.PATH = join(import.meta.dirname, 'fixtures', 'bin') + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const library = await import('../server/library.ts')
const { compose } = await import('../server/composer.ts')
const { extractFacts, openFont, publicUrl, readSheets, sheetLimits, stylesheetHrefs } = await import('../server/references.ts')

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  git(path, 'init', '-b', 'main')
  return store.getRepo(path)
}
after(() => rmSync(root, { recursive: true, force: true }))

test('what a page writes out is read as colors, fonts, radii and custom properties', () => {
  const html = '<title> Example  Home </title><meta name="theme-color" content="#101010"><link rel="stylesheet" href="/a.css"><style>:root{--bg:#0b0b0b;--accent:#4f46e5;--gap:8px} body{background:#0B0B0B;font-family:"Inter",system-ui} .b{border-radius:12px;color:#fff}</style><div style="color:rgb(79,70,229)">x</div>'
  const sheet = '.c{background:#fff;border-radius:12px;font-family:Inter,sans-serif} .d{border-radius:4px;color:rgba(0,0,0,.5)}'
  const facts = extractFacts('https://example.com/', html, [sheet])
  assert.equal(facts.title, 'Example Home')
  assert.equal(facts.themeColor, '#101010')
  assert.deepEqual(facts.variables, { '--bg': '#0b0b0b', '--accent': '#4f46e5' })
  assert.equal(facts.colors.find(c => c.hex === '#0b0b0b')?.uses, 2)
  assert.equal(facts.colors.find(c => c.hex === '#4f46e5')?.uses, 1, 'an inline style is not a source')
  assert.equal(facts.colors.find(c => c.hex === '#0b0b0b')?.source, '--bg')
  assert.ok(!facts.colors.some(c => c.hex === '#000000'), 'a translucent color is not a palette color')
  assert.deepEqual(facts.fonts, [{ name: 'Inter', uses: 2, role: 'body', generic: 'sans-serif', source: 'body' }])
  assert.deepEqual(facts.radii[0], { value: '12px', uses: 2 })
})

test('only the site\'s own chrome and variables are sources: no customer cards, logos or illustrations; its own font is marked', () => {
  const sheet = `@font-face{font-family:"areal";src:url(/fonts/areal.woff2)} @font-face{font-family:Inter;src:url(https://fonts.gstatic.com/s/inter.woff2)}
    :root{--color-accent:#7170ff} .customer-card{background:#0052ff} .story .tile{color:#1c85e8} svg path{fill:#ed2024} .logo{color:#123123}
    button{background:var(--color-accent);color:rgb(255,255,255)} .nav a{color:#9c9da1} .hero-blob{background:#abcdef} body{font-family:areal,Inter}`
  const facts = extractFacts('https://example.com/', '', [sheet])
  const hexes = facts.colors.map(c => c.hex)
  for (const other of ['#0052ff', '#1c85e8', '#ed2024', '#123123', '#abcdef']) assert.ok(!hexes.includes(other), other + ' is not the site\'s own')
  assert.deepEqual(facts.colors.find(c => c.hex === '#7170ff'), { hex: '#7170ff', uses: 2, source: '--color-accent' })
  assert.equal(facts.colors.find(c => c.hex === '#ffffff')?.source, 'button')
  assert.equal(facts.colors.find(c => c.hex === '#9c9da1')?.source, '.nav a')
  assert.equal(facts.fonts.find(f => f.name === 'areal')?.own, true)
  assert.equal(facts.fonts.find(f => f.name === 'Inter')?.own, undefined)
})

test('a page\'s shadows are read as the references\' elevation', () => {
  const facts = extractFacts('https://example.com/', '<style>.a{box-shadow:0 1px 2px rgba(0,0,0,.1)} .b{box-shadow: 0 1px 2px rgba(0,0,0,.1)} .c{box-shadow:none} .d{box-shadow:var(--x)}</style>', ['.e{box-shadow:0 8px 24px rgba(0,0,0,.2) !important}'])
  assert.deepEqual(facts.shadows, [{ value: '0 1px 2px rgba(0,0,0,.1)', uses: 2 }, { value: '0 8px 24px rgba(0,0,0,.2)', uses: 1 }])
  assert.deepEqual(extractFacts('https://example.com/', '<style>.a{color:#fff}</style>', []).shadows, [])
})

test('Declar reads public web pages only', async () => {
  for (const bad of ['http://127.0.0.1/x', 'http://localhost:3000', 'https://10.0.0.5', 'http://169.254.169.254/latest', 'http://[::1]/', 'file:///etc/passwd', 'https://user:pw@example.com', 'ftp://example.com'])
    await assert.rejects(() => publicUrl(bad), /public|http|sign-in/i, bad)
  assert.equal((await publicUrl('8.8.8.8')).hostname, '8.8.8.8')
})

const image = { kind: 'image' as const, name: 'settings-dark.png', width: 1440, height: 900, palette: [{ hex: '#0d0d0d', share: 0.7 }, { hex: '#f5f5f5', share: 0.2 }, { hex: '#4f46e5', share: 0.02 }] }
const run = async (target: ReturnType<typeof repo>, body: Record<string, unknown>) => {
  const events: { type: string; id?: string; text?: string }[] = []
  await compose(target, { provider: 'claude', useSystem: true, context: [], ...body }, event => events.push(event as never), new AbortController().signal)
  return events
}

test('a references run drafts one system as one pending change in a repo with no system file', async () => {
  const target = repo('draft')
  const events = await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  assert.ok(!events.some(event => event.type === 'error'), JSON.stringify(events.filter(event => event.type === 'error')))
  const workspace = store.workspace(target)
  assert.equal(workspace.initialized, false)
  assert.equal(workspace.proposals.length, 1)
  const [draft] = workspace.proposals
  assert.equal(draft.origin?.kind, 'references')
  assert.deepEqual(draft.changes.find(change => change.kind === 'modes')?.value, ['Light', 'Dark'])
  const thread = store.threads(target)[0]
  assert.equal(thread.kind, 'references')
  assert.equal(thread.messages.at(-1)?.next?.map(item => item.label).join(), 'Apply,Redo colors,Redo type')
  assert.equal(events.filter(event => event.type === 'activity').map(event => event.text)[0], 'Looked at settings-dark.png')
  assert.ok(!JSON.stringify(thread).includes('data:image'), 'the picture itself is not kept')
})

// D066: a follow-up revises the same pending draft; it never makes a second change
test('a follow-up revises the same draft, and applying writes the system and says so in the conversation', async () => {
  const target = repo('redo')
  await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  const first = store.workspace(target).proposals[0]
  const thread = store.threads(target)[0]
  await run(target, { text: 'Redo the colors.', thread: thread.id })
  const proposals = store.workspace(target).proposals
  assert.equal(proposals.length, 1, 'still one change')
  const latest = proposals[0]
  assert.equal(latest.id, first.id)
  assert.equal(latest.status, 'pending')
  assert.ok(latest.revised)
  assert.equal(store.threads(target)[0].messages.filter(message => message.next).length, 1, 'only the latest draft keeps its next steps')
  assert.equal(store.threads(target)[0].messages.at(-1)?.next?.map(item => item.label).join(), 'Apply,Undo revision')
  const applied = store.decideProposal(target, latest.id, 'apply')
  library.afterApply(target, latest.id, 'Apply')
  assert.equal(applied.initialized, true)
  assert.deepEqual(applied.system.modes, ['Light', 'Dark'])
  const messages = store.threads(target)[0].messages
  assert.equal(messages.at(-2)?.text, 'Apply')
  assert.match(messages.at(-1)!.text, /^Applied\. redo has its first version: \d+ tokens in Light and Dark/)
})

// The reply names the system as the sidebar does, not its folder (QA 16 Dec 22:23: my-system-16 vs my-system-161)
test('the applied reply names the system, not its folder, when the two differ', async () => {
  const target = repo('folder-name')
  await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  const proposal = store.workspace(target).proposals[0]
  store.decideProposal(target, proposal.id, 'apply')
  store.saveSettings(target, { name: 'Brand Kit' })
  library.afterApply(target, proposal.id, 'Apply')
  assert.match(store.threads(target)[0].messages.at(-1)!.text, /^Applied\. Brand Kit has its first version: /)
})

test('without references, an uninitialized repo still needs a system before an agent runs', async () => {
  const target = repo('none')
  await assert.rejects(() => run(target, { text: 'Hello' }), /Create a design system/)
})

test('a draft that uses a site’s own font is named in the reply; an open font is not', async () => {
  const { ownFontsIn, referenceInstructions } = await import('../server/composer.ts')
  const facts = [{ url: 'https://www.are.na/about', fonts: [{ name: 'areal', uses: 3, own: true }, { name: 'Inter', uses: 1 }] }]
  const token = (type: string, value: unknown) => ({ kind: 'token', id: 'font.ui', value: { type, value, description: '' } })
  assert.deepEqual(ownFontsIn([token('fontFamily', ['areal', 'sans-serif'])], facts), [{ font: 'areal', host: 'are.na' }])
  assert.deepEqual(ownFontsIn([token('typography', { fontFamily: 'Areal', fontSize: { value: 16, unit: 'px' } })], facts), [{ font: 'Areal', host: 'are.na' }])
  assert.deepEqual(ownFontsIn([token('fontFamily', 'Inter')], facts), [])
  // The agent is told to record each value's source and to leave a site's own font out
  assert.match(referenceInstructions, /"<host> · <source> · <day>"/)
  assert.match(referenceInstructions, /A font marked own is the site’s own font/)
  assert.match(referenceInstructions, /still draft it as the site sets it/)
})

test('a hostile page can’t make reading it slow: unclosed tags, comments and braces are read in one pass', () => {
  const started = Date.now()
  extractFacts('https://example.com/', '<style>'.repeat(200000) + '<title>'.repeat(200000), ['/*'.repeat(500000), 'a'.repeat(3_000_000), '@font-face'.repeat(200000),
    '.x{' + '-'.repeat(1_000_000) + '}', '.y{--font' + '-'.repeat(1_000_000) + '}', '.z{font:1px' + ' '.repeat(1_000_000) + '!}', '.w{font-family:a' + ' '.repeat(1_000_000) + 'b}', '.v{font:' + '1'.repeat(1_000_000) + '}'])
  assert.ok(Date.now() - started < 2000, 'took ' + (Date.now() - started) + ' ms')
})

// A page shaped like linear.app on 13 Dec (made up here, none of Linear's CSS): 51 linked sheets, 102 color variables in the 39th,
// the accent referenced only twice. Reading the first 3 sheets, or keeping the first 40 variables, missed it (b1-rerun-02fd62c)
test('a site with many stylesheets: every sheet is read, and a rarely used color variable is still among its variables', async () => {
  const html = '<html><head><title>Made up</title>' + Array.from({ length: 51 }, (_, i) => `<link rel="stylesheet" href="/s/${i + 1}.css">`).join('') + '</head></html>'
  const sheet = (n: number) => n !== 39 ? `.c${n}{display:block}` : '[data-theme=dark]{' + Array.from({ length: 100 }, (_, i) => `--color-step-${i}:#${(0x101010 + i * 0x10101).toString(16).slice(-6)};`).join('') + '--color-accent:#7170ff;--color-brand-bg:#5e6ad2;--mask:#0003}' +
    Array.from({ length: 40 }, (_, i) => `.u${i}{color:var(--color-step-${i % 100});border-color:var(--color-brand-bg)}`).join('') + '.a{color:var(--color-accent)}.b{fill:var(--color-accent)}'
  const hrefs = stylesheetHrefs(html)
  assert.equal(hrefs.length, 51)
  const asked: string[] = []
  const sheets = await readSheets(hrefs, async href => { asked.push(href); return sheet(Number(/(\d+)\.css/.exec(href)![1])) }, new AbortController().signal)
  assert.equal(asked.length, 51, 'every linked sheet is read')
  const facts = extractFacts('https://example.test/', html, sheets)
  assert.equal(facts.variables['--color-accent'], '#7170ff')
  assert.equal(facts.variables['--color-brand-bg'], '#5e6ad2')
  assert.equal(Object.keys(facts.variables).length, 103)
  // #rgba is a color with each digit doubled
  assert.ok(facts.colors.every(color => /^#[0-9a-f]{6}$/.test(color.hex)), facts.colors.map(color => color.hex).join())
  // Limits: a page can't make Declar read without end
  const many = await readSheets(Array.from({ length: 200 }, (_, i) => String(i)), async () => 'x'.repeat(100_000), new AbortController().signal)
  assert.equal(many.length, sheetLimits.total / 100_000)
  assert.ok(sheetLimits.count <= 80 && sheetLimits.each <= 1_000_000)
})

test('a references draft stores a value the same in every mode once, and each value with its source', async () => {
  const { tidyDraft, referenceLine } = await import('../shared/system.ts')
  const color = (hex: string) => ({ colorSpace: 'srgb', components: [0, 0, 0], hex })
  const changes = tidyDraft([
    { kind: 'token', id: 'color.gray.0', value: { type: 'color', value: color('#ffffff'), modes: { Dark: color('#ffffff') }, description: 'vercel.com · --gray-0 · 2026-12-13' } },
    { kind: 'token', id: 'surface.page', value: { type: 'color', value: '{color.gray.0}', modes: { Dark: '{color.gray.950}' }, description: 'www.are.na/about · body · 2026-12-13' } },
    { kind: 'token', id: 'spacing.4', value: { type: 'dimension', value: { value: 16, unit: 'px' }, description: 'Declar default' } },
    { kind: 'token', id: 'color.red', value: { type: 'color', value: color('#ff0000'), description: 'coinbase.com · --blue · 2026-12-13' } }
  ] as never, ['vercel.com', 'www.are.na/about'])
  const [gray, page, space, red] = changes.map(change => (change as { value: Record<string, unknown> }).value)
  assert.equal(gray.modes, undefined, 'one value, All modes')
  assert.deepEqual(page.modes, { Dark: '{color.gray.950}' }, 'a value that differs keeps its mode')
  assert.equal(referenceLine(gray as never), 'From vercel.com')
  assert.deepEqual((gray.extensions as Record<string, unknown>)['org.declar.reference'], { from: 'vercel.com', source: '--gray-0', read: '2026-12-13' })
  assert.equal(referenceLine(page as never), 'From www.are.na/about')
  assert.equal(referenceLine(space as never), 'No reference had one · Declar’s default')
  // A reference the draft wasn't given is never named as a source
  assert.equal(referenceLine(red as never), undefined)
})

// b1-recheck-96dfbe0: "I made a mistake in surface.sunken. Fixing it and resending.From are.na: …" A failed call's retry note
// is the agent's working, not its answer
test('a retry note after a failed call never reaches the reply', async () => {
  const target = repo('retry')
  process.env.FAKE_CLAUDE_RETRY = '1'
  try { await run(target, { text: 'Start from settings-dark.png.', references: [image] }) } finally { delete process.env.FAKE_CLAUDE_RETRY }
  const reply = store.threads(target)[0].messages.at(-1)!.text
  assert.doesNotMatch(reply, /mistake|resending/)
  assert.match(reply, /^A draft, shown on the right as one change\./)
  assert.equal(store.workspace(target).proposals.length, 1)
})

// b1-recheck-96dfbe0: "Inter Variable" was called a private font. Open families come from google/fonts (shared/open-fonts.json)
test('a self-hosted open font is the open family, not the site’s own; a private one stays the site’s own', () => {
  assert.equal(openFont('Inter Variable'), 'Inter')
  assert.equal(openFont('Inter Tight'), 'Inter Tight')
  assert.equal(openFont('Playfair Display'), 'Playfair Display')
  assert.equal(openFont('areal'), undefined)
  const facts = extractFacts('https://linear.example/', '<style>@font-face{font-family:"Inter Variable";src:url(/fonts/inter.woff2)} @font-face{font-family:"areal";src:url(/a.woff2)} body{font-family:"Inter Variable",sans-serif} h1{font-family:areal}</style>', [])
  assert.deepEqual(facts.fonts.map(font => [font.name, !!font.own]), [['Inter', false], ['areal', true]])
})

// b1-recheck-96dfbe0 item 4 and b1-redo-return item 3: each mode's value names where it came from, worked out again on every
// revision from what Declar read (in that mode's theme first), never left over from an earlier take
test('a draft value’s source is found per mode, with the theme, and follows a revision', async () => {
  const { tidyDraft, referenceLine, referenceKey, hexColor } = await import('../shared/system.ts')
  const facts: import('../shared/system.ts').ReferenceColors[] = [
    { url: 'https://www.are.na/', read: '2026-12-13', colors: [{ hex: '#f5f1f0', source: '--colors-gray0' }, { hex: '#98dc89', source: '--colors-green' }], variables: {} },
    { url: 'https://linear.app/', read: '2026-12-13', colors: [], variables: { '--color-bg-primary': '#08090a', '--color-bg-light': '#08090a' }, themes: { '--color-bg-primary': 'dark' } }
  ]
  const token = (light: string, dark: string, description: string) => ({ kind: 'token' as const, id: 'surface.canvas', value: { type: 'color' as const, value: hexColor(light), modes: { Dark: hexColor(dark) }, description } })
  const [canvas] = tidyDraft([token('#f5f1f0', '#08090a', 'are.na · --colors-gray0 · 2026-12-13')], ['are.na', 'linear.app'], facts)
  const source = (canvas.value as { extensions: Record<string, any> }).extensions[referenceKey]
  assert.deepEqual(source, { from: 'are.na', source: '--colors-gray0', read: '2026-12-13', modes: { Dark: { from: 'linear.app', source: '--color-bg-primary', read: '2026-12-13', theme: 'dark' } } })
  assert.equal(referenceLine(canvas.value as never), 'From are.na · Dark from linear.app')
  // A revision whose Dark value is Are.na's green: the source moves with it, the stale description doesn't decide
  const [revised] = tidyDraft([token('#f5f1f0', '#98dc89', 'linear.app · --color-bg-primary · 2026-12-13')], ['are.na', 'linear.app'], facts)
  assert.equal(referenceLine(revised.value as never), 'From are.na')
  // A value no reference has is Declar's default
  const [own] = tidyDraft([token('#123456', '#08090a', '')], ['are.na', 'linear.app'], facts)
  assert.equal(referenceLine(own.value as never), 'No reference had one · Declar’s default · Dark from linear.app')
})

test('a variable declared for a theme keeps the theme', () => {
  const facts = extractFacts('https://example.com/', '<style>:root{--bg:#ffffff} [data-theme=dark]{--bg-dark:#08090a} body{background:var(--bg);color:var(--bg-dark)}</style>', [])
  assert.deepEqual(facts.themes, { '--bg-dark': 'dark' })
  assert.equal(facts.colors.find(item => item.hex === '#08090a')?.theme, 'dark')
})

// b1-redo-return-96dfbe0: a revision that collapses distinct colors is sent back to the agent before anyone sees it
test('a revision that merges colors the person didn’t ask to merge is never shown', async () => {
  const target = repo('guard')
  await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  const first = store.workspace(target).proposals[0]
  const thread = store.threads(target)[0]
  process.env.FAKE_CLAUDE_COLLAPSE = '1'
  let events: Awaited<ReturnType<typeof run>> = []
  try { events = await run(target, { text: 'Less like the screenshot, keep everything else.', thread: thread.id }) } finally { delete process.env.FAKE_CLAUDE_COLLAPSE }
  const [draft] = store.workspace(target).proposals
  assert.equal(store.workspace(target).proposals.length, 1)
  assert.equal(draft.revised, undefined, 'the draft is as it was')
  assert.deepEqual(draft.changes, first.changes)
  assert.match(events.filter(event => event.type === 'error').map(event => event.text).join(' '), /ink\.primary, ink\.muted are all #[0-9a-f]{6} in Light now; before they were 2 different values\. Keep them distinct/)
})

// build questions, "Revision contrast line and scope": "less <reference>" when nothing came from it changes nothing
test('less of a reference the draft has nothing from: Declar says so and the agent isn’t asked', async () => {
  const target = repo('nothing-from')
  await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  const [draft] = store.workspace(target).proposals
  store.updateProposal(target, draft.id, item => ({ ...item, changes: item.changes.map(change => change.kind === 'token' && change.value ? { ...change, value: { ...(change.value as object), extensions: undefined } as typeof change.value } : change) }))
  const before = store.workspace(target).proposals[0].changes
  const thread = store.threads(target)[0]
  await run(target, { text: 'Less settings-dark', thread: thread.id })
  const messages = store.threads(target)[0].messages
  assert.equal(messages.at(-1)!.text, 'Nothing in the draft comes from Settings-dark.')
  assert.deepEqual(messages.at(-1)!.next?.map(step => step.label), ['Apply', 'Redo colors', 'Redo type'])
  assert.deepEqual(store.workspace(target).proposals[0].changes, before)
})

// usability redo-guard-ca6d3cb: "Are.na" was split at its dot, so the exact request was refused every time
test('the exact redo: less Linear, the warm Are.na feel, keep everything else', async () => {
  const target = repo('dotted')
  await run(target, { text: 'Start from settings-dark.png.', references: [image] })
  const [draft] = store.workspace(target).proposals
  const thread = store.threads(target)[0]
  // The draft as two link references would leave it: its colors from Are.na in Light and Linear in Dark
  store.saveThread(target, { ...thread, references: [...(thread.references ?? []), { kind: 'link', url: 'https://www.are.na/' }, { kind: 'link', url: 'https://linear.app/' }] })
  const credit = (muted: boolean) => store.updateProposal(target, draft.id, item => ({ ...item, changes: item.changes.map(change => change.kind === 'token' && change.value && (change.value as { type: string }).type === 'color'
    ? { ...change, value: { ...(change.value as object), extensions: { 'org.declar.reference': muted && change.id === 'ink.muted' ? { from: null } : { from: 'www.are.na', modes: { Dark: { from: 'linear.app' } } } } } } as unknown as Change : change) }))
  credit(false)
  const request = 'Less Linear please. I like the warm Are.na feel more. Keep everything else.'
  process.env.FAKE_CLAUDE_TELLS = '1'
  try { await run(target, { text: request, thread: thread.id }) } finally { delete process.env.FAKE_CLAUDE_TELLS }
  assert.ok(store.workspace(target).proposals[0].revised, 'the revision goes through')
  const said = store.threads(target)[0].messages.at(-1)!.text
  assert.doesNotMatch(said, /Are only|rejected|error|rephrase|wouldn’t let/i)
  assert.match(said, /the colors and fonts each one uses\. Light and Dark are both drafted\./)
  // A try that changes a value from neither (ink.muted's own Dark is from Linear here, so make it move a radius instead) is refused,
  // and Declar's own line replaces the agent's account
  credit(true)
  const before = store.workspace(target).proposals[0].changes
  process.env.FAKE_CLAUDE_COLLAPSE = '1'
  try { await run(target, { text: request, thread: thread.id }) } finally { delete process.env.FAKE_CLAUDE_COLLAPSE }
  assert.deepEqual(store.workspace(target).proposals[0].changes, before)
  const last = store.threads(target)[0].messages.at(-1)!
  assert.equal(last.text, 'The draft is unchanged. I couldn’t do that without also changing ink.muted, which you asked to keep.')
  assert.deepEqual(last.next?.map(step => step.label), ['Apply', 'Redo colors', 'Redo type'])
})

// 16 Dec: studio.example's draft came back in a font the site doesn't use. Its fonts are set through custom properties
// (font-family:var(--font-display) 30 times; "Season Mix" once, in --font-display), so each family is read through them, with
// the role and the generic fallback the site gives it. @font-face rules declare fonts; they are not uses.
test('a site’s fonts are read through its custom properties, with their role and generic family', () => {
  const css = `@font-face{font-family:Season Mix;src:url(/fonts/SeasonMix-Regular.woff2)format("woff2")} @font-face{font-family:Season Sans;src:url(/fonts/SeasonSans-Regular.woff2)}
    @font-face{font-family:Season Sans;src:url(/fonts/SeasonSans-Medium.woff2)} @font-face{font-family:IBM Plex Mono;src:url(/_astro/ibm-plex-mono.woff2)}
    :root{--font-body:"Season Sans", ui-sans-serif, system-ui, sans-serif;--font-display:"Season Mix", Georgia, "Times New Roman", serif;--font-mono:"IBM Plex Mono", ui-monospace, monospace;--font-size-lg:18px}
    body{font-family:var(--font-body)} h1{font-family:var(--font-display)} .hero h2{font-family:var(--font-display)} .tag{font:500 12px/16px var(--font-mono)}
    .katex{font-family:KaTeX_Main,serif} .icon:before{font-family:Material Symbols Outlined} .a{font-family:-apple-system,sans-serif} .b{font-family:inherit}`
  const facts = extractFacts('https://studio.example/', '', [css])
  assert.deepEqual(facts.fonts, [
    { name: 'Season Mix', uses: 2, own: true, role: 'display', generic: 'serif', source: '--font-display' },
    { name: 'Season Sans', uses: 1, own: true, role: 'body', generic: 'sans-serif', source: '--font-body' },
    { name: 'IBM Plex Mono', uses: 1, role: 'mono', generic: 'monospace', source: '--font-mono' },
    { name: 'system-ui', uses: 1, generic: 'sans-serif', source: '.a' }
  ])
})

test('every family a Google Fonts link names is read; Adobe Fonts are licensed, a computer’s own fonts are not the site’s', () => {
  const html = '<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz@0,8..60&amp;family=DM+Sans:wght@400&amp;display=swap" rel="stylesheet">'
  const css = '@font-face{font-family:"proxima-nova";src:url(https://use.typekit.net/af/x.woff2)} @font-face{font-family:"source-code-pro";src:url(https://use.typekit.net/af/y.woff2)} body{font-family:proxima-nova,sans-serif} code{font-family:source-code-pro,monospace} .x{font-family:Avenir,Helvetica,sans-serif} .y{font-family:SourceCodePro} .z{font-family:polySans}'
  const fonts = Object.fromEntries(extractFacts('https://example.com/', html, [css]).fonts.map(font => [font.name, !!font.own]))
  assert.deepEqual(fonts, { 'proxima-nova': true, 'Source Code Pro': false, Avenir: false, polySans: true, 'Source Serif 4': false })
  const both = extractFacts('https://example.com/', html, []).fonts.map(font => font.name)
  assert.deepEqual(both, ['Source Serif 4', 'DM Sans'])
})

test('the own-font line names each site’s fonts in one sentence, as sc-references-own-font draws it', async () => {
  const { ownFontLine } = await import('../server/composer.ts')
  assert.equal(ownFontLine([{ font: 'OpenAI Sans', host: 'openai.com' }]), 'OpenAI Sans is openai.com’s own font, so you can’t use it in your app. Ask me to use an open font instead.')
  assert.equal(ownFontLine([{ font: 'Season Mix', host: 'studio.example' }, { font: 'Season Sans', host: 'studio.example' }]), 'Season Mix and Season Sans are studio.example’s own fonts, so you can’t use them in your app. Ask me to use an open font instead.')
})

test('a hostile box-shadow can’t make reading a page slow: a long run of spaces before a stray !, or many unclosed ones, is read in one pass', () => {
  const started = Date.now()
  extractFacts('https://example.com/', '', ['.s{box-shadow:0' + ' '.repeat(200_000) + '!}', '.t{box-shadow:' + '0 '.repeat(200_000) + '!importan}', 'box-shadow:'.repeat(200_000), 'box-shadow' + ' '.repeat(1_000_000)])
  assert.ok(Date.now() - started < 1000, 'took ' + (Date.now() - started) + ' ms')
})

// Journey sims round 3 (Rae): vercel.com writes its pills as 2147483647px, which became a draft's control radius
test('a huge border-radius reads as one pill radius', () => {
  const facts = extractFacts('https://example.com', '<style>.a{border-radius:2147483647px}.b{border-radius:9999px}.c{border-radius:6px}</style>', [])
  assert.deepEqual(facts.radii, [{ value: '9999px', uses: 2 }, { value: '6px', uses: 1 }])
})

test('the revert of an import counts what it removes', async () => {
  const { touches } = await import('../shared/changes.ts')
  assert.equal(touches({ changes: [{ kind: 'modes', id: 'modes', value: null }, { kind: 'token', id: 'a', value: null }, { kind: 'token', id: 'b', value: null }] as Change[] }), '2 tokens removed')
})
