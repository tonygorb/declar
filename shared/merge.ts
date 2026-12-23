// A system meets an app that already has tokens (D077; build questions "Move into an app that has tokens", 13 Dec 13:20):
// Move in, and Duplicate onto a project that has a system, pair the incoming tokens with the app's in passes, in order:
// (1) the same name, (2) the same value in every mode, (3) role pairs Declar's agent is sure of, each with its reason. Every
// pair is a row of the change; what isn't paired comes in under its own name ("Added"), and the app's other tokens stay as they
// are ("Left as they are"). Nothing is deleted. This file is passes 1 and 2 and the sorting; the agent's pass adds to `pairs`.
import { isAlias, valueText } from './tokens.ts'
import { classEnd, cssName, modesOf, themePath, valueIn, type System, type Token } from './system.ts'

export type PairBy = 'name' | 'value' | 'role'
export type Pair = { app: string; incoming: string; by: PairBy; reason?: string }
export type Pairing = { pairs: Pair[]; added: string[]; left: string[] }

/** The token's value in a mode with aliases followed to the end, or undefined when the chain breaks or loops. */
function resolved(system: System, id: string, mode?: string): { token: Token; value: unknown } | undefined {
  const seen = new Set<string>()
  for (let at = id; ;) {
    const token = system.tokens[at]
    if (!token || seen.has(at)) return undefined
    seen.add(at)
    const value = valueIn(token, mode)
    if (!isAlias(value)) return { token, value }
    at = value.slice(1, -1)
  }
}

/** The value as text, in one spelling (hex in lowercase), for comparing across systems. */
const spelled = (token: Token, value: unknown) => token.type + ':' + valueText(token.type, value, key => key).trim().toLowerCase()

/** The modes both systems have (design answer, 13 Dec): only those are compared. Two systems that share no named mode, or have none,
 *  compare their first modes. The incoming system's other modes come in as new modes; the app's own stay as they are. */
export const sharedModes = (app: System, incoming: System) => modesOf(app).filter(mode => modesOf(incoming).includes(mode))
function sameEverywhere(app: System, appId: string, incoming: System, incomingId: string) {
  const modes = sharedModes(app, incoming)
  for (const mode of modes.length ? modes : [undefined]) {
    const a = resolved(app, appId, mode), b = resolved(incoming, incomingId, mode)
    if (!a || !b || spelled(a.token, a.value) !== spelled(b.token, b.value)) return false
  }
  return true
}

/** Passes 1 and 2: the same name, then the same value in every mode. Each token pairs at most once; the first match wins, in
 *  the app's order. `extra` is the agent's role pairs (pass 3), kept only where both sides are still free. */
export function pairUp(app: System, incoming: System, extra: Pair[] = []): Pairing {
  const pairs: Pair[] = []
  const taken = { app: new Set<string>(), incoming: new Set<string>() }
  const take = (pair: Pair) => { pairs.push(pair); taken.app.add(pair.app); taken.incoming.add(pair.incoming) }
  for (const id of Object.keys(app.tokens)) if (incoming.tokens[id] && incoming.tokens[id].type === app.tokens[id].type) take({ app: id, incoming: id, by: 'name' })
  // By value only when the match is one to one: a value several tokens share says nothing about which is which, so those are
  // left to the pass by use
  const same = (appId: string, id: string) => incoming.tokens[id].type === app.tokens[appId].type && sameEverywhere(app, appId, incoming, id)
  const open = { app: Object.keys(app.tokens).filter(id => !taken.app.has(id)), incoming: Object.keys(incoming.tokens).filter(id => !taken.incoming.has(id)) }
  // An alias of a token that matches is the same value by reference, not a rival: the token it points at is the one that pairs
  const roots = (ids: string[], system: System) => ids.some(id => !isAlias(system.tokens[id].value)) ? ids.filter(id => !isAlias(system.tokens[id].value)) : ids
  for (const appId of open.app) {
    const matches = roots(open.incoming.filter(id => same(appId, id)), incoming)
    const rivals = matches.length === 1 ? roots(open.app.filter(other => same(other, matches[0])), app) : []
    if (rivals.length === 1 && rivals[0] === appId) take({ app: appId, incoming: matches[0], by: 'value' })
  }
  for (const pair of extra) {
    if (taken.app.has(pair.app) || taken.incoming.has(pair.incoming) || !app.tokens[pair.app] || !incoming.tokens[pair.incoming]) continue
    take({ ...pair, by: 'role' })
  }
  return {
    pairs,
    added: Object.keys(incoming.tokens).filter(id => !taken.incoming.has(id)),
    left: Object.keys(app.tokens).filter(id => !taken.app.has(id))
  }
}

/** "Not a pair" (the row's … menu): both sides move out; the app's stays as it is, the incoming one comes in under its name. */
export function unpair(pairing: Pairing, appId: string): Pairing {
  const pair = pairing.pairs.find(item => item.app === appId)
  if (!pair) return pairing
  return { pairs: pairing.pairs.filter(item => item !== pair), added: [...pairing.added, pair.incoming], left: [...pairing.left, pair.app] }
}

export type Pick = 'keep' | 'use'
export type PickedPair = Pair & { pick: Pick }

/** Every alias in a value pointed through `rename` (an id to its new id), the rest as written. */
function retarget<T>(value: T, rename: Map<string, string>): T {
  if (isAlias(value)) { const to = rename.get(value.slice(1, -1)); return (to ? '{' + to + '}' : value) as T }
  if (Array.isArray(value)) return value.map(part => retarget(part, rename)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, retarget(part, rename)])) as T
  return value
}
const retargetToken = (token: Token, rename: Map<string, string>): Token =>
  ({ ...token, value: retarget(token.value, rename), ...(token.modes ? { modes: retarget(token.modes, rename) } : {}) } as Token)

