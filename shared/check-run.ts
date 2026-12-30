// Check's run (D042), shared by the server and the browser demo: the steps, the run they make, and what Declar says about it.
import { changesInModes, check, checkSteps, fixAllDraft, joinSteps, unsteppedAreas, type Area, type CheckResult, type CheckStep, type Finding, type Source } from './check.ts'
import { applyChanges, modesOf, type Proposal, type System } from './system.ts'
import { contrastPairs, failingExamples, ratioText } from './contrast.ts'

export type CheckRun = CheckResult & { at: string; seconds: number; revision: string; version: number; thread?: string; fixes: Record<string, Finding>
  /** The last Fix all change (D112) and the findings it fixes: their rows read Review fix while it is pending */ fixAll?: { proposal: string; findings: string[] }
  /** Steps that couldn't run: never counted as findings, never clean, each with its reason and a Try again that re-runs only it */
  failed?: { label: string; areas: Area[]; reason: string }[]
  /** Tailwind's own colors in the app's classes that the system doesn't hold: how many, and the most used one. Check itself reads
   *  only the tokens and the stylesheets, so its reply says these are there too (sc-check-clean-tailwind) */
  palette?: { count: number; top: string }
  /** Colors typed by hand in classes 3 times or more that no token holds: how many, and the most typed one with its places. Said after
   *  the findings and never counted as one (sc-check-typed-colors) */
  typed?: { count: number; top: string; places: number }
  /** The same for text sizes, line heights, spacing, corners and borders, by area */
  sizes?: TypedSizes[] }
/** Sizes typed by hand in classes 3 times or more: count is how many a cleanup can name, 0 where they can only stay typed */
export type TypedSizes = { area: 'Typography' | 'Spacing' | 'Radius and borders'; count: number; top?: string; places?: number }
/** What the work stage hears while Check runs (sc-check-working): a step starts, ends, or fails; then the run. */
export type CheckEvent = { type: 'step'; label: string; state: 'n' | 'd' | 'e' } | { type: 'done'; run: CheckRun } | { type: 'error'; text: string }
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

/** Check, step by step, on a system and its app's code: each step yields as it starts and as it ends, a failed step is
 *  reported and skipped, then the run. The server (server/check.ts) and the browser demo run the same steps. */
