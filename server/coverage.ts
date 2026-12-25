// How far a cleanup's names reach: the places that still type a value it names, and why each one stays (sc-clean-change: "60 of 61
// places"). Read from the files as the change leaves them, beside the draft: what a cleanup changes is decided elsewhere.
import { notColor, utility, type ColorRole, type Source, type Stay, type TypedKind, type TypedName } from '../shared/color-roles.ts'
import { appOf, groupsOf, type App } from './class-colors.ts'
import { sizeReader, type Reader } from './class-sizes.ts'
import { cornerReader, lineNames, lineReader, shadowReader, spaceReader } from './class-steps.ts'

/** What a class stands against, and the value it types: read says both, is says whether that value is the one asked about */
type Asked = { read: (word: string) => { groups: string[]; is: boolean } | undefined; /** tailwind-merge doesn't know the name */ unknown?: true }
const colorWord = new RegExp('^((?:.*:)?!?' + utility + ')-(.+?)(!?)$')
const color = (value: string): Asked => { const key = (value.startsWith('#') ? '[' + value + ']' : value).toLowerCase()
  return { read: word => { const m = colorWord.exec(word); return m && !notColor(m[2]) ? { groups: [m[1] + m[3]], is: m[2].replace(/\/(?:[\d.]+|\[[^\]]+\])$/, '').toLowerCase() === key } : undefined } } }
function typed(name: TypedName, readers: Record<TypedKind, Reader>, own: Set<string>): Asked {
  const reader = readers[name.kind], key = name.kind === 'line' ? name.name.replace(/-[^-]+$/, '') + ' ' + name.value : name.value
  return { ...(reader.unknown ? { unknown: true as const } : {}), read: word => { const r = reader.read(word, own); return r && { groups: r.groups, is: r.value !== undefined && (name.kind === 'shadow' ? r.value.replaceAll('_', ' ') : r.value) === key } } }
}
const wordsIn = (text: string, from = 0) => [...text.matchAll(/[^\s"'`]+/g)].map(m => ({ text: m[0], at: from + m.index }))
function staysOf(files: Source[], app: App, asked: Asked): Stay[] {
  const found = new Map<Stay['why'], string[]>()
  for (const file of files) {
    const left = wordsIn(file.text).filter(word => word.text.includes('-') && asked.read(word.text)?.is)
    if (!left.length) continue
    const groups = groupsOf(file, app)
    for (const word of left) {
      const mine = groups.filter(g => g.spans.some(s => word.at >= s.start && word.at < s.end)), own = asked.read(word.text)!.groups
      const beside = () => mine.some(g => g.spans.some(s => wordsIn(file.text.slice(s.start, s.end), s.start).some(other => other.at !== word.at && asked.read(other.text)?.groups.some(group => own.includes(group)))))
      const why = !mine.length ? 'unread' : mine.some(g => g.open || asked.unknown && g.mixes) ? 'joined' : beside() ? 'beside' : 'other'
      found.set(why, [...(found.get(why) ?? []), file.path + ':' + file.text.slice(0, word.at).split('\n').length])
    }
  }
  return [...found].map(([why, places]) => ({ why, places })).sort((a, b) => b.places.length - a.places.length)
}
/** How many places type each color in a class, #191919 or lowercase: the same places a cleanup's report counts, read once for all of them */
export function placesTyped(files: Source[]) {
  const places = new Map<string, number>()
  for (const file of files) if (file.text.includes('-[#')) for (const word of wordsIn(file.text)) {
    const value = word.text.includes('-[#') ? /^\[(#[\da-f]+)\](?:\/(?:[\d.]+|\[[^\]]+\]))?$/i.exec(colorWord.exec(word.text)?.[2] ?? '')?.[1].toLowerCase() : undefined
    if (value) places.set(value, (places.get(value) ?? 0) + 1)
  }
  return places
}
const withStays = <T extends object>(item: T, stays: Stay[]): T => stays.length ? { ...item, stays } : item
/** files: the app's, as the change leaves them */
export function colorsWithStays(roles: ColorRole[], files: Source[]) { const app = appOf(files); return roles.map(role => withStays(role, staysOf(files, app, color(role.value)))) }
export function namesWithStays(names: TypedName[], files: Source[], config?: Source) {
  const app = appOf(files), space = (kind: 'space' | 'leading') => spaceReader(kind, !!config)
  const readers = { text: sizeReader, corner: cornerReader, shadow: shadowReader, line: lineReader(lineNames(files.filter(f => f.path !== config?.path), config)), space: space('space'), leading: space('leading') }
  const own = new Set(names.filter(name => name.kind === 'text').map(name => name.name.slice(5)))
  return names.map(name => withStays(name, staysOf(files, app, typed(name, readers, own))))
}
