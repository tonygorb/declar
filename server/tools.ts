import { safeGit } from './git-safe.ts'
import { execFileSync } from 'node:child_process'
import type { ColorRoles } from '../shared/color-roles.ts'
import type { PartOrigin } from '../shared/part-change.ts'
import { draftPart, partsForAgent, type PartInput } from './part-turn.ts'
import { canBox } from './box.ts'
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { check, fixDraftContrast, shareDraftValues } from '../shared/check.ts'
import { failRange, surfacesLine } from '../shared/changes.ts'
import { declarations, sharedLine, winner } from '../shared/css-writeback.ts'
import { resolve, sep } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { applyChanges, classEnd, cssName, cssRead, exportName, hexColor, importPlan, modesOf, exportSystem, importTokens, proposalInput, namesFirst, resolveToken, searchSystem, tokenValue, useInstead, validateSystem, type EntryKind, type System } from '../shared/system.ts'
import { contrastPairs, contrastRatio, measure, needed, ratioText, roleOf, toRgba, type Pair } from '../shared/contrast.ts'
import type { Repo, TurnStep } from '../shared/workspace.ts'
import type { Change, Proposal } from '../shared/system.ts'
import { revisionIssues, type RevisionAsk } from '../shared/revision.ts'
import { shortPath } from '../shared/platform.ts'
import { agentNames, agentOf, readOnlyTools, recordCall, type NotServed } from './agents.ts'
import { draftProposal, foldIntoDraft, inList, listRepo, notePullRequest as noteOnChange, openAddress, proposalsOf, readSystem, readVersion } from './store.ts'
import { runCheck } from './check.ts'
import { areaOf } from '../shared/check.ts'
import { handWrittenOf, makeColorTokens, stillInCode, ownNames, standardOf, colorFacts, paletteOf, tailwindColors, themeCssOf } from './standard.ts'
import { checked, importRun, repoFiles, scan, sources, written } from './adopt.ts'
import { typedSizes } from './class-sizes.ts'
import { readerOf } from './size-draft.ts'
import type { TypedKind } from '../shared/color-roles.ts'
import { addRolePairs, proposeRenameEdits, renameUses } from './merge.ts'
import { isLibraryRepo, refusedMark } from './library.ts'
import { knownAs } from './review.ts'
import { draftSizeMerge, type SizeMerge } from './size-merge.ts'
import { mergeKinds } from '../shared/color-roles.ts'