export function* runCheckSteps(input: { system: System; code: Source[]; /** The app has a components.json (check's shadcn option) */ shadcn?: boolean; revision: string; version: number; proposals: Proposal[]; previous: CheckRun | null }, options: { retry?: boolean; checkStep?: (step: CheckStep) => CheckResult } = {}): Generator<CheckEvent, CheckRun> {
  const started = Date.now()
  const { system, code, revision, previous } = input
  // Try again re-runs only the steps that failed, on the same system; anything else is a whole run
  const retrying = options.retry && previous?.failed?.length && previous.revision === revision ? previous.failed.map(f => f.label) : undefined
  const runStep = options.checkStep ?? ((step: CheckStep) => check(system, code, { only: { areas: step.areas, mode: step.mode }, shadcn: input.shadcn }))
  const parts: CheckResult[] = []
  const failed: NonNullable<CheckRun['failed']> = []
  if (retrying && previous) {
    // The last run's findings stand, except the retried steps' own (for contrast in one mode, only that mode's pairs)
    const redo = checkSteps(system).filter(step => retrying.includes(step.label))
    const kept = previous.findings.flatMap(finding => {
      const step = redo.find(item => item.areas.includes(finding.area))
      if (!step) return [finding]
      if (finding.kind !== 'contrast' || step.mode === undefined) return []
      const pairs = finding.pairs!.filter(pair => !redo.some(item => item.mode === pair.mode))
      return pairs.length ? [{ ...finding, pairs }] : []
    })
    parts.push({ findings: kept, clean: [], files: previous.files, paths: previous.paths, tokens: previous.tokens, modes: previous.modes })
  }
  for (const step of checkSteps(system).filter(step => !retrying || retrying.includes(step.label))) {
    yield { type: 'step', label: step.label, state: 'n' }
    try { parts.push(runStep(step)); yield { type: 'step', label: step.label, state: 'd' } }
    catch (error) { failed.push({ label: step.label, areas: step.areas, reason: (error as Error).message || 'it stopped with no reason given' }); yield { type: 'step', label: step.label, state: 'e' } }
  }
  // Unused and duplicate tokens in the areas no step names
  if (!retrying) try { parts.push(check(system, code, { only: { areas: unsteppedAreas }, shadcn: input.shadcn })) } catch { /* nothing to show for them */ }
  const result = joinSteps(system, code, parts, failed.flatMap(f => f.areas))
  // A contrast failure a pending change already fixes: the row says Review fix, and Declar says so. Each change is checked once, for
  // contrast only: checked again for every finding, a big system never finished
  const left = new Map<string, Set<string> | undefined>()
  const fixes = (p: Proposal, id: string) => {
    if (!left.has(p.id)) left.set(p.id, (() => { try { return new Set(check(applyChanges(system, p.changes), code, { only: { areas: ['Contrast'] }, shadcn: input.shadcn }).findings.map(f => f.id)) } catch { return undefined } })())
    const still = left.get(p.id)
    return !!still && !still.has(id)
  }
  const pending = input.proposals.filter(p => p.status === 'pending' && p.changes.some(c => c.kind === 'token'))
  for (const finding of result.findings) {
    if (finding.kind !== 'contrast') continue
    const fix = pending.find(p => fixes(p, finding.id))
    if (fix) finding.fixedBy = fix.id
  }
  // A finding a pending Fix all change fixes (D112): Review fix too
  const all = previous?.fixAll && input.proposals.find(p => p.id === previous.fixAll!.proposal && p.status === 'pending')
  if (all) for (const finding of result.findings) if (!finding.fixedBy && previous!.fixAll!.findings.includes(finding.id)) finding.fixedBy = all.id
  return { ...result, ...(failed.length ? { failed } : {}), at: new Date().toISOString(), seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), revision, version: input.version, fixes: previous?.fixes ?? {}, thread: previous?.thread, ...(previous?.fixAll ? { fixAll: previous.fixAll } : {}) }
}
/** Whether a run re-ran only the steps that failed (Try again) */
export const retried = (previous: CheckRun | null, revision: string, retry?: boolean) => !!(retry && previous?.failed?.length && previous.revision === revision)
/** Declar's reply to a run, with Try again when a step couldn't run */
/** Against the last Check in the same conversation (build questions, 16 Dec 13:05): the same findings say so in one line;
 *  findings fixed or new since lead the usual reply with one sentence; nothing left is the clean reply. Counts findings. */
