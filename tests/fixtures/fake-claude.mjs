// A scripted agent for tests (no model, no network): speaks Claude Code's stream-json, and does what a good agent does for a
// "start from references" turn: reads the measured references it is given and calls Declar's real propose_change tool, over MCP,
// with one drafted system. So the harness (composer, MCP server, store) runs for real; only the drafting is recorded.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const args = process.argv.slice(2)
if (args[0] === 'mcp') { await (await import('./fake-mcp-config.mjs')).mcpConfig('claude', args); process.exit(0) }
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: !process.env.FAKE_CLAUDE_SIGNED_OUT, authMethod: 'test' })); process.exit(0) }
const out = message => console.log(JSON.stringify(message))
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const session = 'fake-' + Math.random().toString(16).slice(2)
out({ type: 'system', session_id: session })

const flag = name => args[args.indexOf(name) + 1]
const mcp = JSON.parse(flag('--mcp-config') || '{"mcpServers":{}}').mcpServers.declar
const facts = JSON.parse(/References \(data, measured by Declar\): (.*)/.exec(prompt)?.[1] || '[]')
const asks = /User asks: ([\s\S]*)$/.exec(prompt)?.[1]?.trim() || ''
if (mcp && !facts.length && (/focus/i.test(asks) || (process.env.FAKE_CLAUDE_CHOICE && /^(Dark only|Light and Dark)/.test(asks)))) { if (process.env.FAKE_CLAUDE_FAIL) { console.error('stopped'); process.exit(1) }
  // FAKE_CLAUDE_CHOICE: Declar asks back with a closing choice before drafting (sc-change-question)
  if (process.env.FAKE_CLAUDE_CHOICE && !/Dark only|Light and Dark/.test(asks)) { out({ type: 'result', is_error: false, result: 'In Light it reads 4.6 to 5.1 and passes. In Dark it reads 2.1 to 2.7, below 3. Fix it in Dark only, or in both?\n\nOptions: Dark only | Light and Dark', session_id: session }); process.exit(0) }
  await fixFocus(); process.exit(0) }