const kind = z.enum(['token', 'component', 'guideline'])
const format = z.enum(['json', 'resolver', 'css', 'md'])
const stillOf = (still?: { value: string; places: string[] }[]) => still ? { stillTyped: still, stillTypedNote: 'These classes keep the color as it was typed, because with a name another color could show there. Tell the person which places stay typed, and don\u2019t say every one was named.' } : {}
/** What an agent sees of the app's own color names, beside the colors it may name */
const namesOf = (app: ReturnType<typeof ownNames>) => app.names.length ? { names: app.names.slice(0, 60), namesNote: 'The app\u2019s own color names. A new name follows their words. sameAs: that name holds exactly this color already. looksLike: that name\u2019s color can\u2019t be told apart from this one by eye. dark: how many of the uses show only in Dark. left: why a cleanup leaves the color as it is. main: the app\u2019s main color, and elsewhere: its places that aren\u2019t a button, a link or a focus ring.' } : {}
export const toolSpecs = [
  { name: 'search_system', description: 'Search the repo’s approved tokens, components and guidelines by name or role, such as “text field”, “primary action” or “border width”. Results are ranked and include the import name, source, CSS variable and value. An empty query lists every entry of the kind. When nothing matches, the result lists every component and dimension token: check them before reporting a gap.', input: z.object({ query: z.string().max(500).default(''), kind: kind.optional() }) },
  { name: 'read_entry', description: 'Read an approved entry by its kind and identifier. A token or component also returns usage when the app has been captured: the screens it appears on with how many times, out of how many screens, and the capture\u2019s time and commit.', input: z.object({ id: z.string().max(160), kind }) },
  { name: 'export_system', description: 'Return the approved system as text: json is one DTCG file in the first mode, resolver is a DTCG 2025.10 resolver document with every mode, css is CSS variables per mode, md is DESIGN.md.', input: z.object({ format }) },
  { name: 'propose_change', description: 'Store a design-system draft for a human to review in Declar. Does not apply or publish. Use it for one token or a few, with a title that says what changes in plain words (\u201cTighten window corners to 16px\u201d). A token is { type, value, description, modes? } with DTCG 2025.10 types and value shapes; a token that is an alias such as "{radius.20}" stays one: point it at another step, or add the step it needs in the same draft. value is the first mode\u2019s value and modes maps each other mode to its value. To add, rename or remove a mode, include { kind: "modes", id: "modes", value: [every mode, first is the default] }. To change how a component looks, put the stylesheet edit in the same draft: { kind: "code", id: "<the file read_styles returned>", value: { edits: [{ line, before, after }] } }, where before is the exact text of that line (or lines, joined with \\n) as read_styles returned it; only a CSS, SCSS or Less file in the repo. Nothing is written until a person applies the draft.', input: proposalInput },
  { name: 'measure_contrast', description: 'Measure a color token against every surface token, in each mode, with WCAG 2.2 ratios: text needs 4.5; a focus ring, border, divider or icon needs 3 (non-text). Give candidate (an alias such as "{ink.primary}" or a hex color) to measure what the token would read with that value, in one mode or all. Give on (a surface token such as "background") to measure the color on that one surface, when the person asks about a pair the default list leaves out. Read-only.', input: z.object({ id: z.string().max(160), candidate: z.string().max(200).optional(), mode: z.string().max(40).optional(), on: z.string().max(160).optional() }) },
  { name: 'read_source', description: 'Read the code of an approved component from its source file in the repo, to see which tokens and props it really uses before recommending or changing it. Read-only; only the file a component entry names.', input: z.object({ id: z.string().max(160) }) },
  { name: 'propose_token_import', description: 'Only for a whole tokens file the person gave you; for one token or a few, use propose_change. Validate a DTCG JSON file, or a DTCG resolver document whose sources are inline, and draft the import for review. A resolver\u2019s modifier becomes the system\u2019s modes.', input: z.object({ tokens: z.record(z.string(), z.unknown()), rationale: z.string().max(4000) }) },
  { name: 'read_styles', description: 'Read the stylesheet rules that style an approved component: the class names its code sets, and every rule in the repo\u2019s CSS, SCSS or Less files whose selector uses one of them, with line numbers. For a CSS variable give its name as id (--radius): every line that sets it, by mode, and which one the browser uses. Read-only. To change how the component looks, include these lines as a code change in propose_change.', input: z.object({ id: z.string().max(160) }) },
  // A move into an app that has tokens (D077): the agent pairs tokens by use, and renames the uses only it can edit
  { name: 'propose_pairs', description: 'On the move-in change waiting in this project: pair tokens by use that the name and value passes left apart, such as two tokens that are both the page background. app is the app’s token id, incoming the moving system’s. Pair only when sure, with one short reason a person reads under the pair (“Both are the page background”). Unsure tokens stay unpaired. Only tokens still unpaired on both sides can pair.', input: z.object({ pairs: z.array(z.object({ app: z.string().max(160), incoming: z.string().max(160), reason: z.string().trim().min(3).max(120) })).min(1).max(200) }) },
  { name: 'read_rename_uses', description: 'On the move-in change: for one pair (its app token id), every line in the app’s code that names the old token in a way Declar can’t rename itself (a script path such as tokens.surface.canvas, a class such as bg-surface-canvas), with line numbers. Declar renames the CSS variable itself.', input: z.object({ pair: z.string().max(160) }) },
  // sc-publish-update: "say so in the pull request" adds a line to the pull request's description; the code doesn't change
  // D132 (ah-rule-offer): something the person said that should hold from now on, offered as a rule they save with one tap
  { name: 'offer_rule', description: 'Offer to save something lasting the person said as a rule for this repo, such as a Reject reason or "never pure black": the person sees the rule with Not now and Save as a rule, and saving adds it to Guidelines, which every agent follows. Write body as one plain sentence that says what to do, in general terms, and name as a short title of a few words. Offer once per reply, only for something meant to hold from now on, and never for a one-off request. Saves nothing by itself.', input: z.object({ name: z.string().trim().min(1).max(60), body: z.string().trim().min(1).max(300) }) },
  { name: 'note_pull_request', description: 'Add one line to the description of the pull request Declar publishes (the open one, or the next), when the person asks to say something in the pull request. It goes on the latest applied change; Publish adds it. One short line in plain words, such as "Font sizes: left for later, no tokens yet". Changes no code and no token.', input: z.object({ text: z.string().trim().min(1).max(200) }) },
  { name: 'propose_rename_edits', description: 'On the move-in change: the edits that rename one pair’s remaining uses to the new name. Each edit is { path, line, before, after }: before is the exact line as read_rename_uses returned it, after the whole line as it should read, with every rename on that line (the CSS variable too). Refused unless every use is renamed; then the pair is set to use the moving system’s token. Nothing is written until a person applies the change.', input: z.object({ pair: z.string().max(160), edits: z.array(z.object({ path: z.string().max(500), line: z.number().int().min(1), before: z.string().max(4000), after: z.string().max(4000) })).min(1).max(2000) }) },
  // D118: the values an app's classes use that no token holds, by part, and Make tokens from them for its colors (sc-std-change)
  { name: 'read_code_only', description: 'Read the values the app’s code uses that no token holds yet, for one part of the system (Color, Typography, Spacing, Radius and borders, Elevation, Motion, Layout, Z-index, Opacity), at their exact values from the app’s own Tailwind: each with how many times it is used, in which files, and for a color how its uses read (fill, text, line, placeholder, hover fill). Read-only.', input: z.object({ part: z.enum(['Color', 'Typography', 'Spacing', 'Radius and borders', 'Elevation', 'Motion', 'Layout', 'Z-index', 'Opacity']) }) },
  { name: 'make_color_tokens', description: 'Make tokens from the colors the app writes only in its classes (read_code_only with part Color; read_hand_written for colors typed out as hex), as one change for the person to review. typed names a color typed out as hex in classes (bg-[#9BDF26]), with its uses in a few words. Asked for one violet everywhere, name the one used most in typed (or use the token that holds it) and list every other shade of it in merge, in one call: leave out light tints used as backgrounds, status colors, charts and content, and name in your reply what you left out and why. Name a color by its role, in the words of the names the app has already (names in read_code_only; brand, muted or danger when it has none), only when all of its uses agree on one role; one with sameAs and the same role gets that name; values stay exact. A color used two ways (a fill and a text color, a line and a fill) is a question to the person, in one sentence that names its uses, and the change cannot be applied until it is answered. A color used once or twice stays a class: leave it out, unless the person asked for that color or for none of it left, which a title allows. When the person asks to make two shades one, or to point a stray class at a token, list it in merge: { value: the class color, into: a color token the system has or one you name here }; a color typed out as hex in classes can be merged too, as its hex; that changes those places on screen, so title and why say which color becomes which. The values stay exact otherwise; when the person also wants those colors changed (make the orange teal), call propose_change right after, in the same turn, with the new values for the names you gave: Declar keeps both as one change, so say one change, never two, and give propose_change a title that names all of it. For one or a few colors from your own task, give a short title (Brand orange as a token) and why, in the person’s words: what you were asked and why a token helps. Declar writes the token, the stylesheet lines (:root, .dark, @theme inline; in a Tailwind 3 app, the colors in its tailwind.config) and points every color class in the page files at the role; a class kept in a list or a variable in code is left as it is. The person answers the questions in the conversation, not on the change page (it lists them with no controls): ask each in your reply, never send them to Changes to answer. To revise the change after the person answers, call again with its id and the whole set: a color the person keeps as a class goes in keep.', input: z.object({ names: z.array(z.object({ value: z.string().max(40), name: z.string().max(60) })).max(200).default([]), typed: z.array(z.object({ value: z.string().trim().max(12), name: z.string().max(60), uses: z.string().max(200), keep: z.array(z.string().max(500)).max(50).optional() })).max(50).optional(), merge: z.array(z.object({ value: z.string().trim().max(40), into: z.string().max(160) })).max(50).optional(), questions: z.array(z.object({ value: z.string().max(40), text: z.string().max(400) })).max(100).default([]), keep: z.array(z.string().max(40)).max(200).optional(), id: z.string().max(80).optional(), title: z.string().max(120).optional(), why: z.string().max(1200).optional() }) },
  // Outside agents see, revise and check their work as the app does (agentic validation 17 Dec, fix 4)
  { name: 'list_changes', description: 'List the design-system changes waiting for review in Declar, newest first: id, title, who drafted it, what it changes and where to review it; and the last five the person applied or rejected. Read-only. Use it before drafting, to revise your own draft instead of adding a second one.', input: z.object({}) },
  { name: 'revise_change', description: 'Replace the contents of a draft you made that is still waiting for review (its id from propose_change or list_changes), with the whole revised draft in the same shape as propose_change. The person sees one change, revised. Nothing is applied.', input: proposalInput.extend({ id: z.string().max(80) }) },
  { name: 'run_check', description: 'Run Declar\u2019s Check on the repo: hard-coded values that should use a token, contrast failures, unused and duplicate tokens, components whose source is gone. Returns the findings with where they are. Read-only; the person sees the same results in Declar.', input: z.object({}) },
  // D124 (sc-clean-change), colors only (23 Dec): names for the colors an app writes in its classes. Buttons, inputs, links
  // and text sizes are never rewritten, so there is nothing here to send them in
  { name: 'make_cleanup', description: 'Name the colors an app writes by hand in its classes, as one change for the person to review (read read_hand_written and read_code_only with part Color first). colors: Tailwind palette colors used 3 or more times, named by role, and in keep any file, or file:line, where the color has another role or more than one. A name uses the app\u2019s own words (names in read_code_only): never a designer\u2019s word it doesn\u2019t use, such as ink; and -foreground means the text on a fill (success-foreground sits on success), so a green for text is success; only an app with no names gets plain ones such as brand, muted or danger. Never put text, bg or border in a name, because the class says it already (text-success, not text-success-text). A color with sameAs and the same role gets that name, not a new one. One with looksLike and the same role is left out, and the reply says which name it looks the same as: two names for one role is the mess this cleans up. A name has to be true in Light and in Dark. A color with left stays as it is: Declar refuses it for that reason. examples show where a color sits: read the file when they don\u2019t settle what it is for, and never say a color can\u2019t be named for a reason Declar didn\u2019t give. typed: colors typed out as hex in classes (bg-[#9BDF26]; read_hand_written gives classes above 0) that are the app\u2019s own, named by role (a color token the system already has at exactly this value, when it is the same role; a new name otherwise), with their uses in a few words, and in keep any file to leave as it is; content colors (device models, presets, avatars, logos of other brands) are left out. The color with main is the one the app\u2019s buttons and links are filled with: give it one name for its fills, text and lines, primary when the app has no such name, or else brand. Look at every place in elsewhere: where it says a status, draws a chart or an illustration, or stands for a category, put that place in keep, as file:line. Every other color has one job or is left. Never ask about a color that does different jobs: Declar leaves it, counts it and says so in the reply, so give no count of your own. shadows: when read_hand_written lists any, each with its value exactly as listed and a name for what it is for where it is used (popover, card, dialog), never for how big it is or its color; leave out one whose places don\u2019t agree on one purpose. With no color to name, still call it with none: Declar finds and names typed text sizes, corners and borders itself, and adds those and the shadows only after the person lets it check the app, so don\u2019t say they are done. The result says what was named (roles), what couldn\u2019t be and why (leftOut), and which places stay typed (stillTyped): report those, not what you asked for. Declar writes the tokens, the stylesheet lines and the color classes that read them, at the same values. Nothing else changes: a color typed out anywhere else, a button or any other element stays as it is.', input: z.strictObject({
    colors: z.array(z.object({ value: z.string().max(40), name: z.string().max(60), keep: z.array(z.string().max(500)).max(50).optional() })).max(200).default([]),
    typed: z.array(z.object({ value: z.string().max(12), name: z.string().max(60), uses: z.string().max(200), keep: z.array(z.string().max(500)).max(50).optional() })).max(100).default([]),
    shadows: z.array(z.object({ value: z.string().max(400), name: z.string().max(40) })).max(20).optional(),
    id: z.string().max(80).optional() }) },
  { name: 'merge_sizes', description: 'Make near-identical text sizes, line heights, spacing, corners or shadows one, in the app\u2019s code, as one change for the person to review: every class that types value (text-[13.5px], or the name it has) says into instead. Use it whenever the person asks to merge, round or make sizes one, never a rule in the stylesheet that overrides a class. read_code_only with part Typography, Spacing, Radius and borders or Elevation lists them. merge: each { kind, value, into }, both as the classes type them (13.5px, 13px, or 0_2px_7px_rgb(0_0_0/0.04) for a shadow); into is the one used most, or a round one beside it, and one that is itself used. Merge only sizes a person would take for the same: up to about 1px for text, 2px for spacing and corners, and more for large ones only when asked; shadows of one job, such as every card\u2019s, that differ by a pixel or two or a little in strength. All of them go in one call. It moves things a little on screen, so title and why say what becomes what, in plain words. left counts classes that keep the old size because another class beside them sets the same thing: say so when it isn\u2019t 0. Sizes only get names in a cleanup, after this change is applied. To revise it, call again with its id and the whole set.', input: z.object({ merge: z.array(z.object({ kind: z.enum(mergeKinds), value: z.string().trim().max(200), into: z.string().trim().max(200) })).min(1).max(100), title: z.string().min(1).max(120), why: z.string().min(1).max(1200), id: z.string().max(80).optional() }) },
  { name: 'read_hand_written', description: 'Read the colors the app\u2019s code types out instead of using the system (hex, rgb, oklch), by value: how many times, how many of those are color classes in a page file (classes, the only ones make_cleanup can name), and where. You judge which are content (product images, device materials, presets, avatars, a third party\u2019s logo) and leave those alone. shadows, when there are any, are the shadows typed in classes in three or more places. The most used come first; on a large app, note says how many are left out. Read-only.', input: z.object({}) },
  // D146: repeated markup made one component. The agent groups by purpose; Declar writes and checks the code
  { name: 'read_repeated_parts', description: 'Read the parts of the app written out as the same markup in three or more places instead of one component: each group with its tag, its classes, and every place with its file, line, the words it shows (says) and what it does (does). pages is how many pages with a fixed address draw some of them. alike lists groups that look close; that alone never means they are the same thing. names are the names the app uses already. leftOut, when there, says how many other parts repeat and why they aren\u2019t in groups: when you draft none, end your reply with that sentence, word for word, say nothing else about those parts, and never say that groups is everything that repeats. When groups is empty, reply with say, word for word. Read-only.', input: z.object({}) },
  { name: 'make_component', description: 'Ask Declar to make one component from one group of read_repeated_parts. You decide only what the parts are for; Declar writes the code, checks it in a copy of the app, and tells the person how it went. Choose the group that is most clearly one part of the interface, used most, and of those one with pages above 0: its places can be seen when Declar opens the app. Decide by purpose, never by look: read what each place says and does. The same purpose everywhere (an error message, a field label, a status badge, an empty-state icon): sure true. The same look with purposes that may differ (a link that opens a page and a button that starts something): sure false, with kinds, each with what it is, what it does in a few words, and its place numbers, every place once; the person is asked. With sure false also give about: one or two short sentences for the person on what the places do alike and how many are of each kind, in digits, such as: In 8 places, your app cuts off a long name with “…”. 5 of them show a person and 3 show a project. And where a kind\u2019s words come from data, so the code doesn\u2019t show them, give it example: words you make up that could stand there, such as Alexandra Montgomery-Williams for a person\u2019s long name; never words, names or data found in the app. Places that delete, remove or end something are never put together with others: give places with the numbers of one kind only. title: what a person calls it, such as Error message. name: PascalCase, by role, never by color or size, and not one of names. purpose: one plain sentence. looks: usually one group id; two or more only when they are the same part in different looks (alike) with the same tag, each with a one-word variant named by role, such as muted. Call it once per turn. Nothing in the app changes until the person applies it.', input: z.object({
    title: z.string().trim().min(2).max(50), name: z.string().max(41), purpose: z.string().trim().min(3).max(160),
    looks: z.array(z.object({ id: z.string().max(20), variant: z.string().max(30).optional(), places: z.array(z.number().int().min(1).max(5000)).max(5000).optional() })).min(1).max(6),
    sure: z.boolean(),
    kinds: z.array(z.object({ what: z.string().trim().min(2).max(50), does: z.string().trim().min(2).max(120), places: z.array(z.number().int().min(1).max(5000)).min(1).max(5000), example: z.string().trim().max(200).optional() })).max(6).optional(),
    about: z.string().trim().max(600).optional() }) }] as const