export function sinceLast(run: CheckRun, last?: CheckRun | null) {
  if (!last || last.failed?.length || run.failed?.length || !run.findings.length) return undefined
  const was = new Set(last.findings.map(f => f.id)), now = new Set(run.findings.map(f => f.id))
  const fixed = [...was].filter(id => !now.has(id)).length, added = [...now].filter(id => !was.has(id)).length
  if (!fixed && !added) return { same: 'Same ' + plural(run.findings.length, 'finding') + ' as the last check. Nothing changed since.' }
  return { lead: fixed && added ? fixed + ' fixed and ' + added + ' new since the last check.' : fixed ? fixed + ' fixed since the last check, ' + run.findings.length + ' left.' : added + ' new since the last check.' }
}
export const checkReply = (run: CheckRun, last?: CheckRun | null) => ({ role: 'assistant' as const, text: (since => since?.same ?? (since?.lead ? since.lead + ' ' : '') + answer(run))(sinceLast(run, last)) + typedLine(run) + sizesLine(run) + paletteLine(run), ...(next => next.length ? { next } : {})([...(run.failed?.length ? [{ icon: 'arrows-clockwise', label: 'Try again', action: 'check-retry' }] : fixNexts(run)), ...(run.typed ? [{ icon: 'palette', label: 'Clean up colors', action: 'again:' + cleanColorsAsk }] : sizesOf(run) ? [{ icon: 'ruler', label: 'Clean up sizes', action: 'again:' + cleanSizesAsk(run) }] : run.palette ? [{ icon: 'palette', label: 'Open Color', action: 'open:color' }] : [])]) })
/** What Clean up sends, from the reply and from the page's row */
export const cleanColorsAsk = 'Clean up my colors.'
const sizeWords = { Typography: 'text sizes, line heights', Spacing: 'spacing', 'Radius and borders': 'corners, borders' }
type Sized = Pick<CheckRun, 'sizes'>
/** The sizes a cleanup can name, in one area or in all: how many, and the most typed one with its places */
export function sizesOf({ sizes = [] }: Sized, area: string = 'All') {
  const own = sizes.filter(s => s.count && (area === 'All' || s.area === area)).sort((a, b) => b.places! - a.places!)
  return own.length ? { count: own.reduce((n, s) => n + s.count, 0), top: own[0].top!, places: own[0].places! } : undefined
}
/** Clean up my text sizes, line heights and spacing. */
export const cleanSizesAsk = ({ sizes = [] }: Sized, area: string = 'All') => 'Clean up my ' + sizes.filter(s => s.count && (area === 'All' || s.area === area)).map(s => sizeWords[s.area]).join(', ').replace(/, ([^,]*)$/, ' and $1') + '.'
/** An area whose values are typed by hand again and again isn't clean, whatever its tokens are like */
export const cleanAreas = (run: Pick<CheckRun, 'clean' | 'typed' | 'sizes'>) => run.clean.filter(area => !(area === 'Color' && run.typed) && !run.sizes?.some(s => s.area === area))
const sizesLine = (run: CheckRun) => { const s = sizesOf(run); return !s ? '' : '\n\n' + (s.count === 1 ? '1 size in your app has no name yet: ' + s.top + ', typed by hand in ' + plural(s.places, 'place') + '.'
  : plural(s.count, 'size') + ' in your app have no name yet. They’re typed by hand again and again, like ' + s.top + ' in ' + plural(s.places, 'place') + '.') }
const typedLine = ({ typed: t }: CheckRun) => !t ? '' : '\n\n' + (t.count === 1 ? '1 color in your app has no name yet: ' + t.top + ', typed by hand in ' + plural(t.places, 'place') + '.'
  : plural(t.count, 'color') + ' in your app have no name yet. They’re typed by hand again and again, like ' + t.top + ' in ' + plural(t.places, 'place') + '.')
/** The page's line and the corner: the findings, or the colors with no name once none are left */
export const countLabel = (findings: number, typed?: CheckRun['typed'], sizes?: { count: number }) => findings ? plural(findings, 'finding')
  : typed || sizes ? [...(typed ? [plural(typed.count, 'color')] : []), ...(sizes ? [plural(sizes.count, 'size')] : [])].join(' and ') + ' with no name' : 'No findings'
const paletteLine = ({ palette: p }: CheckRun) => !p ? '' : '\n\nYour app also uses ' + p.count.toLocaleString('en-US') + ' of Tailwind’s own colors, ' + (p.count === 1 ? p.top + ', that isn’t' : 'like ' + p.top + ', that aren’t') + ' in your system.'
/** With one or two findings, the next steps are their own fixes, contrast first (build questions, "Demo Check reply with 2
 *  findings", 13 Dec 20:20) */
const fixable = (run: CheckRun) => run.findings.length <= 2 && run.findings.every(f => (f.action || f.asks || f.kind === 'contrast') && !f.fixedBy) ? [...run.findings].sort((a, b) => Number(b.kind === 'contrast') - Number(a.kind === 'contrast')) : []
// A contrast finding offers Make it readable first, and Disabled only second on de-emphasized text (design, 14 Dec 01:47)
const fixNexts = (run: CheckRun) => fixable(run).flatMap(f => f.kind === 'contrast' && !f.action ? [{ label: 'Make it readable', action: 'finding-ask:' + f.id }] : f.kind === 'contrast' && f.action
  ? [{ label: 'Make it readable', action: 'finding-choice:readable:' + f.id }, ...(f.asks ? [{ label: 'Disabled only', action: 'finding-choice:disabled:' + f.id }] : [])]
  : [{ label: f.action!, action: 'finding:' + f.id }]).map((step, i) => ({ icon: i ? 'arrow-right' : 'check', ...step }))