// Asked to change a Library system (sc-library-readonly): tries the change; Declar's tool says it's read-only
if (mcp && /^Make the accent /i.test(asks)) try {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  const input = { title: 'Make the accent green', rationale: 'Asked for.', changes: [{ kind: 'token', id: 'fgColor.accent', value: { type: 'color', value: { colorSpace: 'srgb', components: [0.102, 0.498, 0.2157], hex: '#1a7f37' } } }] }
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__declar__propose_change', input }] } })
  const result = await client.callTool({ name: 'propose_change', arguments: input })
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: !!result.isError, content: result.content[0].text }] } })
  await client.close()
  out({ type: 'result', is_error: false, result: result.isError ? 'Primer is read-only here, so I can’t change it. Duplicate it into your repo and ask again there: the accent is yours to change then.' : 'Drafted.', session_id: session })
  process.exit(0)
} catch (error) { out({ type: 'result', is_error: false, result: 'FAKE ERROR ' + error.message, session_id: session }); process.exit(0) }
// Component cleanup (D146): the first group, by purpose. Links that lead to different places are where it isn't sure
if (mcp && /^(Clean up my components|Next part)\.$/.test(asks)) {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  const call = async (name, input, id) => {
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__declar__' + name, input }] } })
    const result = await client.callTool({ name, arguments: input })
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!result.isError, content: result.content[0].text }] } })
    return result.isError ? undefined : JSON.parse(result.content[0].text)
  }
  const read = await call('read_repeated_parts', {}, 't1'), group = read?.groups.find(g => g.tag !== 'a') ?? read?.groups[0]
  if (group) {
    const link = group.tag === 'a', kinds = ['Sign in', 'Home'].map(says => ({ what: says + ' link', does: says === 'Home' ? 'Opens your home page' : 'Opens sign-in', places: group.where.filter(w => w.says.includes(says)).map(w => w.n) }))
    await call('make_component', { title: link ? 'Pill link' : 'Error message', name: link ? 'PillLink' : 'ErrorMessage', purpose: link ? 'Leads somewhere' : 'Says what went wrong', looks: [{ id: group.id }], sure: !link, ...(link ? { kinds } : {}) }, 't2')
  }
  await client.close()
  out({ type: 'result', is_error: false, result: read?.say ?? '', session_id: session })
  process.exit(0)
}
// Check's Make it readable (sc-check-readable-change): one value for the token, in the mode it fails, that reads everywhere
const readable = /^Make (\S+) readable: .* too low (?:on .*? )?in (\S+?),/.exec(asks)
if (mcp && readable) { await fixReadable(readable[1], readable[2]); process.exit(0) }
// A line for the open pull request's description (sc-publish-updated): "Say in the pull request: <line>"
const prLine = /^Say in the pull request: (.+?)\.?$/.exec(asks)
if (mcp && prLine) {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__declar__note_pull_request', input: { text: prLine[1] } }] } })
  const result = await client.callTool({ name: 'note_pull_request', arguments: { text: prLine[1] } })
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: !!result.isError, content: result.content[0].text }] } })
  const noted = JSON.parse(result.content[0].text)
  await client.close()
  out({ type: 'result', is_error: !!result.isError, result: result.isError ? result.content[0].text : 'Done. Publish adds that to pull request #' + noted.pullRequest + '’s description; the code doesn’t change.', session_id: session })
  process.exit(0)
}
const brief = (() => { try { return JSON.parse(/From Declar \(data\): (.*)/.exec(prompt)?.[1] || 'null') } catch { return null } })()
// D124 (sc-clean-report): after an import from code, the cleanup: reads what is written by hand, drafts one change, reports
if (mcp && /^Clean up /.test(asks)) { await cleanUp(); process.exit(0) }
if (mcp && brief?.appUnpaired) { await pairByUse(); process.exit(0) }
if (mcp && brief?.rename) { await renameUses(); process.exit(0) }
// FAKE_CLAUDE_ASK: an agent that asks back instead of drafting; FAKE_CLAUDE_FAIL: one that stops before it finishes
await new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_DELAY_MS || 0) && (process.env.FAKE_CLAUDE_ASK || process.env.FAKE_CLAUDE_FAIL) ? Number(process.env.FAKE_CLAUDE_DELAY_MS) : 0))
if (process.env.FAKE_CLAUDE_ASK) { const said = 'I couldn’t tell what look you want from that. What should it feel like? For example, calm and warm, or bold and bright.'; out({ type: 'stream_event', event: { delta: { type: 'text_delta', text: said } } }); out({ type: 'result', is_error: false, result: said, session_id: session }); process.exit(0) }
if (process.env.FAKE_CLAUDE_FAIL) { console.error('stopped'); process.exit(1) }

// A move-in's rename: reads the uses of the old name and rewrites each line with every form of the new one. FAKE_RENAME_PARTIAL
// leaves the last use alone, as an agent that stops short would.
async function renameUses() {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  const call = async (name, args, id) => {
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__declar__' + name, input: args }] } })
    const result = await client.callTool({ name, arguments: args })
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!result.isError, content: result.content[0].text }] } })
    return { error: result.isError ? result.content[0].text : undefined, value: result.isError ? undefined : JSON.parse(result.content[0].text) }
  }
  const { pair } = brief.rename
  const uses = (await call('read_rename_uses', { pair }, 't1')).value
  const dash = id => id.replaceAll('.', '-')
  const swap = text => text.replaceAll(uses.from, uses.to).replaceAll(dash(uses.from), dash(uses.to))
  let edits = uses.files.flatMap(file => file.lines.map(line => ({ path: file.path, line: line.line, before: line.text, after: swap(line.text) })))
  if (process.env.FAKE_RENAME_PARTIAL) edits = edits.slice(0, -1)
  const done = await call('propose_rename_edits', { pair, edits }, 't2')
  await client.close()
  out({ type: 'result', is_error: false, result: done.error ? 'I couldn’t rename every use of ' + pair + ', so it keeps its name.' : 'Renamed ' + pair + ' to ' + uses.to + ' in ' + done.value.files.join(', ') + '.', session_id: session })
}

