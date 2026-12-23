// What a cleanup leaves as it is, in Declar's own words (sc-clean-report-left, sc-clean-change-left, sc-clean-colors-nothing): one
// sentence for every color it left, with a count for each reason, and where a color it names isn't reached by the name.
import { jobsLine } from './color-roles.ts'

/** How many colors a cleanup left, by reason. Colors, never places, and each counts once, under the first reason that fits */
export type LeftBy = {
  /** Different jobs in different places */ jobs?: number
  /** Seen in one mode only. all: when it is the same one for all of them */ mode?: number; all?: 'Light' | 'Dark'
  /** Looks the same as a name the app has */ same?: number
  /** A name would reach fewer than half of its places */ half?: number
  /** A name could change what shows, as beside another color on the same element */ risky?: number
  /** Could take a name, and the agent found no clear role */ unnamed?: number
}
/** Where a color a cleanup names is still written out: the places its new name doesn't reach */
export type Rest = { value: string; files: { path: string; places: number }[] }

const reasons = (by: LeftBy): [number, string, string][] => [
  [by.jobs ?? 0, 'does different jobs', 'do different jobs'],
  [by.mode ?? 0, 'shows only in ' + (by.all ?? 'Light or only in Dark'), 'show only in Light or only in Dark'],
  [by.same ?? 0, 'looks the same as a name you already have', 'look the same as names you already have'],
  [by.half ?? 0, 'can take a name in fewer than half of its places', 'can take a name in fewer than half of their places'],
  [by.risky ?? 0, 'could look different with a name', 'could look different with a name'],
  [by.unnamed ?? 0, 'didn’t get a clear name', 'didn’t get a clear name'],
]
/** The reasons that hold for some color, each with its count and its words for that many */
export const leftReasons = (by: LeftBy) => reasons(by).filter(([count]) => count > 0).map(([count, single, more]) => ({ count, text: count === 1 ? single : more, ...(more === 'do different jobs' ? { jobs: true as const } : {}) }))
/** "I left 24 colors as they are: 17 do different jobs, and 7 show only in Light or only in Dark." Nothing when none was left */
export function leftLine(by: LeftBy) {
  const said = leftReasons(by), all = said.reduce((n, r) => n + r.count, 0), one = all === 1
  if (!all) return ''
  if (said.length === 1 && by.jobs) return jobsLine(all)
  const start = 'I left ' + all.toLocaleString('en-US') + (one ? ' color as it is' : ' colors as they are')
  if (said.length === 1) return start + ', because ' + (one ? 'it ' : 'they ') + said[0].text + '.'
  const parts = said.map(r => r.count.toLocaleString('en-US') + ' ' + r.text)
  return start + ': ' + (parts.length > 2 ? parts.slice(0, -1).join(', ') : parts[0]) + ', and ' + parts.at(-1) + '.'
}

/** How many places one color keeps */
export const restOf = (rest: Rest[] | undefined, value: string) => rest?.find(r => r.value.toLowerCase() === value.toLowerCase())?.files.reduce((n, f) => n + f.places, 0) ?? 0
/** What to do about them, and each file with its count, the most first */
export function restLines(rest: Rest[] | undefined) {
  const files = new Map<string, number>()
  for (const f of rest?.flatMap(r => r.files) ?? []) files.set(f.path, (files.get(f.path) ?? 0) + f.places)
  const all = [...files.values()].reduce((n, of) => n + of, 0)
  if (!all) return undefined
  return { line: all === 1 ? '1 place doesn’t use its new name yet. If you change that color later, change this place too.' : all.toLocaleString('en-US') + ' places don’t use the new names yet. If you change one of these colors later, change those places too.',
    files: [...files].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([path, places]) => path + ', ' + places + (places === 1 ? ' place' : ' places')) }
}
/** The places that still write out a named color once the change is in. A stylesheet line that gives a variable its value is where
 *  the color lives, not a place that uses it */
export function placesLeft(files: { path: string; text: string }[], values: string[]): Rest[] {
  const config = /(^|\/)tailwind\.config\.\w+$/ // it holds what each name is
  return values.flatMap(value => {
    const hex = value.startsWith('#'), safe = value.replace(/[^\w#]/g, '\\$&'), is = new RegExp(hex ? safe + '(?![\\da-fA-F])' : '(?<=[\\w-]-)' + safe + '(?![\\w-])', hex ? 'gi' : 'g')
    const at = files.flatMap(({ path, text }) => {
      if (hex && config.test(path)) return []
      const read = hex && /\.(css|scss)$/.test(path) ? text.replace(/(--[\w-]+\s*:)[^;}]*/g, '$1') : text, places = read.match(is)?.length ?? 0
      return places ? [{ path, places }] : []
    })
    return at.length ? [{ value, files: at }] : []
  })
}