const question = (f: Finding) => f.asks ? ' If ' + f.token + ' is only for disabled or decorative text, that’s allowed. Is it?' : ''
/** One finding in plain words with its real numbers: "ink.4 is too faint in Dark: 1.8 to 2.2 on the surfaces, and text needs
 *  4.5", "type.code, which is the same as type.label-strong" (sc-check's approved reply; ratios cut, not rounded) */
function said(f: Finding, other: boolean) {
  if (f.kind === 'contrast' && f.pairs?.length) {
    const cut = (n: number) => (Math.floor(n * 10 + 1e-9) / 10).toFixed(1)
    const ratios = f.pairs.map(p => p.ratio), lo = cut(Math.min(...ratios)), hi = cut(Math.max(...ratios))
    const modes = [...new Set(f.pairs.map(p => p.mode).filter(Boolean))]
    const surfaces = [...new Set(f.pairs.map(p => p.bg))]
    const border = !!f.pairs[0].border, ring = f.pairs[0].needs === 3 && !border
    return (other ? 'The other is ' + f.token + ', too faint' : f.token + ' is too faint') + (modes.length ? ' in ' + modes.join(' and ') : '') + ': ' + (lo === hi ? lo : lo + ' to ' + hi)
      + ' on ' + (surfaces.length === 1 ? surfaces[0] : 'the surfaces') + ', and ' + (border ? 'input borders need 3' : ring ? 'a focus ring needs 3' : 'text needs ' + f.pairs[0].needs) + '.'
  }
  if (f.kind === 'duplicate' && f.token && f.tokens?.length)
    return (other ? 'The other is ' + f.token + ', which is' : f.token + ' is') + ' the same as ' + f.tokens.join(' and ') + '.'
  return (other ? 'The other: ' : '') + f.title + '.'
}

// Declar's reply: how many, the kinds, and what the first action does. Nothing changes until a change is applied.
function answer(run: CheckRun) {
  // One sentence per step that couldn't run, after the findings (D042: its Try again is the next step under the reply)
  const couldnt = (run.failed ?? []).map(f => ' I couldn’t check ' + f.label + ': ' + f.reason.replace(/[.\s]+$/, '') + '.').join('')
  // Once, for a system that carries its own pairs (design, 14 Dec 01:47)
  const oracle = run.oracle ? ' ' + oracleLine(run.oracle) : ''
  return (found(run) + oracle + couldnt).trim()
}
function found(run: CheckRun) {
  if (!run.findings.length) return 'No findings in your tokens and stylesheets' + (run.modes.length > 1 ? ', in ' + run.modes.slice(0, -1).join(', ') + ' and ' + run.modes.at(-1) : '') + '.'
  const kinds = [
    [run.findings.filter(f => f.kind === 'contrast').length, 'contrast'],
    [run.findings.filter(f => f.kind === 'hard-coded').length, 'value written out where a token fits', 'values written out where a token fits'],
    [run.findings.filter(f => f.kind === 'type-scale').length, 'type scale to make', 'type scales to make'],
    [run.findings.filter(f => f.kind === 'duplicate').length, 'duplicate'],
    [run.findings.filter(f => f.kind === 'unused').length, 'group of unused tokens', 'groups of unused tokens'],
    [run.findings.filter(f => f.kind === 'missing-source').length, 'component whose source file is missing', 'components whose source files are missing']
  ].filter(([n]) => n) as [number, string, string?][]
  const first = run.findings.find(f => f.kind === 'hard-coded' && f.places)
  const fixed = run.findings.filter(f => f.fixedBy)
  const ordered = fixable(run)
  if (ordered.length) return plural(run.findings.length, 'finding') + ', listed on the right. ' + ordered.map((f, i) => said(f, i > 0) + question(f)).join(' ')
    + (ordered.some(f => f.asks) ? ' Nothing changes until you pick one and apply it.' : ordered.length === 1 ? ' Its fix is below. Nothing changes until you apply it.' : ' Each has its fix below. Nothing changes until you apply one.')
  // Many findings (sc-check-many): how many places, and what Fix all does
  const places = run.findings.reduce((n, f) => n + (f.kind === 'type-scale' ? 0 : f.places?.length ?? 0), 0)
  if (run.findings.length > 2) return plural(run.findings.length, 'finding') + ', listed on the right' + (places ? ', covering ' + plural(places, 'place') + ' in the code' : '') + '. Fix all drafts one change for every finding shown; pick an area first to fix only that one.'
  return plural(run.findings.length, 'finding') + ', listed on the right: ' + kinds.map(([n, one, many]) => one === 'contrast' ? contrastFails(run.findings, run.modes) : n + ' ' + (n === 1 ? one : many ?? one + 's')).join('; ') + '.'
    + (fixed.length ? ' ' + fixed.map(f => f.token + (f.pairs?.[0]?.mode ? ' in ' + [...new Set(f.pairs.map(p => p.mode))].join(' and ') : '')).join(' and ') + ' already ' + (fixed.length === 1 ? 'has a pending fix.' : 'have pending fixes.') : '')
    + (first ? ' “' + first.action + '” drafts one change for ' + (first.places!.length === 1 ? 'the one place.' : 'all ' + first.places!.length + ' places.') : '') + ' Nothing changes until you apply it.'
}