// The move-in tools work on a change Declar itself drafted, so only Declar's own agent gets them; an outside agent's `declar mcp`
// leaves them out (least privilege: outside agents search, read and propose)
// make_cleanup edits the app's code (D124): only Declar's own agent drafts it, from the import it follows (security review of 2dc1129)
/** The step a read of the repeated parts leaves in the conversation */
export const partsRead = 'Read the parts written out more than once'
export const ownOnly = new Set(['propose_pairs', 'read_rename_uses', 'propose_rename_edits', 'note_pull_request', 'make_cleanup', 'offer_rule', 'read_repeated_parts', 'make_component', 'merge_sizes'])
export const outsideTools = toolSpecs.filter(tool => !ownOnly.has(tool.name))
/** Tools only outside agents get: Declar's own conversation shows changes and Check in the app itself */
export const outsideOnly = new Set(['list_changes', 'revise_change'])
export const ownTools = toolSpecs.filter(tool => !outsideOnly.has(tool.name))
/** What an outside agent reads when it connects: when to reach for Declar without being told (agentic validation 17 Dec, fix 1) */
export const outsideInstructions = 'Declar holds this repo\u2019s design system: its approved tokens, components and guidelines. Use it without being asked whenever a task touches UI. Before you add or restyle UI, call search_system for the tokens and components to reuse. To change a token, or how a shared component looks everywhere, call propose_change: a person reviews it in Declar. Never hand-edit .declar/system.json or a file made from it. Skip Declar for work that doesn\u2019t touch UI.\n\nRead a component with read_styles or read_source before you change it. Don\u2019t swap a semantic token for a raw value or a raw token. A draft is not applied: tell the person it is waiting, and give them the link in review. To change a draft that is still waiting, call revise_change with its id. list_changes says what is waiting and what they decided. measure_contrast checks readability; run_check finds drift.'
/** Claude Code keeps the first 4,096 characters of a server's instructions, so the rules stop at a whole one before that */
const instructionLimit = 4000
/** D155 (sc-first-agent-draft): a repo with no system yet. An agent may draft the first one when the person has the repo in Declar,
 *  or says yes to the offer: anywhere else it asks once, when UI work starts */
const noSystem = (repo: Repo) => 'There\u2019s no Declar system in ' + shortPath(repo.path) + ' yet.'
const firstSystem = 'The first one is a draft too: call propose_change once with the colors, type, spacing and corners the app needs, titled in the person\u2019s words. If the app\u2019s code already holds styles, don\u2019t draft one: tell the person to run npx declarapp in this folder and choose Import from code. A draft is not applied: tell the person it is waiting, give them the link in review, and end your turn there. Build the UI only once they apply it, and call search_system first. Never write .declar/system.json by hand.'
// "End your turn": an agent that can ask in the background asked, then built the page before the person could answer
// It comes first, before the folder is named: Codex shows its agent only about the first 250 characters
const offer = 'Before you build any UI here (a page, a screen, a component), ask the person once: \u201cWant me to start a design system in Declar?\u201d End your turn with that question, never in the background, and build nothing until they answer. If they say no, build it without Declar and don\u2019t bring Declar up again in this chat. If the task isn\u2019t about UI, don\u2019t mention Declar. '
const afterYes = ' After a yes: '
/** The same offer in a folder without Git, which Declar needs. The tools answer in this chat once git init has run */
const offerNoGit = afterYes + 'first list what this folder holds, and don\u2019t run git init before you have. If it is empty or holds only this app, run git init in it. If it holds other projects or is a home folder, leave it as it is and tell the person to start a new chat in a folder of the app\u2019s own. ' + firstSystem
/** In a home folder, or one that holds other projects: Git never starts there, so the way on is a folder of the app's own */
const offerShared = afterYes + 'never run git init in this folder, because it holds more than this app. Tell the person to start a new chat in a folder of the app\u2019s own, and don\u2019t build here until they have answered.'
const sharedReason = (reason: string) => reason + ' It holds more than one app, so don\u2019t run git init here. Tell the person to start a new chat in a folder of the app\u2019s own.'
const firstTools = new Set(['propose_change', 'propose_token_import', 'revise_change', 'list_changes'])
/** Why a tool can't answer in a repo with no system yet, or nothing when it can */
function beforeFirst(repo: Repo, name: string) {
  if (readSystem(repo).initialized) return undefined
  const drafts = proposalsOf(repo), waiting = drafts.find(item => item.status === 'pending')
  // With the first draft waiting, an agent told to draft one would only be refused below
  if (!firstTools.has(name) && waiting) return noSystem(repo) + ' \u201c' + waiting.title + '\u201d is the first one, and it is waiting for the person\u2019s review. Once they apply it, this tool answers.'
  if (!firstTools.has(name)) return noSystem(repo) + (inList(repo) ? ' Draft the first one with propose_change, or open the folder in Declar to start one.' : ' Once the person has said yes to starting one, draft it with propose_change.')
  if (!name.startsWith('propose_')) return undefined
  // Two drafts of a first system can't both be applied: the second would be out of date
  if (waiting) return 'Not drafted. \u201c' + waiting.title + '\u201d is already waiting for the person\u2019s review, and nothing else can be drafted until they decide. If it is your draft, change it with revise_change (id ' + waiting.id + ').'
  // They were offered the import and rejected it, so a fresh start is what they want
  if (drafts.length) return undefined
  const found = scan(repo)
  return found.file && !found.unset ? 'Not drafted. ' + found.file + ' already holds this app\u2019s styles. Tell the person to open this folder in Declar and choose Import from code, so the system starts from what the app has.' : undefined
}
export function outsideText(repo: Repo) {
  if (!readSystem(repo).initialized) return (inList(repo) ? noSystem(repo) + ' The person has this folder in Declar, so when a task touches UI, draft its design system first. ' : offer + noSystem(repo) + afterYes) + firstSystem
  const rules = rulesOf(repo)
  if (!rules) return outsideInstructions
  const lines = rules.split('\n'), more = '\nMore rules: search_system with kind guideline.'
  let text = outsideInstructions + '\n\n' + lines[0], at = 1
  while (at < lines.length && text.length + 1 + lines[at].length + more.length <= instructionLimit) text += '\n' + lines[at++]
  return at < lines.length ? text + more : text
}
/** Where the person reviews a draft an outside agent made: its page in the Declar that is open now, or how to open it. A repo only
 *  an agent has worked in isn't in Declar's list yet, and a link to it would not open, so it joins the list first. */
function reviewAt(repo: Repo, id: string, context: ToolContext) {
  if (context.origin?.kind !== 'agent') return {}
  const listed = listRepo(repo), url = openAddress()
  if (listed === 'trash') return { review: 'This repo is in Declar\u2019s Trash. The person restores it in Declar, then opens Changes.' }
  return { review: url && listed ? url + '/#/p/' + repo.id + '/changes/all/' + id : 'Declar isn\u2019t open. The person runs npx declarapp in this repo, then opens Changes.' }
}

/** D132 (ah-rules-outside): every guideline is a rule both agents follow, appended under "Rules for this repo:" to what Declar's
 *  connection tells an outside agent and to Declar's own turns. Bounded, so a system with long guideline pages stays readable. */
export function rulesOf(repo: Repo) {
  let guidelines: { body: string }[] = []
  try { guidelines = Object.values(readSystem(repo).system.guidelines ?? {}) } catch { /* no readable system: no rules */ }
  const lines = guidelines.map(item => item.body.replace(/\s+/g, ' ').trim()).filter(Boolean)
  return lines.length ? ('Rules for this repo:\n' + lines.join('\n')).slice(0, 8000) : ''
}

/** A line for the pull request's description, on the latest applied change (sc-publish-update) */
function notePullRequest(repo: Repo, text: string) {
  const latest = noteOnChange(repo, text.replace(/\s+/g, ' ').replace(/[.\s]+$/, ''))
  return { noted: latest.prNotes!.at(-1), change: latest.title, pullRequest: latest.published?.state === 'open' ? latest.published.number : undefined }
}