/** The system changes the move-in makes (D077), code edits aside:
 *  - the incoming system's other modes join the app's (an app without modes takes the incoming list, its values as the first);
 *  - Keep the app's: nothing changes; incoming tokens that pointed at the incoming one point at the app's;
 *  - Use the incoming one's: the app's token goes, the incoming token comes in under its name with its value, and every app
 *    token that pointed at the old name points at the new one (the code's uses are the caller's edits);
 *  - every unpaired incoming token comes in under its own name. Nothing of the app's is deleted except a renamed token's old name. */
/** A token as it arrives: where the other app's Tailwind 3 config held it means nothing here, and a color of the same name keeps
 *  its place in this app's */
function arriving(token: Token, here?: Token): Token {
  const home = themePath(here) ? here!.extensions!['org.declar.code'] : undefined
  if (!home && !themePath(token)) return token
  const { 'org.declar.code': _, ...rest } = token.extensions ?? {}, extensions = { ...rest, ...(home ? { 'org.declar.code': home } : {}) }
  const { extensions: _was, ...bare } = token
  return (Object.keys(extensions).length ? { ...bare, extensions } : bare) as Token
}
export function mergeChanges(app: System, incoming: System, pairs: PickedPair[], added: string[]) {
  const changes: { kind: 'token' | 'modes'; id: string; value: unknown }[] = []
  const appModes = modesOf(app), newModes = modesOf(incoming).filter(mode => !appModes.includes(mode))
  if (newModes.length) changes.push({ kind: 'modes', id: 'modes', value: appModes.length ? [...appModes, ...newModes] : modesOf(incoming) })
  // Where each incoming id lands, and where each renamed app id goes
  const incomingTo = new Map(pairs.filter(pair => pair.pick === 'keep').map(pair => [pair.incoming, pair.app]))
  const appTo = new Map(pairs.filter(pair => pair.pick === 'use').map(pair => [pair.app, pair.incoming]))
  for (const pair of pairs.filter(item => item.pick === 'use')) {
    changes.push({ kind: 'token', id: pair.app, value: null })
    changes.push({ kind: 'token', id: pair.incoming, value: arriving(retargetToken(incoming.tokens[pair.incoming], incomingTo), pair.app === pair.incoming ? app.tokens[pair.app] : undefined) })
  }
  for (const [id, token] of Object.entries(app.tokens)) {
    if (appTo.has(id)) continue
    const moved = retargetToken(token, appTo)
    if (JSON.stringify(moved) !== JSON.stringify(token)) changes.push({ kind: 'token', id, value: moved })
  }
  for (const id of added) changes.push({ kind: 'token', id, value: arriving(retargetToken(incoming.tokens[id], incomingTo)) })
  return changes
}

/** A color Tailwind 3 holds is read by its class's name, which a rename in the system can't follow */
export const keepsName = (id: string, token: Token) => id + ' keeps its name: classes such as bg-' + classEnd(token) + ' read it from Tailwind by that name. Nothing was changed.'

/** A renamed token's uses in the code (design answer, 13 Dec): Declar edits every `--old-name` CSS variable itself, line by line, as
 *  Check's fixes do. `elsewhere` lists the files that name it some other way (`surface.canvas` in a script, `bg-surface-canvas`
 *  in a class); those need the agent, and the rename can't ship until they're edited too. With Tailwind 3 the class is named in
 *  tailwind.config, which only reads the variable: there the classes stay as they are, and nothing is left for the agent. */
export function renameEdits(files: { path: string; text: string }[], from: string, to: string) {
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const oldVar = cssName(from), newVar = cssName(to), dashed = oldVar.slice(2)
  // The same name both sides (a pair by name): nothing to rename
  if (oldVar === newVar) return { changes: [], elsewhere: [] }
  const css = new RegExp(escape(oldVar) + '(?![\\w-])', 'g')
  const other = [
    ...(from.includes('.') ? [new RegExp('(?<![\\w-])' + escape(from) + '(?![\\w-])')] : []),
    ...(dashed.includes('-') && !files.some(file => /(^|\/)tailwind\.config\.\w+$/.test(file.path) && new RegExp('var\\(\\s*' + escape(oldVar) + '(?![\\w-])').test(file.text)) ? [new RegExp('(?<![\\w-])(?<!--)' + escape(dashed) + '(?![\\w-])|(?<=[a-z]-)' + escape(dashed) + '(?![\\w-])')] : [])
  ]
  const changes: { kind: 'code'; id: string; value: { edits: { line: number; before: string; after: string }[] } }[] = []
  const elsewhere: string[] = []
  for (const file of files) {
    const edits: { line: number; before: string; after: string }[] = []
    file.text.split(/\r?\n/).forEach((before, i) => {
      if (css.test(before)) edits.push({ line: i + 1, before, after: before.replace(css, newVar) })
      css.lastIndex = 0
    })
    if (edits.length) changes.push({ kind: 'code', id: file.path, value: { edits } })
    if (other.some(pattern => pattern.test(file.text.replace(css, '')))) elsewhere.push(file.path)
  }
  return { changes, elsewhere }
}

/** How a pair's side reads on the change page: the value in the system's first mode, aliases followed, and a color's swatch. */
export function lookOf(system: System, id: string): { text: string; swatch?: string } {
  const found = resolved(system, id)
  if (!found) return { text: '' }
  const text = valueText(found.token.type, found.value, key => key)
  return found.token.type === 'color' ? { text: text.startsWith('#') ? text.toUpperCase() : text, swatch: text } : { text }
}