/** What Declar says once a finding's change is drafted */
export function draftedLine(finding: Finding, title: string, note = '') {
  // sc-check-type-scale: what becomes tokens, and that the code reads them
  const sizes = finding.kind === 'type-scale' && /of ([\d,]+ font sizes?)$/.exec(title)?.[1]
  if (sizes) return 'Drafted the type scale: ' + sizes + (sizes.startsWith('1 ') ? ' becomes a token' : ' become tokens') + ' in Typography, and each place in the code reads its token. It’s one change on the right.'
  const lines = finding.kind === 'hard-coded' ? finding.places?.length : 0
  return lines
    ? 'Drafted it: ' + (lines === 1 ? 'the place that writes ' : 'the ' + lines + ' places that write ') + finding.literal + ' would read ' + finding.token + '.' + (changesInModes(finding) ? '' : ' Nothing would look different; the values already match.') + (finding.left?.count ? ' I left ' + finding.left.count + ' other ' + finding.literal + ' values alone and say why on the right.' : '')
    : 'Drafted it: ' + title.charAt(0).toLowerCase() + title.slice(1) + '.' + (note ? ' ' + note : '')
}
/** What Declar says once a finding's change is applied */
export function appliedLine(finding: Finding, version: number) {
  if (finding.kind === 'hard-coded' && finding.places) return 'Applied. ' + (finding.places.length === 1 ? 'The place now reads ' : 'The ' + finding.places.length + ' places now read ') + finding.token + ', as version ' + version + '.' + (changesInModes(finding) ? '' : ' Nothing looks different.') + ' Publishing opens it as a pull request.'
  return 'Applied, as version ' + version + '.'
}

/** D100: the line an applied import ends with. One kind: "Checked it: 3 contrast findings, all in Dark dimmed."; several: each kind's
 *  count of findings; none: "nothing to fix in your tokens and stylesheets". */
/** Contrast as D100 counts it, the same words in every reply: findings, as Check counts them (16 Dec 22:28, replacing
 *  failing pairs from founder recheck 9ca4a63), "3 contrast findings, all in Dark dimmed". */