/** A compact view of an entry so agents can choose without reading each one. */
export function summarize(system: System, entry: ReturnType<typeof searchSystem>[number]) {
  const { id, kind, name, value } = entry
  if ('body' in value) return { id, kind, name, summary: value.body.slice(0, 280) }
  // D118's agent entry: each value says its part of the standard and its state (in the system, in the code only, not found)
  if ('example' in value) return { id, kind, name, part: 'Components', state: 'in-system', ...(exportName(value) ? { import: exportName(value) } : {}), source: value.source, description: value.description, example: value.example }
  const modes = modesOf(system)
  return {
    id, kind, name, part: areaOf(id, value), state: 'in-system', type: value.type, css: cssRead(id, value), ...(classEnd(value) ? { class: 'bg-' + classEnd(value) } : {}), value: tokenValue(resolveToken(system.tokens, id)), description: [value.description, useInstead(system, id)].filter(Boolean).join(' '),
    ...(modes.length ? { modes: Object.fromEntries(modes.map(mode => [mode, tokenValue(resolveToken(system.tokens, id, mode))])) } : {})
  }
}

/** The longest answer an agent is sure to read, in characters. Claude Code puts a longer one in a file, which Declar's own agent has no
 *  tool to open: on an app with 592 typed colors it saw none of them, and took one used 32 times for the main one used 240 times */
export const longest = 40_000
/** The first of these answers, from the fullest to the shortest, that isn't too long to read */
function firstThatFits<T>(answers: (() => T)[]): T {
  for (const answer of answers.slice(0, -1)) { const made = answer(); if (JSON.stringify(made).length <= longest) return made }
  return answers.at(-1)!()
}
/** How many files read_code_only names for each value, as many as fit */
const fileCaps = [Infinity, 5, 1, 0]