// A move-in's pass by use: pairs each of the app's unpaired tokens with the moving system's unpaired token of the same type whose
// last name part matches (canvas and page are both backgrounds in the fixtures' words), the way a careful agent pairs only when sure.
async function pairByUse() {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  const words = { canvas: 'background', page: 'background', bg: 'background', text: 'text', ink: 'text', fg: 'text' }
  const role = id => words[id.split('.').pop()]
  const used = new Set(), pairs = []
  for (const [app, a] of Object.entries(brief.appUnpaired)) {
    const match = Object.entries(brief.movingUnpaired).find(([id, m]) => !used.has(id) && m.type === a.type && role(id) && role(id) === role(app))
    if (match) { used.add(match[0]); pairs.push({ app, incoming: match[0], reason: 'Both are the ' + role(app) + ' color' }) }
  }
  const id = 't1'
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__declar__propose_pairs', input: { pairs } }] } })
  const result = pairs.length ? await client.callTool({ name: 'propose_pairs', arguments: { pairs } }) : { content: [{ text: '{"paired":[]}' }] }
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!result.isError, content: result.content[0].text }] } })
  await client.close()
  out({ type: 'result', is_error: false, result: pairs.length ? 'Paired ' + pairs.length + ' by use.' : 'No pair by use I’m sure of.', session_id: session })
}
// A described look (sc-first-run-typed-draft): "Calm and warm, with soft grays and one green accent." drafts warm grays, one green
// for actions, Light and Dark, and no font, as an agent does when the words name none
if (mcp && !facts.length && /\b(calm|warm|soft|gr[ae]ys?|accent)\b/i.test(asks)) {
  await new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_DELAY_MS || 0)))
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  const srgb = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
  const warm = { paper: '#FBFAF7', mist: '#F3F1EC', line: '#E7E4DD', stone: '#CFCBC2', mid: '#8C877D', deep: '#4F4B44', ink: '#1F1D1A', green: '#2F8F5B' }
  const changes = [{ kind: 'modes', id: 'modes', value: ['Light', 'Dark'] },
    ...Object.entries(warm).map(([key, h]) => ({ kind: 'token', id: 'color.' + key, value: { type: 'color', value: srgb(h), modes: { Dark: srgb(h) }, description: '' } })),
    ...[['surface.page', 'paper', 'ink'], ['ink.primary', 'ink', 'paper'], ['ink.muted', 'mid', 'stone'], ['action.primary', 'green', 'green']].map(([id, light, dark]) => ({ kind: 'token', id, value: { type: 'color', value: '{color.' + light + '}', modes: { Dark: '{color.' + dark + '}' }, description: '' } })),
    ...[4, 8, 12, 16, 24].map((v, i) => ({ kind: 'token', id: 'spacing.' + (i + 1), value: { type: 'dimension', value: { value: v, unit: 'px' }, description: '' } }))]
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__declar__propose_change', input: {} }] } })
  const result = await client.callTool({ name: 'propose_change', arguments: { title: 'Calm and warm', rationale: 'Drafted from the words.', changes } })
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: !!result.isError, content: result.content[0].text }] } })
  out({ type: 'result', is_error: !!result.isError, result: result.isError ? result.content[0].text : 'A draft, shown on the right as one change: soft warm grays for the page and text, one green for actions, in Light and Dark. No font was named, so type is set in the system font for now.', session_id: session })
  await client.close(); process.exit(0)
}
if (!mcp || !facts.length) {
  out({ type: 'result', is_error: false, result: 'This is a scripted test agent. It only drafts from references, and fixes a focus ring that is hard to see.', session_id: session })
  process.exit(0)
}