export function contrastFails(findings: Finding[], modes: string[] = []) {
  const of = findings.filter(f => f.kind === 'contrast')
  const pairs = of.flatMap(f => f.pairs ?? [])
  const inModes = [...new Set(pairs.map(p => p.mode).filter(Boolean))]
  // Findings, not failing pairs, as Check counts them (16 Dec 22:28): "1 contrast finding in Dark dimmed"
  const n = of.length
  return n.toLocaleString('en-US') + ' ' + (n === 1 ? 'contrast finding' : 'contrast findings') + (inModes.length === 1 && modes.length > 1 ? (n > 1 ? ', all' : '') + ' in ' + inModes[0] : '')
}
/** The sentence a draft's reply ends with when contrast fails (build questions, 13 Dec 11:55): it counts findings as Check and
 *  the Checked it line do, one per token (D100; QA 17 Dec: "9 pairs fail" then "3 contrast findings"), and names the lowest
 *  pairs, three at most. Nothing when Check finds none. */
export function draftContrastNote(system: System) {
  const findings = check(system, [], { only: { areas: ['Contrast'] } }).findings.filter(f => f.kind === 'contrast')
  if (!findings.length) return ''
  const examples = failingExamples(system)
  return contrastFails(findings, modesOf(system)) + (examples.length ? (findings.length === 1 && examples.length === 1 ? ': ' : ', for example ') + examples.join('; ') : '') + '. Apply stays on; Color › Contrast lists them.'
}
/** After a revision, one sentence only when it adds contrast findings (build questions, "Revision contrast line and scope"),
 *  counted as Check counts them, one per token (D100; coordinator 17 Dec: no line counts pairs): "This revision adds 2 contrast
 *  findings (5 now). The lowest: action.link on surface.raised in Dark is 2.9, below 4.5 for text." Nothing when it adds none. */
export function revisionContrastNote(before: System, after: System) {
  const findings = (system: System) => check(system, [], { only: { areas: ['Contrast'] } }).findings.filter(f => f.kind === 'contrast' && f.token)
  const was = new Set(findings(before).map(f => f.token))
  const now = findings(after)
  const added = now.filter(f => !was.has(f.token))
  if (!added.length) return ''
  const kinds = new Map(contrastPairs(after).map(pair => [pair.fg + ' ' + pair.bg, pair.kind]))
  const [lowest] = added.flatMap(f => f.pairs ?? []).sort((a, b) => a.ratio - b.ratio)
  const kind = lowest && kinds.get(lowest.fg + ' ' + lowest.bg)
  const named = !lowest ? '' : lowest.fg + ' on ' + lowest.bg + (lowest.mode ? ' in ' + lowest.mode : '') + ' is ' + ratioText(lowest.ratio) + ', below ' + lowest.needs + (kind === 'ring' ? ' for a focus ring' : kind === 'border' ? ' for a border' : ' for text') + '.'
  return added.length === 1 ? 'This revision adds 1 contrast finding' + (named ? ': ' + named : '.') : 'This revision adds ' + added.length + ' contrast findings (' + now.length + ' now).' + (named ? ' The lowest: ' + named : '')
}
/** Once per reply, for a system that carries its own contrast pairs (design, 14 Dec 01:47) */
export const oracleLine = (oracle?: { name: string; pairs: number }) => oracle ? 'Checked against ' + oracle.name + '’s own ' + oracle.pairs.toLocaleString('en-US') + ' contrast pairs.' : ''