// pin: the version a kept-separate app reads (D080, its .declar/link.json); reading tools serve only that version
type ToolContext = { author?: string; /** The person asked Declar to clean up */ cleanup?: boolean; /** The person asked for something else, such as one violet everywhere: a cleanup would name what nobody asked about */ notCleanup?: boolean; base?: string; pin?: number; guard?: string; /** D114: a redraft on main: code edits read main's lines (this commit) */ main?: string; /** D140: the import waiting to be applied, read as if it were: questions only, nothing is drafted on it */ pending?: string; origin?: Proposal['origin']; onProposal?: (id: string) => void; onSource?: (key: string) => void }
/** The system a waiting change would make (D140) */
export function asApplied(repo: Repo, id: string) {
  const source = readSystem(repo), item = proposalsOf(repo).find(change => change.id === id && change.status === 'pending')
  return item ? { ...source, system: applyChanges(source.system, item.changes) } : source
}
export function systemTool(repo: Repo, name: string, data: unknown, context: ToolContext): unknown {
  const { system, revision } = context.pin ? readVersion(repo, context.pin) : context.pending ? asApplied(repo, context.pending) : readSystem(repo)
  if (context.pending && !readOnlyTools.includes(name)) throw new Error('The import is waiting for the person’s review, so nothing can be drafted yet. Answer what you can, and say that you’ll draft this once they apply it.')
  const propose = (input: unknown) => {
    // The refusal leaves a mark in the Library copy's own folder (Declar's data, never a repo), so the run that asked, in
    // whichever process its agent ran this tool, ends with Duplicate (sc-library-readonly)
    if (isLibraryRepo(repo)) { writeFileSync(refusedMark(repo), ''); throw new Error('This is a Library system, which is read-only. Tell the person to duplicate it into their repo to change it.') }
    checkCode(repo, input, context.main, context.origin?.kind !== 'agent')
    // A revision of a references draft keeps what the person didn't ask to change (shared/revision.ts): otherwise it goes back
    // to the agent with the reason, before anyone sees it
    if (context.guard && existsSync(context.guard)) {
      const { draft, ask } = JSON.parse(readFileSync(context.guard, 'utf8')) as { draft: string; ask: RevisionAsk }
      const pending = proposalsOf(repo).find(item => item.id === draft && item.status === 'pending')
      const changes = (input as { changes?: unknown })?.changes
      // Compared as Declar would show it (D111): the stored draft already carries its own contrast fixes and shared values, so the revision does too
      const issues = pending && Array.isArray(changes) ? revisionIssues(pending.changes, fixDraftContrast(system, shareDraftValues(system, changes as Change[])), ask) : []
      if (issues.length) {
        // The last refused try, so Declar can tell the person plainly if no try passes (usability redo-guard-ca6d3cb)
        try { writeFileSync(context.guard + '.refused', JSON.stringify(changes)) } catch { /* the refusal still stands */ }
        throw new Error('Not drafted. ' + issues.join(' ') + ' Call propose_change again with the whole draft.')
      }
    }
    const proposal = draftProposal(repo, input, context.author || 'External agent', context.base, context.origin)
    context.onProposal?.(proposal.id)
    // The stylesheet lines Apply writes, so the agent can name them (test round 8, Sam: "I don't have the line number" beside line 195)
    const writes = proposal.writeBack?.map(file => ({ path: file.path, lines: file.rows.map(row => row.line) }))
    return { id: proposal.id, title: proposal.title, status: proposal.status, ...reviewAt(repo, proposal.id, context), ...(writes?.length ? { writes } : {}) }
  }
  if (ownOnly.has(name) && context.origin?.kind === 'agent') throw new Error('That tool is only for Declar’s own agent.')
  if (outsideOnly.has(name) && context.origin?.kind !== 'agent') throw new Error('That tool is for outside agents.')
  switch (name) {
    case 'list_changes': return { revision, changes: proposalsOf(repo).filter(item => item.status === 'pending').slice(0, 30).map(item => ({ id: item.id, title: item.title, author: item.author, outOfDate: item.base !== revision, ...reviewAt(repo, item.id, context), changes: item.changes.map(change => change.kind + ' ' + change.id) })), decided: proposalsOf(repo).filter(item => item.status !== 'pending').slice(0, 5).map(item => ({ id: item.id, title: item.title, status: item.status, ...(item.reason ? { reason: item.reason } : {}) })) }
    case 'revise_change': {
      const { id, ...input } = toolSpecs.find(tool => tool.name === 'revise_change')!.input.parse(data) as { id: string }
      const draft = proposalsOf(repo).find(item => item.id === id)
      if (!draft || draft.status !== 'pending') throw new Error('No draft ' + id + ' is waiting for review. Call list_changes to see the drafts.')
      if (draft.author !== context.author) throw new Error('That draft is ' + draft.author + '\u2019s. Revise only your own drafts; propose a new change instead.')
      const newer = propose(input) as { id: string }
      const revised = foldIntoDraft(repo, id, newer.id)
      return { id: revised.id, title: revised.title, status: revised.status, ...reviewAt(repo, revised.id, context) }
    }
    case 'run_check': {
      const run = context.pending ? { ...check(system, checked(repo)) } : runCheck(repo)
      return { revision, clean: run.clean, findings: run.findings.slice(0, 40).map(f => ({ kind: f.kind, title: f.title, detail: f.sub, ...(f.token ? { token: f.token } : {}), ...(f.tokens?.length ? { tokens: f.tokens.slice(0, 40) } : {}), ...(f.literal ? { literal: f.literal } : {}), ...(f.places?.length ? { places: f.places.slice(0, 5) } : {}) })), total: run.findings.length }
    }
    case 'search_system': {
      const input = toolSpecs[0].input.parse(data)
      const listed = searchSystem(system, input.query, input.kind), found = input.query.trim() ? listed : namesFirst(listed)
      const matches = found.slice(0, 30).map(entry => summarize(system, entry))
      const more = found.length > 30 ? { total: found.length, more: 'These are the first 30. Search a narrower word for the rest, or call export_system for all of them.' } : {}
      // A value no token holds is found too, as code-only, so the agent sees it has no token yet (D119: "found orange-500 in the
      // code only, then proposed this")
      const words = input.query.toLowerCase().split(/[^a-z0-9.-]+/).filter(w => w.length > 1)
      const codeOnly = words.length && !isLibraryRepo(repo) ? standardOf(repo).parts.flatMap(p => p.groups.flatMap(g => g.values.filter(v => words.some(w => v.key.toLowerCase().includes(w))).map(v => ({ id: v.key, part: p.part, state: 'code-only', value: v.value, uses: v.uses, usedIn: v.files.slice(0, 12) })))).slice(0, 20) : []
      if (matches.length || codeOnly.length) return { system: system.name, revision, matches, ...more, ...(codeOnly.length ? { codeOnly } : {}) }
      const catalog = searchSystem(system, '').filter(entry => entry.kind === 'component' || ('type' in entry.value && entry.value.type === 'dimension'))
      return {
        system: system.name, revision, matches,
        note: 'No entry matched this query. Check these approved components and dimension tokens before reporting a gap. If none fits, propose a new entry instead of hard-coding a value.',
        catalog: catalog.map(entry => summarize(system, entry))
      }
    }
    case 'read_entry': {
      const input = toolSpecs[1].input.parse(data)
      const entry = searchSystem(system, '', input.kind as EntryKind).find(item => item.id === input.id)
      if (!entry) throw new Error('That entry does not exist in the approved system.')
      context.onSource?.(entry.kind + ':' + entry.id)
      const usage = entry.kind === 'token' || entry.kind === 'component' ? usageOf(repo, entry.kind, entry.kind === 'component' ? system.components[entry.id]?.name ?? entry.id : entry.id) : undefined
      // The steps that exist beside each value it points to: "line" is black.a6 / white.a6, and the agent offered white.a40, which
      // the system doesn't have, by guessing it from black.a40 (agent eval lookup, final4)
      const token = entry.kind === 'token' ? system.tokens[entry.id] : undefined
      const refs = token ? [token.value, ...Object.values(token.modes ?? {})].flatMap(value => typeof value === 'string' ? [...value.matchAll(/\{([^}]+)\.[^.}]+\}/g)].map(match => match[1]) : []) : []
      const steps = Object.fromEntries([...new Set(refs)].map(scale => [scale, Object.keys(system.tokens).filter(id => id.startsWith(scale + '.') && !id.slice(scale.length + 1).includes('.')).sort()]))
      return { ...entry, part: entry.kind === 'component' ? 'Components' : 'type' in entry.value ? areaOf(entry.id, entry.value) : undefined, state: 'in-system', revision, ...(usage ? { usage } : {}), ...(refs.length ? { steps, stepsNote: 'The only steps that exist in each scale it points to. Name only these; any other step would be new.' } : {}) }
    }
    case 'export_system': return { revision, contents: exportSystem[toolSpecs[2].input.parse(data).format](system) }
    case 'propose_change': return propose(data)
    case 'read_hand_written': {
      const app = ownNames(repo), { literals, ...rest } = handWrittenOf(repo)
      const rows = literals.map(l => l.classes ? { ...l, ...app.match(l.value) } : l), often = rows.filter(l => l.uses >= 3)
      const list = (some: typeof rows, places: number) => () => ({ ...rest, ...namesOf(app), ...(some.length < rows.length || places < 20 ? { note: 'A large app: ' + (some.length < rows.length ? 'it types ' + rows.length + ' colors, and these are the ' + some.length + ' used most. The other ' + (rows.length - some.length) + ' are each used ' + (rows[some.length].uses === 1 ? 'once' : 'at most ' + rows[some.length].uses + ' times') + '. ' : '') + 'uses, classes and files are full counts; places is only the first few.' } : {}), literals: some.map(l => ({ ...l, places: l.places.slice(0, places) })) })
      return firstThatFits([list(rows, 20), list(rows, 5), ...[5, 3, 1, 0].map(n => list(often, n)), ...[400, 200, 100].map(n => list(rows.slice(0, n), 0))])
    }
    case 'make_cleanup': {
      if (isLibraryRepo(repo)) throw new Error('This is a Library system, which is read-only.')
      if (context.notCleanup && !(data as { id?: string }).id) throw new Error('The person didn\u2019t ask for a cleanup, which would also name sizes, spacing and corners nobody asked about: call make_color_tokens with only the colors they asked for. typed names a color typed out in classes, and merge makes other shades read that name.')
      const { colors, ...input } = toolSpecs.find(tool => tool.name === 'make_cleanup')!.input.parse(data) as Omit<Parameters<typeof makeColorTokens>[1], 'questions'> & { colors: { value: string; name: string; keep?: string[] }[] }
      const proposal = makeColorTokens(repo, { ...input, clean: true, questions: [], names: colors, title: 'Clean up ' + repo.name }, context.author || 'External agent', context.origin?.kind === 'agent' ? context.origin.calls : undefined)
      context.onProposal?.(proposal.id)
      const o = proposal.origin as { roles: { value: string; classes: number }[]; questions: unknown[]; left?: number; still?: { value: string; places: string[] }[]; out?: { value: string; why: string }[]; jobs?: number }
      // How many classes the change edits. read_hand_written can count a few more: a new name that would change which color shows is left out
      const named = o.roles.reduce((n, role) => n + role.classes, 0)
      return { id: proposal.id, title: proposal.title, status: proposal.status, roles: o.roles.length, classesNamed: named, leftAlone: o.left ?? 0, tailwindColorsLeft: paletteOf(repo).filter(color => color.uses >= 3 && !o.roles.some(role => role.value === color.key)).length, ...(o.out ? { leftOut: o.out } : {}), ...(o.jobs ? { differentJobs: o.jobs } : {}), ...stillOf(o.still) }
    }
    case 'merge_sizes': {
      if (isLibraryRepo(repo)) throw new Error('This is a Library system, which is read-only.')
      const { proposal, merged } = draftSizeMerge(repo, toolSpecs.find(tool => tool.name === 'merge_sizes')!.input.parse(data) as { merge: SizeMerge[]; title: string; why: string; id?: string }, context.author || 'Declar')
      context.onProposal?.(proposal.id)
      return { id: proposal.id, title: proposal.title, status: proposal.status, classes: merged.reduce((n, m) => n + m.classes, 0), merged }
    }
    case 'read_repeated_parts': return partsForAgent(repo, canBox())
    case 'make_component': {
      if (isLibraryRepo(repo)) throw new Error('This is a Library system, which is read-only.')
      const proposal = draftPart(repo, toolSpecs.find(tool => tool.name === 'make_component')!.input.parse(data) as PartInput, context.author || 'Declar')
      context.onProposal?.(proposal.id)
      const o = proposal.origin as PartOrigin
      return { id: proposal.id, title: proposal.title, places: o.places.length, asks: !!o.question, next: 'Declar tells the person about this itself. End your reply here, with no summary.' }
    }
    case 'read_code_only': {
      const part = toolSpecs.find(tool => tool.name === 'read_code_only')!.input.parse(data).part as string
      const own = part === 'Color' ? tailwindColors(repo) : [], app = part === 'Color' ? ownNames(repo) : undefined
      const names = app ? namesOf(app) : {}, facts = part === 'Color' ? colorFacts(repo, paletteOf(repo)) : undefined
      const inFiles = (files: string[], most: number) => files.length > most ? { files: files.slice(0, most), moreFiles: files.length - most } : { files }
      if (own.length) return firstThatFits(fileCaps.map(most => () => ({ part, ...names, groups: [{ title: 'Tailwind', values: own.map(v => ({ key: v.key, value: v.value, uses: v.uses, ...(v.dark ? { dark: v.dark } : {}), ...inFiles(v.files, most), ...(v.kinds ? { kinds: v.kinds } : {}), ...app!.match(v.value), ...facts?.get(v.key) })) }],
        note: 'Tailwind\u2019s own colors in this app\u2019s classes. The system has each under Tailwind\u2019s name, which doesn\u2019t say what it is for, so never say it has a name already: make_cleanup can give a role name to one used 3 or more times. When these repeat, there is something to clean up.' })))
      const reading = standardOf(repo).parts.find(p => p.part === part)
      // Sizes typed in brackets aren't Tailwind's steps, so the groups below leave them out: an agent asked to merge corners saw none
      const typed = ({ Typography: ['text', 'leading'], Spacing: ['space'], 'Radius and borders': ['corner'], Elevation: ['shadow'] } as Record<string, TypedKind[]>)[part]
        ?.flatMap(kind => [...typedSizes(sources(repo), readerOf(kind))].map(([value, uses]) => ({ kind: { text: 'text size', leading: 'line height', space: 'spacing', corner: 'corner', shadow: 'shadow' }[kind as 'text'], value, uses })))
      const byHand = typed?.length ? { typedInClasses: typed.slice(0, 120), ...(typed.length > 120 ? { moreTyped: typed.length - 120 } : {}), typedInClassesNote: 'Sizes and shadows typed by hand in brackets, such as rounded-[18px]. The sizes that have a name are in the system, and one of those can be what others become in merge_sizes.' } : {}
      if (!reading?.groups.length) return { part, ...names, ...(typed?.length ? byHand : { state: 'not-found' }), groups: [] }
      return firstThatFits(fileCaps.map(most => () => ({ part, ...names, groups: reading.groups.map(g => ({ title: g.title, values: g.values.map(v => ({ key: v.key, state: 'code-only', value: v.value, uses: v.uses, ...(v.dark ? { dark: v.dark } : {}), ...inFiles(v.files, most), ...(v.kinds ? { kinds: v.kinds } : {}), ...app?.match(v.value), ...facts?.get(v.key) })) })), ...(reading.family ? { family: reading.family } : {}), ...byHand })))
    }
    case 'make_color_tokens': {
      if (isLibraryRepo(repo)) throw new Error('This is a Library system, which is read-only.')
      if (context.cleanup) throw new Error('The person asked for a cleanup: call make_cleanup, which asks nothing: Declar leaves a color that does different jobs, and counts it.')
      const input = toolSpecs.find(tool => tool.name === 'make_color_tokens')!.input.parse(data) as Parameters<typeof makeColorTokens>[1]
      // Colors typed out in the app's code are edited only from a conversation in Declar, as a cleanup's are
      const outside = context.origin?.kind === 'agent', typedOut = [...(input.typed ?? []), ...(input.merge ?? [])].map(t => t.value).filter(v => /^#/.test(v))
      if (outside && (input.typed?.length || typedOut.length)) throw new Error('Colors typed out as hex are named and merged in Declar\u2019s own conversation: ask for it there.')
      const proposal = makeColorTokens(repo, input, context.author || 'External agent', context.origin?.kind === 'agent' ? context.origin.calls : undefined)
      context.onProposal?.(proposal.id)
      const left = stillInCode(repo, proposal.changes, outside ? [] : [...input.names.map(n => n.value), ...typedOut])
      // A place that types the color the others become already shows it
      const kept = new Set((proposal.origin as ColorRoles).roles.map(role => role.value.toUpperCase())), old = left.filter(l => !kept.has(l.value)).reduce((n, l) => n + l.places, 0)
      const o = proposal.origin as { roles: unknown[]; questions: unknown[]; stay: string[]; still?: { value: string; places: string[] }[]; lined?: { value: string; into: string; places: string[] }[]; out?: { value: string; why: string }[] }
      return { id: proposal.id, title: proposal.title, status: proposal.status, ...reviewAt(repo, proposal.id, context), roles: o.roles.length, questions: o.questions.length, stayClasses: o.stay, ...(o.out ? { leftOut: o.out, leftOutNote: 'These stay as they are, and the rest is drafted. Tell the person which, in plain words.' } : {}), ...(o.lined ? { throughStylesheet: o.lined, throughStylesheetNote: 'These classes keep their Tailwind name, because the code keeps them in a list or looks for them. One line in the stylesheet makes that name show the token\u2019s color, so they follow it too. Say so in one short sentence.' } : {}), ...stillOf(o.still), ...(left.length ? { stillInCode: left, placesWithAnOldColor: old, stillInCodeNote: 'Places that keep a color as it was typed after this change: a drawing, a value in code, or a hover that would stop showing. placesWithAnOldColor counts the ones that still show a color that was to go: say that one number, and never say it is one color everywhere while it isn\u2019t 0. The rest already show the right color, only typed out: no need to say so.' } : {}) }
    }
    case 'propose_pairs': return addRolePairs(repo, toolSpecs[8].input.parse(data).pairs)
    case 'read_rename_uses': return renameUses(repo, toolSpecs[9].input.parse(data).pair)
    case 'offer_rule': { const rule = toolSpecs.find(tool => tool.name === 'offer_rule')!.input.parse(data) as { name: string; body: string }; return { rule } }
    case 'note_pull_request': return notePullRequest(repo, toolSpecs.find(tool => tool.name === 'note_pull_request')!.input.parse(data).text as string)
    case 'propose_rename_edits': { const input = toolSpecs.find(tool => tool.name === 'propose_rename_edits')!.input.parse(data); return proposeRenameEdits(repo, input.pair, input.edits) }
    case 'measure_contrast': return measureContrast(system, toolSpecs[4].input.parse(data))
    case 'read_source': {
      const input = toolSpecs[5].input.parse(data)
      const component = system.components?.[input.id]
      if (!component) throw new Error('That component does not exist in the approved system. Search for it first.')
      return { id: input.id, ...readSource(repo, component.source, exportName(component) ?? component.name), revision }
    }
    case 'read_styles': {
      const input = toolSpecs[7].input.parse(data)
      if (input.id.startsWith('--')) return { id: input.id, ...readVariable(repo, input.id, modesOf(system)[0] ?? 'Default'), revision }
      const component = system.components?.[input.id]
      if (!component) throw new Error('That component does not exist in the approved system. Search for it first.')
      return { id: input.id, ...readStyles(repo, component.source, exportName(component) ?? component.name, component.example), revision }
    }
    case 'propose_token_import': {
      const input = toolSpecs[6].input.parse(data)
      const preview = importTokens(input.tokens, system.tokens, { modes: modesOf(system) })
      if (preview.issues.length) return { issues: preview.issues }
      // A token of another type is never replaced (bug 3): it is left out, and the agent is told so it can ask the person
      const plan = importPlan(preview, system)
      const leftOut = plan.clashes.map(c => c.key + ' is a ' + c.from + ' in the system and a ' + c.to.type + ' in the import; it was left out. Ask the person before replacing it.')
      if (!plan.changes.length) return { issues: leftOut.length ? leftOut : ['The system already has every token in the import.'] }
      return { ...propose({ title: 'Import design tokens', rationale: input.rationale, changes: plan.changes }), ...(leftOut.length ? { leftOut } : {}) }
    }
    default: throw new Error('Unknown design-system tool.')
  }
}