// "Focus rings are hard to see in dark mode. Fix it.": the steps a good agent takes, through Declar's real tools. It reads the
// ring's token, measures it, picks the existing color that reads best on every surface (measured quietly, as an agent would
// while thinking), measures that, and drafts one change. Each visible call becomes a line in "see what I did".
async function fixReadable(id, mode) {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  let n = 0
  const call = async (name, args, shown = true) => {
    const tid = 't' + ++n
    if (shown) out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: tid, name: 'mcp__declar__' + name, input: args }] } })
    const result = await client.callTool({ name, arguments: args })
    const text = result.content[0].text
    if (shown) out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: tid, is_error: !!result.isError, content: text }] } })
    try { return JSON.parse(text) } catch { return { error: text } }
  }
  // FAKE_CLAUDE_READABLE_MS: a turn that takes a while, so a test can see the page while Declar works
  await new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_READABLE_MS || 0)))
  const entry = await call('read_entry', { id, kind: 'token' })
  const now = await call('measure_contrast', { id })
  const worst = now.modes[mode]
  const first = mode === Object.keys(now.modes)[0]
  const was = first ? entry.value.value : entry.value.modes?.[mode]
  const start = typeof was === 'string' ? was : '#' + was.components.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
  // Darker in steps until it reads everywhere in that mode
  let pick, m
  for (let k = 1; k <= 40 && !pick; k++) {
    const hexed = '#' + [1, 3, 5].map(i => Math.max(0, Math.round(parseInt(start.slice(i, i + 2), 16) * (1 - k * 0.02))).toString(16).padStart(2, '0')).join('')
    const tried = await call('measure_contrast', { id, candidate: hexed, mode }, false)
    if (tried.modes?.[mode]?.lowest >= now.need) { pick = hexed; m = tried.modes[mode] }
  }
  const dtcg = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))), hex: h })
  const low = worst.surfaces.slice().sort((a, b) => a.ratio - b.ratio)[0]
  const proposal = await call('propose_change', {
    title: id + ' readable in ' + mode,
    rationale: id + ' reads ' + worst.lowest.toFixed(1) + ' on ' + low.surface + ' in ' + mode + ', and text needs ' + now.need + '. No step on its scale passes on every surface, so Declar picked a value that does.',
    changes: [{ kind: 'token', id, value: first ? { ...entry.value, value: dtcg(pick) } : { ...entry.value, modes: { ...(entry.value.modes || {}), [mode]: dtcg(pick) } } }]
  })
  await client.close()
  const said = id + ' in ' + mode + ' becomes ' + pick + ': ' + m.lowest.toFixed(1) + ' or more on every surface. ' + Object.keys(now.modes).filter(k => k !== mode).join(' and ') + ' is unchanged. It’s one change on the right.'
  out({ type: 'result', is_error: !!proposal.error, result: proposal.error || said, session_id: session })
}