export function checkedLine(findings: Finding[], modes: string[] = [], oracle?: { name: string; pairs: number }) {
  if (!findings.length) return 'Checked it: nothing to fix in your tokens and stylesheets.' + (oracle ? ' ' + oracleLine(oracle) : '')
  const order: Finding['kind'][] = ['contrast', 'hard-coded', 'duplicate', 'type-scale', 'unused', 'missing-source']
  const worst = order.find(kind => findings.some(f => f.kind === kind))!
  const of = findings.filter(f => f.kind === worst)
  const count = (n: number, one: string, many: string) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
  let clause: string
  // One kind counts its findings in Check's kind words (16 Dec 22:28, design's D100 words): "10 duplicate findings";
  // contrast adds the mode when every pair is in one
  const word = (kind: Finding['kind']) => kind.replace('-', ' ').replace('hard coded', 'hard-coded')
  if (worst === 'contrast') clause = contrastFails(findings, modes)
  else clause = count(of.length, word(worst) + ' finding', word(worst) + ' findings')
  // Several kinds (design, 16 Dec 18:42): every number counts findings, so the total is Check's listed count; Check's own kind
  // names in words ("hard-coded", "type scale", "missing source", design 16 Dec 19:10), most findings first (Check's order on a tie), at most 3 named, then ", N more". "Checked it: 3 findings: 2 contrast, 1 duplicate."
  const kinds = [...new Set(findings.map(f => f.kind))].map(kind => ({ kind, n: findings.filter(f => f.kind === kind).length }))
    .sort((a, b) => b.n - a.n || order.indexOf(a.kind) - order.indexOf(b.kind))
  const named = kinds.slice(0, 3).map(k => k.n.toLocaleString('en-US') + ' ' + word(k.kind)), rest = kinds.slice(3).reduce((n, k) => n + k.n, 0)
  const several = count(findings.length, 'finding', 'findings') + ': ' + named.join(', ') + (rest ? ', ' + rest.toLocaleString('en-US') + ' more' : '')
  return 'Checked it: ' + (of.length === findings.length ? clause : several) + '.' + (oracle ? ' ' + oracleLine(oracle) : '')
}

/** D112 Fix all, shared by the server and the browser demo: the findings shown (one area's with a filter on), the one change
 *  for those with one fix, and the turn it makes: "Fix all N findings." and Declar's reply, which asks about the rest
 *  (sc-check-many-fixed, -color-fixed) */
export function fixAllTurn(run: CheckRun, system: System, area?: Area) {
  const shown = run.findings.filter(f => !f.fixedBy && (!area || f.area === area))
  if (!shown.length) throw new Error('Nothing to fix. Check again.')
  const all = fixAllDraft(system, shown, run.version, area)
  const fixed = all.origin.areas.reduce((n, a) => n + a.findings.length, 0)
  const others = run.findings.filter(f => !f.fixedBy && !shown.includes(f)).length
  const scale = all.left.find(f => f.kind === 'type-scale')
  const sizes = scale && /^[\d,]+/.exec(scale.title)?.[0]
  const rest = all.left.length - (scale ? 1 : 0)
  const text = [!fixed ? '' : fixed === shown.length ? 'One change fixes all ' + fixed + ', open on the right' + (all.color ? ': every written-out color reads its token. Nothing looks different.' : '.')
    : 'One change fixes ' + fixed + ' of the ' + plural(shown.length, 'finding') + ', open on the right.',
    scale ? 'The ' + (sizes ? sizes + ' ' : '') + 'font sizes have no single answer: I can make a type scale of them, or you keep them as they are for now.' : '',
    rest ? plural(rest, 'finding') + (rest === 1 ? ' needs a choice from you. It stays in Check.' : ' need a choice from you. They stay in Check.') : ''].filter(Boolean).join(' ')
  const next = scale ? [{ icon: 'check', label: 'Make a type scale', action: 'finding:' + scale.id }, { icon: 'arrow-right', label: 'Keep them for now', action: 'keep-sizes' }]
    : others ? [{ icon: 'check', label: 'Fix the other ' + plural(others, 'finding'), action: 'fix-all' }] : []
  return { draft: fixed ? all.draft : undefined, origin: all.origin, fixed: all.origin.areas.flatMap(a => a.findings.map(f => f.id)),
    ask: 'Fix all ' + shown.length + (area ? ' ' + area : '') + (shown.length === 1 ? ' finding.' : ' findings.'), text, next }
}

/** Keep them for now (D108, design 16 Dec 12:30): an answer to the type scale question. The question's buttons go, the
 *  change stays as it is, and Declar says the sizes stay */
export const keepSizesTurn = [{ role: 'user' as const, text: 'Keep them for now.' },
  { role: 'assistant' as const, text: 'The font sizes stay as they are. Check still lists them, so you can make a type scale later.' }]