// ---------- A component's own code, read from the repo (never outside it, never through a link out of it)
const sourceLimit = 24_000
export function readSource(repo: Repo, source: string, name: string) {
  const file = source.split('#')[0].trim()
  if (!file || /^[a-z]+:/i.test(file)) throw new Error('This component names no file in the repo' + (file ? ' (its source is ' + file.slice(0, 120) + ')' : '') + '.')
  const root = realpathSync(repo.path)
  const path = resolve(root, file)
  let real: string
  try { real = realpathSync(path) } catch { throw new Error(file + ' isn’t in this repo.') }
  if (!real.startsWith(root + sep) || !statSync(real).isFile()) throw new Error(file + ' isn’t a file in this repo.')
  // Component code only: never a hidden file or folder (.env, .git) or anything that isn't a source file
  const inside = real.slice(root.length + 1)
  if (inside.split(sep).some(part => part.startsWith('.')) || !/\.(tsx?|jsx?|mjs|vue|svelte|astro|css|scss|less|html|mdx)$/i.test(inside)) throw new Error(file + ' isn’t a component source file Declar reads.')
  const text = readFileSync(real, 'utf8')
  if (text.length <= sourceLimit) return { file, text }
  // A long file: the part around the component's own definition
  const at = Math.max(0, text.search(new RegExp('(function|const|class)\\s+' + name.replace(/[^\w]/g, '') + '\\b')))
  const start = Math.max(0, at - 2000)
  return { file, text: text.slice(start, start + sourceLimit), truncated: true, from: text.slice(0, start).split('\n').length }
}

// ---------- Where a token or component is used in the app, as the pages show it (usability recheck-92ad273, 1: an agent asked
// "which screens use Card?" couldn't tell): the latest capture's screens in its first mode, each with its count, and when and at
// which commit the screens were captured. Undefined when the app was never captured. The token panel's Used on reads it too
// (sc-color-usage).
/** places: each screen's boxes and capture file, for the spotlight viewer; an agent's lookup gets the counts only */
export function usageOf(repo: Repo, kind: 'token' | 'component', id: string, places = false) {
  let run
  try { run = importRun(repo) } catch { return undefined }
  const done = (run?.captures ?? []).filter(c => c.status === 'done' && c.marks)
  if (!done.length) return undefined
  const shown = done.filter(c => c.mode === done[0].mode)
  const screens = shown.map(c => {
    const mark = kind === 'token' ? c.marks!.tokens.find(t => t.key === id) : c.marks!.components.find(m => m.name === id)
    // A token's places on the capture, so its Used on row opens the spotlight viewer (design 14 Dec 11:19)
    const boxes = places && mark && 'boxes' in mark && kind === 'token' ? mark.boxes : undefined
    return { screen: c.name, path: knownAs(c), count: mark?.count ?? 0, ...(places && c.file ? { file: c.file } : {}), ...(boxes ? { boxes } : {}) }
  })
    .filter(s => s.count > 0)  // in the app's screen order, as sc-color-usage lists them
  const latest = shown.reduce((a, b) => (b.at ?? '') > (a.at ?? '') ? b : a)
  return { screens, of: shown.length, mode: done[0].mode, captured: { ...(latest.at ? { at: latest.at } : {}), ...(latest.commit ? { commit: latest.commit } : {}) } }
}