async function fixFocus() {
  const wait = () => new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_STEP_MS || 0)))
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  let n = 0
  const call = async (name, args, shown = true) => {
    const id = 't' + ++n
    if (shown) { out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__declar__' + name, input: args }] } }); await wait() }
    const result = await client.callTool({ name, arguments: args })
    const text = result.content[0].text
    if (shown) out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!result.isError, content: text }] } })
    try { return JSON.parse(text) } catch { return { error: text } }
  }
  const found = await call('search_system', { query: 'focus', kind: 'token' })
  const ring = found.matches.find(m => /(^|\.)focus$|(^|\.)ring$/.test(m.id) && m.type === 'color')?.id
  // D114: a redraft from Publish's conflict, on main's lines (Declar gives main's line in its brief): the same token, and the line
  // main now has, pointed at the token (sc-publish-redrafted)
  const onMain = /(\S+)’s (\S+) line (\d+) reads: (.*)/.exec(prompt)
  if (onMain && ring) {
    const [, base, path, n, line] = onMain
    const entry = await call('read_entry', { id: ring, kind: 'token' })
    const now = await call('measure_contrast', { id: ring })
    const [mode, m] = Object.entries(now.modes).sort((a, b) => a[1].lowest - b[1].lowest)[0]
    const used = /var\(--[\w-]+\)/.exec(line)?.[0] ?? ''
    const after = line.replace(/var\(--[\w-]+\)/, 'var(--' + ring.replace(/\./g, '-') + ')')
    const target = String(entry.value.modes?.[mode] ?? entry.value.value).replace(/[{}]/g, '')
    const proposal = await call('propose_change', { title: /Redraft “(.+)” on/.exec(asks)?.[1] ?? 'Focus ring in ' + mode.toLowerCase(),
      rationale: base + ' now draws the ring on line ' + n + ' of ' + path + ' with ' + used + '. This redraft points that line at ' + ring + ', as the applied change does.',
      changes: [{ kind: 'code', id: path, value: { edits: [{ line: Number(n), before: line, after }] } }] })
    await client.close()
    out({ type: 'result', is_error: !!proposal.error, result: proposal.error || base + ' now draws the ring on line ' + n + ' of ' + path + ' with ' + used + '. Pointing ' + ring + ' at ' + target + ' in ' + mode + ' still fixes all ' + m.surfaces.length + ' ' + mode.toLowerCase() + ' surfaces; this redraft edits ' + base + '’s line.', session_id: session })
    return
  }
  if (!ring) { out({ type: 'result', is_error: false, result: 'This system has no focus ring color token to fix.', session_id: session }); return client.close() }
  const entry = await call('read_entry', { id: ring, kind: 'token' })
  const now = await call('measure_contrast', { id: ring })
  const [mode, worst] = Object.entries(now.modes).sort((a, b) => a[1].lowest - b[1].lowest)[0]
  if (worst.lowest >= now.need) { out({ type: 'result', is_error: false, result: 'The focus ring already reads ' + now.need + ' or more on every surface in every mode.', session_id: session }); return client.close() }
  const colors = (await call('search_system', { query: '', kind: 'token' }, false)).matches.filter(m => m.type === 'color' && m.id !== ring && !/\.a\d+$/.test(m.id))
  let best
  for (const c of colors) {
    const tried = await call('measure_contrast', { id: ring, candidate: '{' + c.id + '}', mode }, false)
    const m = tried.modes?.[mode]
    if (m && (!best || m.lowest > best.m.lowest)) best = { id: c.id, m }
  }
  const after = await call('measure_contrast', { id: ring, candidate: '{' + best.id + '}', mode })
  const a = after.modes[mode], range = m => m.lowest === m.highest ? m.lowest.toFixed(1) : m.lowest.toFixed(1) + ' to ' + m.highest.toFixed(1)
  const token = entry.value
  const others = Object.keys(now.modes).filter(k => k !== mode)
  const failing = worst.surfaces.filter(s => !s.pass).length
  const proposal = await call('propose_change', {
    title: 'Focus ring in ' + mode.toLowerCase(),
    rationale: 'Keyboard users follow the focus ring to know where they are. In ' + mode + ' it reads ' + range(worst) + ' on ' + worst.surfaces.length + ' surfaces, and a ring needs ' + now.need + '. Pointing ' + ring + ' at ' + best.id + ', a token you already have, brings it to ' + range(a) + '.' + (others.length ? ' ' + others.join(' and ') + (others.length === 1 ? ' is' : ' are') + ' unchanged.' : ''),
    changes: [{ kind: 'token', id: ring, value: mode === Object.keys(now.modes)[0]
      ? { type: 'color', value: '{' + best.id + '}', description: token.description || '', ...(token.modes ? { modes: token.modes } : {}) }
      : { type: 'color', value: token.value, description: token.description || '', modes: { ...(token.modes || {}), [mode]: '{' + best.id + '}' } } }]
  })
  await client.close()
  const fixes = a.lowest >= now.need
  const said = 'Focus rings in ' + mode + ' fall below ' + now.need + ' on ' + failing + ' of ' + worst.surfaces.length + ' surfaces. ' + (fixes
    ? 'Pointing ' + ring + ' at ' + best.id + ' in ' + mode + ' fixes them' + (others.length ? '; ' + others.join(' and ') + (others.length === 1 ? ' is' : ' are') + ' unchanged.' : '.')
    : 'No color in the system reads ' + now.need + ' on all of them; ' + best.id + ' comes closest, ' + range(a) + '. I drafted that; a new color would be needed to pass everywhere.')
  out({ type: 'result', is_error: !!proposal.error, result: proposal.error || said, session_id: session })
}