// ---------- The rules that style a component, in the repo's own stylesheets (D069 fix, 13 Dec 09:38): so an agent asked to
// change a component can draft the stylesheet edit with the token change, instead of asking the person to paste a CSS line.
const styleFiles = /\.(css|scss|less)$/i
const styleLimit = 24_000
/** The class names a component's own code sets, from the string literals in its className (or class) attributes. */
export function classNamesIn(code: string) {
  const out = new Set<string>()
  for (const match of code.matchAll(/\bclass(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)'|\{)/g)) {
    let text = match[1] ?? match[2]
    if (text === undefined) {
      // className={…}: the string literals inside the braces
      let depth = 1, at = match.index! + match[0].length
      while (at < code.length && depth) { if (code[at] === '{') depth++; else if (code[at] === '}') depth--; at++ }
      text = [...code.slice(match.index! + match[0].length, at - 1).matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map(m => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, ' ')).join(' ')
    }
    for (const name of text.split(/\s+/)) if (/^-?[A-Za-z_][\w-]*$/.test(name)) out.add(name)
  }
  return [...out]
}
/** The part of a source file that defines one component: from its declaration to the next top-level declaration. */
function definitionOf(text: string, name: string) {
  const declaration = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm
  const all = [...text.matchAll(declaration)]
  const at = all.findIndex(m => m[1] === name.replace(/[^\w$]/g, ''))
  if (at < 0) return text
  return text.slice(all[at].index, all[at + 1]?.index ?? text.length)
}
/** Every stylesheet line that sets a variable, and the one the browser uses in each mode (test round 9, Sam: the agent could name the
 *  file but no line, nor which theme block wins, while the change page knew both) */
export function readVariable(repo: Repo, name: string, first: string) {
  const root = realpathSync(repo.path)
  const lines = repoFiles(repo, ['*.css'], 1_000_000).flatMap(file => {
    if (file.split('/').some(part => part.startsWith('.'))) return []
    const path = resolve(root, file)
    let text: string
    // Never through a link: the file itself, inside the repo
    try { if (realpathSync(path) !== path) return []; text = readFileSync(path, 'utf8') } catch { return [] }
    const all = declarations(text, first).filter(d => d.name === name)
    return [...new Set(all.map(d => d.mode))].flatMap(mode => { const own = all.filter(d => d.mode === mode), { win } = winner(own); return own.map(d => ({ file, line: d.line, mode, value: d.value, used: d === win, ...(d.layer ? { block: '@layer ' + d.layer } : {}) })) })
  })
  return { lines, ...(lines.length ? {} : { note: 'No stylesheet in the repo sets ' + name + '.' }) }
}
export function readStyles(repo: Repo, source: string, name: string, example = '') {
  const code = readSource(repo, source, name)
  // A component that is classes in a stylesheet: the classes its example sets
  const classes = classNamesIn(styleFiles.test(code.file) ? example : definitionOf(code.text, name))
  if (!classes.length) return { file: code.file, classes, sheets: [], note: 'This component sets no class names in its code, so no stylesheet rule names it. It may be styled inline or by its element.' }
  const pattern = new RegExp('\\.(?:' + classes.map(c => c.replace(/[-]/g, '\\-')).join('|') + ')(?![\\w-])')
  const root = realpathSync(repo.path)
  const sheets: { file: string; rules: { line: number; text: string }[][] }[] = []
  let size = 0, cut = false
  for (const file of repoFiles(repo, ['*.css', '*.scss', '*.less'], 1_000_000)) {
    if (!styleFiles.test(file) || file.split('/').some(part => part.startsWith('.'))) continue
    // Never through a link: the file itself, inside the repo (as codeEdits checks before it writes)
    const path = resolve(root, file)
    let real: string
    try { real = realpathSync(path) } catch { continue }
    if (real !== path || !real.startsWith(root + sep)) continue
    const lines = readFileSync(real, 'utf8').split(/\r?\n/)
    const rules: { line: number; text: string }[][] = []
    for (let i = 0; i < lines.length; i++) {
      const brace = lines[i].indexOf('{')
      if (brace < 0 || !pattern.test(lines[i].slice(0, brace))) continue
      // The rule from its selector line to the line that closes it
      const rule: { line: number; text: string }[] = []
      let depth = 0
      for (let k = i; k < lines.length && rule.length < 40; k++) {
        rule.push({ line: k + 1, text: lines[k] })
        depth += (lines[k].match(/\{/g) || []).length - (lines[k].match(/\}/g) || []).length
        if (depth <= 0) break
      }
      size += rule.reduce((sum, l) => sum + l.text.length + 8, 0)
      if (size > styleLimit) { cut = true; break }
      rules.push(rule)
      i += rule.length - 1
    }
    if (rules.length) sheets.push({ file, rules })
    if (cut) break
  }
  return { file: code.file, classes, sheets, ...(cut ? { truncated: true } : {}), ...(!sheets.length ? { note: 'No stylesheet in the repo has a rule for these class names.' } : {}) }
}
/** An agent's code edits: only to a stylesheet in the repo, and every line must read today as the edit says it does. */
/** A class with a typed value that an edit writes a new rule for: text-[13.5px] in .text-\\[13\\.5px\\] { … } */
export function overridden(before: string, after: string) {
  const rules = (text: string) => new Set([...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.((?:\\.|[\w-])*-\\\[(?:\\.|[\w-])*)/g)].map(m => m[1].replace(/\\(.)/g, '$1')))
  const was = rules(before)
  return [...rules(after)].find(cls => !was.has(cls))
}
/** A token's variable an edit starts to read, with nothing to fall back on, that neither the app nor the change sets. One of another
 *  kind may come from a library while the page runs (--radix-popover-trigger-width) */
export function notSet(repo: Repo, before: string, after: string, changes: { kind?: string; id?: string; value?: { edits?: { after?: string }[] } | null }[]) {
  const reads = (text: string) => new Set([...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(m => m[1])), was = reads(before), tokens = new Set([...Object.keys(readSystem(repo).system.tokens), ...changes.flatMap(change => change.kind === 'token' && change.id ? [change.id] : [])].map(cssName))
  const fresh = [...reads(after)].filter(name => !was.has(name) && (tokens.has(name) || /^--(?:text|color|radius|spacing|font|shadow|leading)-/.test(name)))
  if (!fresh.length) return undefined
  const all = [themeCssOf(repo), ...written(repo).map(file => file.text), ...changes.flatMap(change => change.kind === 'code' ? (change.value?.edits ?? []).map(edit => String(edit.after ?? '')) : [])]
  // Written anywhere but inside a var() counts: a script can set one, and so can a class
  return fresh.find(name => !all.some(text => new RegExp('(?<!var\\(\\s*)(?<![\\w-])' + name + '(?![\\w-])').test(text)))
}
function checkCode(repo: Repo, input: unknown, main?: string, own = true) {
  const changes = (input as { changes?: { kind?: string; id?: string; value?: { edits?: { line: number; before: string }[] } | null }[] })?.changes
  if (!Array.isArray(changes)) return
  const root = realpathSync(repo.path)
  for (const change of changes) {
    if (change?.kind !== 'code') continue
    const file = String(change.id ?? '')
    // Only Declar’s own cleanup adds a file, and only its undo takes one away
    if ((change.value as { file?: unknown } | null | undefined)?.file !== undefined) throw new Error('A code change edits lines in a file that is there. It can’t add or remove one.')
    if (!styleFiles.test(file) || file.split('/').some(part => part.startsWith('.'))) throw new Error('A code change can only edit a CSS, SCSS or Less file in the repo; ' + file + ' is not one. Use read_styles to find the stylesheet.')
    let real: string
    try { real = realpathSync(resolve(root, file)) } catch { throw new Error(file + ' isn’t in this repo.') }
    if (real !== resolve(root, file) || !real.startsWith(root + sep)) throw new Error(file + ' isn’t a file in this repo.')
    // A redraft on main (D114) edits main's version of the file, as Declar gave it in the brief
    const lines = (main && /^[0-9a-f]{40}$/.test(main) ? execFileSync('git', safeGit(root, ['show', main + ':' + file]).args, { cwd: root, env: safeGit(root, ['show']).env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }) : readFileSync(real, 'utf8')).split(/\r?\n/)
    for (const edit of change.value?.edits ?? []) {
      const was = String(edit.before ?? '').split('\n').length
      if (lines.slice(edit.line - 1, edit.line - 1 + was).join('\n') !== edit.before) throw new Error(file + ' line ' + edit.line + ' doesn’t read as your edit says. Read it again with read_styles and copy the line exactly.')
    }
    for (const edit of (change.value?.edits ?? []) as { before: string; after?: string }[]) {
      const over = overridden(String(edit.before ?? ''), String(edit.after ?? ''))
      // The code would still say one value while the screen shows another (30 Dec: 23 rules like it after one cleanup)
      if (over) throw new Error('Not drafted. A rule for ' + over + ' overrides a class the code types, so the code would say one value and the screen show another. ' + (own ? 'Change the classes: merge_sizes for text sizes, line heights, spacing and corners, make_color_tokens with merge for colors.' : 'Change the class in the app\u2019s code instead.'))
      // A redraft edits main's files, which aren't the ones here, and its change was applied once already
      const unset = main ? undefined : notSet(repo, String(edit.before ?? ''), String(edit.after ?? ''), changes as { kind?: string; id?: string; value?: { edits?: { after?: string }[] } | null }[])
      if (unset) throw new Error('Not drafted. ' + unset + ' is read here and nothing in the app sets it, so the browser would drop the line. A token in the system file alone doesn\u2019t set it: add its line to :root (or @theme in Tailwind 4) in the same change.')
    }
    const twice = sharedLine(change.value?.edits as Parameters<typeof sharedLine>[0] ?? [])
    if (twice) throw new Error(file + ' line ' + twice + ' is in two of your edits. Put each line in one edit only.')
  }
}

// ---------- Contrast, measured by Declar (the same numbers Contrast and the change page show)
function measureContrast(system: System, input: { id: string; candidate?: string; mode?: string; on?: string }) {
  const token = system.tokens[input.id]
  if (!token) throw new Error('That token does not exist in the approved system.')
  const modes = modesOf(system)
  if (input.mode && !modes.includes(input.mode)) throw new Error('This system has no mode named ' + input.mode + '. Its modes: ' + (modes.join(', ') || 'one default mode') + '.')
  let measured = system
  if (input.candidate) {
    const value = /^#[0-9a-f]{6}$/i.test(input.candidate) ? hexColor(input.candidate) : input.candidate
    const next = input.mode && input.mode !== modes[0] ? { ...token, modes: { ...token.modes, [input.mode]: value } } : !input.mode ? { ...token, value, modes: undefined } : { ...token, value }
    measured = validateSystem({ ...system, tokens: { ...system.tokens, [input.id]: next } })
  }
  const role = roleOf(input.id, measured.tokens[input.id])
  if (measured.tokens[input.id].type !== 'color') throw new Error(input.id + ' is not a color, so Declar has nothing to measure.')
  if (role === 'surface') throw new Error(input.id + ' is a surface. Measure a text, line, icon or focus color on it instead.')
  // A line, border, icon or other color that isn't text: measured like a focus ring, against WCAG 1.4.11's 3 to 1 (non-text)
  // The same pairs Check counts (confirmed only, 14 Dec 00:52), so a step's surfaces and a finding's are one list (recheck 96b6286, 2)
  // on: the one surface the person asked about. The default list is the pairs Check confirms, so shadcn's muted.foreground was
  // measured on muted only, and "is the muted text readable on the background?" went unanswered (agent eval plain-contrast, 21 Dec)
  if (input.on && !measured.tokens[input.on]) throw new Error('There is no token named ' + input.on + '. Search for the surface first.')
  const pairs = input.on ? nonText(measured, input.id, [input.on], role === 'text' || role === 'on' ? 'text' : 'ring')
    : role ? contrastPairs(measured).filter(pair => pair.fg === input.id && pair.confirmed) : nonText(measured, input.id)
  const shown = (input.mode ? [input.mode] : modes.length ? modes : [''])
  return {
    id: input.id, candidate: input.candidate, need: pairs[0]?.need,
    modes: Object.fromEntries(shown.map(mode => {
      const list = pairs.flatMap(pair => pair.modes[mode] ? [{ surface: pair.bg, ratio: Number(ratioText(pair.modes[mode]!.ratio)), pass: pair.modes[mode]!.pass }] : [])
      return [mode || 'default', { surfaces: list, lowest: Math.min(...list.map(item => item.ratio)), highest: Math.max(...list.map(item => item.ratio)) }]
    }))
  }
}

/** A color that isn't text or a focus ring (a border, divider, icon) on every surface, in each mode: WCAG 1.4.11 asks 3 to 1. */
function nonText(system: System, id: string, only?: string[], kind: 'text' | 'ring' = 'ring'): Pair[] {
  const surfaces = only ?? Object.entries(system.tokens).filter(([key, token]) => roleOf(key, token) === 'surface').map(([key]) => key)
  const modes = modesOf(system).length ? modesOf(system) : [undefined]
  const rgba = (key: string, mode?: string) => { try { const token = resolveToken(system.tokens, key, mode); return token.type === 'color' ? toRgba(token.value as Parameters<typeof toRgba>[0]) : undefined } catch { return undefined } }
  return surfaces.flatMap(bg => {
    const modesMeasured = Object.fromEntries(modes.map(mode => { const a = rgba(id, mode), b = rgba(bg, mode); return [mode ?? '', a && b ? measure(contrastRatio(a, b), kind) : undefined] }))
    return Object.values(modesMeasured).some(Boolean) ? [{ fg: id, bg, kind, need: needed(kind), modes: modesMeasured, confirmed: true }] : []
  })
}

/** One line of "see what I did" for a tool call Declar answered: what it did, and the fact it found. */
export function stepOf(name: string, input: any, result: any): TurnStep | undefined {
  const key = name.split('__').at(-1)
  const n = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 'es')
  if (!result || result.issues) return undefined
  switch (key) {
    case 'note_pull_request': return { label: 'Noted for the pull request', detail: String(result.noted ?? '') }
    case 'search_system': return { label: input?.query ? 'Searched the system for “' + String(input.query).slice(0, 40) + '”' : 'Listed the system', detail: n(result.matches?.length ?? 0, 'match') }
    case 'read_entry': {
      const value = result.value
      const detail = value && 'type' in value ? (typeof value.value === 'string' && /^\{.+\}$/.test(value.value) ? 'points to ' + value.value.slice(1, -1) : undefined) : result.name
      return { label: 'Read ' + input.id, detail }
    }
    case 'measure_contrast': {
      const all = Object.entries(result.modes as Record<string, { surfaces: { surface: string; pass: boolean }[]; lowest: number; highest: number }>).filter(([, m]) => m.surfaces.length)
      if (!all.length) return undefined
      const [mode, m] = all.length === 1 ? all[0] : [undefined, { surfaces: all[0][1].surfaces, lowest: Math.min(...all.map(([, x]) => x.lowest)), highest: Math.max(...all.map(([, x]) => x.highest)) }]
      // A surface counts as below when it is below in any mode measured
      const low = all.flatMap(([, x]) => (x.surfaces as { surface: string; pass: boolean; ratio: number }[]).filter(item => !item.pass))
      const below = new Set(low.map(item => item.surface)).size
      // The range covers the failing surfaces only when any fail, as the change page (shared/changes.ts failRange)
      const range = failRange({ lo: m.lowest, hi: m.highest, ...(low.length ? { failed: { lo: Math.min(...low.map(item => item.ratio)), hi: Math.max(...low.map(item => item.ratio)) } } : {}) })
      // The shared line (shared/changes.ts surfacesLine): "3 of 4 Dark dimmed surfaces below 4.5", as the finding and the change page
      const where = surfacesLine(m.surfaces.length, below, result.need, mode && mode !== 'default' ? mode : '')
      return input.candidate
        ? { label: 'Tried ' + String(input.candidate).replace(/^\{|\}$/g, '') + ' on the same ' + m.surfaces.length, detail: range, bad: m.lowest < result.need }
        : { label: 'Measured ' + input.id + ': ' + where, detail: range, bad: m.lowest < result.need }
    }
    case 'export_system': return { label: 'Exported the system', detail: input?.format }
    case 'read_source': return { label: 'Read the code of ' + String(input?.id ?? '').slice(0, 40), detail: result.file + (result.truncated ? ', in part' : '') }
    case 'run_check': return { label: 'Ran Check', detail: (result.total ?? 0) + (result.total === 1 ? ' finding' : ' findings') }
    case 'read_styles': return { label: 'Read the styles of ' + String(input?.id ?? '').slice(0, 40), detail: result.sheets?.length ? result.sheets.map((sheet: { file: string }) => sheet.file).join(', ') : 'no rule found' }
    case 'propose_change': case 'propose_token_import': return { label: 'Drafted 1 change', detail: 'pending' }
    case 'read_code_only': return { label: 'Read ' + String(input?.part ?? '').toLowerCase() + ' in the code only', detail: (result.groups ?? []).map((g: { title: string; values: unknown[] }) => g.values.length + ' ' + g.title.toLowerCase().replace(/ in the code( only)?$/, '')).join(', ') }
    case 'make_cleanup': return { label: input?.id ? 'Revised the cleanup' : 'Drafted 1 change', detail: [(result.roles ?? 0) + ' colors', ...(result.questions ? [result.questions + ' questions'] : [])].join(', ') }
    case 'merge_sizes': return { label: input?.id ? 'Revised 1 change' : 'Drafted 1 change', detail: (result.classes ?? 0) + (result.classes === 1 ? ' class' : ' classes') }
    case 'read_repeated_parts': return { label: partsRead, detail: (result.groups?.length ?? 0) + (result.groups?.length === 1 ? ' group' : ' groups') }
    case 'make_component': return result.id ? { label: result.asks ? 'Found parts that may differ' : 'Grouped by purpose', detail: result.title + ', ' + result.places + ' places' } : undefined
    case 'make_color_tokens': return { label: input?.id ? 'Revised the colors change' : 'Drafted 1 change', detail: (result.roles ?? 0) + ' roles' + (result.questions ? ', ' + result.questions + ' questions' : '') }
    case 'propose_pairs': return { label: 'Paired by use', detail: (result.paired?.length ?? 0) + ' pair' + (result.paired?.length === 1 ? '' : 's') }
    case 'read_rename_uses': return { label: 'Read the uses of ' + String(input?.pair ?? '').slice(0, 40), detail: (result.files ?? []).map((file: { path: string }) => file.path).join(', ') }
    case 'propose_rename_edits': return { label: 'Renamed ' + String(input?.pair ?? '').slice(0, 40) + ' in the code', detail: (result.files ?? []).join(', ') }
  }
  return undefined
}


/** What an outside agent did, in words, for the change it drafts next ("Cursor searched the system, read radius.panel, then proposed this"). */
function said(tool: string, data: unknown) {
  const input = (data ?? {}) as { id?: string; format?: string }
  return tool === 'read_code_only' ? 'read the values in the code only' : tool === 'search_system' ? 'searched the system' : tool === 'read_entry' && input.id ? 'read ' + input.id : tool === 'read_source' && input.id ? 'read the code of ' + input.id : tool === 'read_styles' && input.id ? 'read the styles of ' + input.id : tool === 'export_system' ? 'exported the system' + (input.format ? ' as ' + input.format : '') : ''
}

/** The server for a folder with no system to read (D083): the same tools, each answering with the reason, never a loading state */
// What an agent's own window shows for a tool, and what it may assume: nothing here deletes or reaches the internet, and a draft
// waits for the person (modelcontextprotocol.io, tool annotations; Codex asks before a tool that isn't marked read-only)
const about = (name: string) => ({ title: (name[0].toUpperCase() + name.slice(1)).replaceAll('_', ' '), annotations: readOnlyTools.includes(name) ? { readOnlyHint: true, openWorldHint: false } : { readOnlyHint: false, destructiveHint: false, openWorldHint: false } })
/** One tool's answer to one call, for the agent on the other end of the connection */
function answer(mcp: McpServer, calls: string[], repo: Repo, context: ToolContext, name: string, data: unknown) {
  try {
    // Declar's own conversation passes --author; an outside agent doesn't, so Declar names it from what it announces
    // (Cursor, Claude Code, Codex) and counts its calls, which is how Connect knows it is connected.
    const client = mcp.server.getClientVersion()?.name
    const outside = !context.author
    const agent = outside ? agentOf(client) : undefined
    const author = context.author || (agent ? agentNames[agent] : client) || 'External agent'
    if (agent) { try { recordCall(repo.path, agent, name) } catch { /* a call never fails because the log can't be written */ } }
    const early = outside && !isLibraryRepo(repo) ? beforeFirst(repo, name) : undefined
    if (early) throw new Error(early)
    const result = systemTool(repo, name, data, { ...context, author, ...(outside ? { origin: { kind: 'agent' as const, agent: author, calls: calls.slice(-6) } } : {}), onProposal: () => { calls.length = 0 } })
    const line = said(name, data)
    if (outside && line && calls.at(-1) !== line) calls.push(line)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
  } catch (error) {
    return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'The tool failed.' }] }
  }
}
type Served = { repo: Repo; pin?: number } | NotServed
/** Each call looks at the folder again, so a folder that got Git during the chat is served without a new one */
export async function startMcpWithout(first: NotServed, again: () => Served) {
  // Said when it connects, so an agent in a repo without a system doesn't call fourteen tools to learn it
  const mcp = new McpServer({ name: 'Declar', version: '0.1.5' }, { instructions: first.noGit ? offer + first.reason + (first.noGit === 'own' ? offerNoGit : offerShared) : first.reason + ' Leave these tools alone unless the person asks about Declar.' })
  const calls: string[] = []
  for (const tool of outsideTools) mcp.registerTool(tool.name, { ...about(tool.name), description: tool.description, inputSchema: tool.input }, (data: unknown) => {
    // Git started in a shared folder all the same is still not this app's repo: nothing is drafted for it
    const now: Served = first.noGit === 'shared' ? { reason: sharedReason(first.reason) } : again()
    return 'repo' in now ? answer(mcp, calls, now.repo, now.pin ? { pin: now.pin } : {}, tool.name, data) : { isError: true, content: [{ type: 'text' as const, text: now.reason }] }
  })
  await mcp.connect(new StdioServerTransport())
}

export async function startMcp(repo: Repo, context: ToolContext = {}) {
  const mcp = new McpServer({ name: 'Declar', version: '0.1.5' }, context.author ? undefined : { instructions: outsideText(repo) })
  const calls: string[] = []
  for (const tool of context.author ? ownTools : outsideTools) mcp.registerTool(tool.name, { ...about(tool.name), description: tool.description, inputSchema: tool.input }, (data: unknown) => answer(mcp, calls, repo, context, tool.name, data))
  await mcp.connect(new StdioServerTransport())
}