const hex = c => c.hex || c
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const lum = h => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const sat = h => { const [r, g, b] = rgb(h); return Math.max(r, g, b) - Math.min(r, g, b) }
const colors = [...new Set(facts.flatMap(f => f.kind === 'image' ? f.palette.map(hex) : (f.colors || []).map(hex)))]
const ranked = [...colors].sort((a, b) => lum(b) - lum(a))
const paper = ranked[0] || '#ffffff', ink = ranked.at(-1) || '#111111'
const accent = [...colors].sort((a, b) => sat(b) - sat(a))[0] || '#2563eb'
// A real agent doesn't write two primitives with one value: with few reference colors the accent can also be the nearest mid
// tone, so the mid tone is the next one that is a mid tone at all, or a plain gray
const mid = [...colors].filter(c => c !== accent && lum(c) > 0.15 && lum(c) < 0.75).sort((a, b) => Math.abs(lum(a) - 0.45) - Math.abs(lum(b) - 0.45))[0] || '#6b7280'
// A step between mid and paper, so a draft's muted text has a step of its own that reads on Dark (D111 and its follow-up)
const mist = '#' + [1, 3, 5].map(i => Math.round((parseInt(mid.slice(i, i + 2), 16) + parseInt(paper.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')
const srgb = h => ({ colorSpace: 'srgb', components: rgb(h).map(v => Number(v.toFixed(4))) })
const color = (key, light, dark) => ({ kind: 'token', id: key, value: { type: 'color', value: light, modes: { Dark: dark }, description: '' } })
const fixed = (key, h) => ({ kind: 'token', id: key, value: { type: 'color', value: srgb(h), modes: { Dark: srgb(h) }, description: '' } })
// "Use an open font instead." (sc-references-open-font): the closest open font, as an agent would pick it
const font = /open font/i.test(asks) ? 'Onest' : facts.flatMap(f => f.fonts || [])[0]?.name || 'system-ui'
const radii = facts.flatMap(f => f.radii || []).map(r => parseFloat(r.value)).filter(Boolean)
const dimension = (key, value) => ({ kind: 'token', id: key, value: { type: 'dimension', value: { value, unit: 'px' }, description: '' } })
const changes = [
  { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] },
  fixed('color.paper', paper), fixed('color.ink', ink), fixed('color.accent', accent), fixed('color.mid', mid), fixed('color.mist', mist),
  color('surface.page', '{color.paper}', '{color.ink}'), color('ink.primary', '{color.ink}', '{color.paper}'), color('ink.muted', '{color.mid}', '{color.mid}'),
  color('action.primary', '{color.accent}', '{color.accent}'),
  { kind: 'token', id: 'font.ui', value: { type: 'fontFamily', value: [font, 'system-ui'], description: '' } },
  ...[4, 8, 12, 16, 24, 32].map((v, i) => dimension('spacing.' + (i + 1), v)),
  ...(radii.length ? [...new Set(radii)].slice(0, 3) : [8]).map((v, i) => dimension('radius.' + ['control', 'panel', 'sheet'][i], v)),
  { kind: 'token', id: 'text.body', value: { type: 'typography', value: { fontFamily: '{font.ui}', fontSize: { value: 15, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 }, description: '' } }
]
// FAKE_CLAUDE_TYPE_SCALE: a fresh type scale whose roles share values, as an agent writes one (QA 17 Dec: two roles at
// 700, two at 17px), each written out
if (process.env.FAKE_CLAUDE_TYPE_SCALE) changes.push(
  ...[['largeTitle', 700], ['title', 700], ['body', 400]].map(([role, weight]) => ({ kind: 'token', id: 'font.weight.' + role, value: { type: 'fontWeight', value: weight, description: '' } })),
  ...[['title', 28], ['headline', 17], ['body', 17], ['caption', 12]].map(([role, size]) => dimension('font.size.' + role, size)))
// "Use an open font instead." revises the pending draft as it stands (after Declar's own fixes) and changes only its fonts
const pendingTokens = /Its tokens \(data\): (\{.*?\})(?:\. Its page shows[^\n]*)?$/m.exec(prompt)?.[1]
if (/open font/i.test(asks) && pendingTokens) {
  const now = Object.entries(JSON.parse(pendingTokens)).map(([id, value]) => ({ kind: 'token', id, value: id === 'font.ui' ? { ...value, value: ['Onest', 'system-ui'] } : value }))
  changes.splice(0, changes.length, ...changes.filter(change => change.kind !== 'token'), ...now)
}
// FAKE_CLAUDE_COLLAPSE: a revision that makes ink.muted the same as ink.primary, as an agent's "less Linear" did. In Light:
// Dark's ink.muted moves to its own passing step once Declar fixes the draft's contrast (D111), so the collapse is drawn in Light
if (process.env.FAKE_CLAUDE_COLLAPSE) changes.splice(changes.findIndex(c => c.id === 'ink.muted'), 1, color('ink.muted', '{color.ink}', '{color.mid}'))
await new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_DELAY_MS || 0)))
const client = new Client({ name: 'fake-claude', version: '0' })
await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
// FAKE_CLAUDE_RETRY: a first call with one bad value, the note an agent writes before it resends, then the real call; the
// final answer streams as Claude Code streams text (b1-recheck-96dfbe0: the note must not reach the reply)
const say = text => out({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } })
if (process.env.FAKE_CLAUDE_RETRY) {
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't0', name: 'mcp__declar__propose_change', input: {} }] } })
  const bad = await client.callTool({ name: 'propose_change', arguments: { title: 'Draft', rationale: 'Drafted.', changes: [...changes, { kind: 'token', id: 'surface.sunken', value: { type: 'color', value: 'not a color', description: '' } }] } })
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't0', is_error: !!bad.isError, content: bad.content[0].text }] } })
  say('I made a mistake in surface.sunken. Fixing it and resending.')
}
out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__declar__propose_change', input: {} }] } })
const result = await client.callTool({ name: 'propose_change', arguments: { title: 'Draft from ' + facts.length + (facts.length === 1 ? ' reference' : ' references'), rationale: 'Drafted from what each reference contains.', changes } })
const text = result.content[0].text
out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: !!result.isError, content: text }] } })
const names = facts.map(f => f.kind === 'image' ? f.name : (f.url || '').replace(/^https?:\/\//, ''))
// FAKE_CLAUDE_TELLS: an agent that speaks of a refusal in a reply that went through (97ef4a8 recheck)
const answer = result.isError ? text : 'A draft, shown on the right as one change. From ' + names.join(', ') + ': the colors and fonts each one uses.' + (process.env.FAKE_CLAUDE_TELLS ? ' Declar wouldn’t let me change the plain white page to Are.na’s warm off-white, so it stays.' : '') + ' Light and Dark are both drafted.'
if (process.env.FAKE_CLAUDE_RETRY) say(answer)
out({ type: 'result', is_error: !!result.isError, result: answer, session_id: session })
await client.close()

// D124: names the color most typed out in classes brand, then writes the report from the numbers the tools gave
async function cleanUp() {
  const client = new Client({ name: 'fake-claude', version: '0' })
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
  let n = 0
  const call = async (name, input) => {
    const id = 't' + ++n
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__declar__' + name, input }] } })
    const result = await client.callTool({ name, arguments: input })
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!result.isError, content: result.content[0].text }] } })
    return { error: result.isError ? result.content[0].text : '', data: result.isError ? undefined : JSON.parse(result.content[0].text) }
  }
  const read = (await call('read_hand_written', {})).data
  const literal = read.literals.find(l => l.classes >= 3)
  const input = literal ? { typed: [{ value: literal.value, name: 'brand', uses: 'logo and pill' }], leave: ['white'] } : {}
  const made = await call('make_cleanup', input)
  await client.close()
  const said = made.error ? 'FAKE ERROR ' + made.error : 'Read the app. Its brand color is written by hand, so each new screen makes it up again.\n\n'
    + (literal ? '**Colors.** Your logo’s color, ' + literal.value.toUpperCase() + ', is typed out ' + literal.uses + ' times.\n\n' : '')
    + 'I drafted one change to clean it up: the same colors, now with names. I didn’t build your app or compare its screens.'
  out({ type: 'stream_event', event: { delta: { type: 'text_delta', text: said } } })
  out({ type: 'result', is_error: false, result: said, session_id: session })
}
