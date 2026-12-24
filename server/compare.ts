// Before and after for a screen In review (design D103, sc-review-compare; design answer 14 Dec 08:30): the changed area from a
// measured pixel diff, the commits and files since the approved capture, and the words on the page. Declar's agent writes what
// it sees in the changed area, once per changed screen, and the text is kept with the capture; with no agent, or when its turn
// fails or runs out of time, the page says the facts only. Everything that writes the why, the captions and the file notes is
// behind changeText.
import { readFileSync } from 'node:fs'
import { deflateSync, inflateSync } from 'node:zlib'
import { z } from 'zod'
import type { Repo } from '../shared/workspace.ts'
import { parseDiff } from './publish.ts'
import { gitSync } from './store.ts'

type Image = { width: number; height: number; channels: number; data: Buffer }
export type Box = { x: number; y: number; w: number; h: number }
type DiffLine = ReturnType<typeof parseDiff>['lines'][number]
export type ChangedFile = { path: string; added: number; removed: number; lines: DiffLine[]; note: string }
export type Compare = {
  /** The changed area, in percent of the screen; none when the two images differ in size */
  box?: Box
  /** The newest commit since the approved capture, or none when the change isn't committed yet */
  commit?: { short: string; subject: string }; commits: number
  files: ChangedFile[]
  why: string; before: string; after: string
  /** Who wrote the words: Declar's agent, or the facts alone */
  by: 'agent' | 'facts'
}

// ---------- PNG, as Playwright writes it: 8 bits a channel, not interlaced
export function readPng(file: string | Buffer): Image | undefined {
  let png: Buffer
  try { png = typeof file === 'string' ? readFileSync(file) : file } catch { return undefined }
  let width = 0, height = 0, depth = 0, color = 0, interlace = 0
  const idat: Buffer[] = []
  for (let at = 8; at + 8 <= png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; color = body[9]; interlace = body[12] }
    if (type === 'IDAT') idat.push(body)
    at += 12 + length
  }
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[color]
  if (!width || !height || depth !== 8 || interlace || !channels) return undefined
  let raw: Buffer
  try { raw = inflateSync(Buffer.concat(idat)) } catch { return undefined }
  const stride = width * channels, data = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? data[y * stride + i - channels] : 0, up = y ? data[(y - 1) * stride + i] : 0
      const corner = y && i >= channels ? data[(y - 1) * stride + i - channels] : 0
      const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner)
      const predict = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? (pa <= pb && pa <= pc ? left : pb <= pc ? up : corner) : 0
      data[y * stride + i] = (row[i] + predict) & 255
    }
  }
  return { width, height, channels, data }
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buffer: Buffer) => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type: string, body: Buffer) {
  const out = Buffer.alloc(12 + body.length), head = Buffer.from(type, 'latin1')
  out.writeUInt32BE(body.length, 0); head.copy(out, 4); body.copy(out, 8)
  out.writeUInt32BE(crc(Buffer.concat([head, body])), 8 + body.length)
  return out
}
export function writePng(image: Image) {
  const color = ({ 1: 0, 2: 4, 3: 2, 4: 6 } as Record<number, number>)[image.channels]
  const head = Buffer.alloc(13); head.writeUInt32BE(image.width, 0); head.writeUInt32BE(image.height, 4); head[8] = 8; head[9] = color
  const stride = image.width * image.channels, raw = Buffer.alloc((stride + 1) * image.height)
  for (let y = 0; y < image.height; y++) image.data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** The smallest rectangle holding every pixel that differs, in percent of the screen. A channel must move by more than 8 of
 *  255, so a font's smoothing settling doesn't count as a change. */
export function diffBox(a: Image, b: Image): Box | undefined {
  if (a.width !== b.width || a.height !== b.height) return undefined
  let left = a.width, top = a.height, right = -1, bottom = -1
  const color = (image: Image, at: number, c: number) => image.channels >= 3 ? image.data[at * image.channels + c] : image.data[at * image.channels]
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const at = y * a.width + x
    if ([0, 1, 2].some(c => Math.abs(color(a, at, c) - color(b, at, c)) > 8)) { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y }
  }
  if (right < 0) return undefined
  const pct = (n: number, of: number) => Math.round(n / of * 10000) / 100
  return { x: pct(left, a.width), y: pct(top, a.height), w: pct(right - left + 1, a.width), h: pct(bottom - top + 1, a.height) }
}

/** The part of a screen inside a box, as a PNG */
export function crop(image: Image, box: Box) {
  const x = Math.floor(box.x / 100 * image.width), y = Math.floor(box.y / 100 * image.height)
  const width = Math.max(1, Math.min(image.width - x, Math.ceil(box.w / 100 * image.width))), height = Math.max(1, Math.min(image.height - y, Math.ceil(box.h / 100 * image.height)))
  const data = Buffer.alloc(width * height * image.channels)
  for (let row = 0; row < height; row++) image.data.copy(data, row * width * image.channels, ((y + row) * image.width + x) * image.channels, ((y + row) * image.width + x + width) * image.channels)
  return writePng({ width, height, channels: image.channels, data })
}

// ---------- What git says changed since the approved capture
/** The commits from the approved capture to HEAD, and every file that differs from it in the working tree as it was captured
 *  (a change not committed yet shows too). Declar's own folder is left out. */
export function changesSince(repo: Pick<Repo, 'path'>, from: string) {
  const log = gitSync(repo.path, 'log', '--format=%h%x09%s', from + '..HEAD')
  const commits = log ? log.split('\n').map(line => { const [short, ...subject] = line.split('\t'); return { short, subject: subject.join('\t') } }) : []
  const diff = gitSync(repo.path, 'diff', '--no-color', '--no-ext-diff', '-U1', from, '--', '.', ':(exclude).declar')
  const files: Omit<ChangedFile, 'note'>[] = []
  for (const part of diff ? diff.split(/^diff --git /m).slice(1) : []) {
    const path = /^\+\+\+ b\/(.+)$/m.exec(part)?.[1] ?? /^--- a\/(.+)$/m.exec(part)?.[1]
    if (!path) continue
    const { lines, added, removed } = parseDiff(part)
    files.push({ path, added, removed, lines: lines.slice(0, 200) })
  }
  return { commits, files }
}

// ---------- The words: the facts always, and what Declar's agent sees in the changed area when it can
const lines = (n: number) => n + (n === 1 ? ' line' : ' lines')
const fileFact = (file: Pick<ChangedFile, 'path' | 'added' | 'removed'>) => file.added && file.removed ? 'adds ' + file.added + ' and removes ' + lines(file.removed) + ' in ' + file.path
  : file.removed ? 'removes ' + lines(file.removed) + ' from ' + file.path : 'adds ' + lines(file.added) + ' to ' + file.path
const fileCount = (file: Pick<ChangedFile, 'added' | 'removed'>) => [file.added && '+' + file.added, file.removed && '−' + file.removed].filter(Boolean).join(' ') + (file.added + file.removed === 1 ? ' line' : ' lines')

export type ChangeFacts = {
  mode: string
  commits: { short: string; subject: string }[]
  files: Omit<ChangedFile, 'note'>[]
  /** Check's findings on this screen that went away, and that are new, against the approved capture */
  gone: string[]; added: string[]
}

/** The facts sentence: "Your app changed outside Declar: commit 8e7908b, “Make the hero art follow Dark”, adds 4 lines to
 *  src/styles.css." The Check sentence only when Check's findings on the screen changed. */
export function factsWhy(facts: ChangeFacts) {
  const [latest] = facts.commits
  const what = facts.commits.length > 1 ? facts.commits.length + ' commits, the latest ' + latest.short + ', “' + latest.subject + '”'
    : latest ? 'commit ' + latest.short + ', “' + latest.subject + '”' : 'changes not committed yet'
  const files = facts.files.length === 1 ? fileFact(facts.files[0]) : facts.files.length ? 'changes ' + facts.files.length + ' files' : ''
  const check = [...facts.gone.map(label => 'Check no longer finds “' + label + '” on this screen.'), ...facts.added.map(label => 'Check now finds “' + label + '” on this screen.')]
  return ['Your app changed outside Declar: ' + what + (files ? ', ' + files : '') + '.', ...check].join(' ')
}

const said = z.object({
  why: z.string().min(1).max(400), before: z.string().min(1).max(60), after: z.string().min(1).max(60),
  files: z.record(z.string(), z.string().max(60)).optional()
})
export type Said = z.infer<typeof said>

/** What Declar's agent is asked: the facts, and the two crops of the changed area attached as pictures */
export function changePrompt(facts: ChangeFacts) {
  return [
    'Two pictures are attached: the same area of one screen of an app, in ' + facts.mode + ', before (approved) and after a change made outside Declar.',
    'The change: ' + factsWhy(facts),
    ...facts.files.slice(0, 6).map(file => 'File ' + file.path + ' (+' + file.added + ' −' + file.removed + '):\n' + file.lines.filter(l => l.mark !== ' ').slice(0, 40).map(l => l.mark + l.text).join('\n')),
    'Describe only what you can see change between the two pictures. Never guess why the person made the change.',
    'Answer with one JSON object and nothing else: {"why": one or two short sentences on what looks different, "before": a few words on the before picture, "after": a few words on the after picture, "files": {"<path>": a few words on what that file changes on screen}}.',
    'Plain US English, no markdown, sentence case, no full stop at the end of before, after or the file words.'
  ].join('\n\n')
}

/** The agent's answer, or undefined when it isn't the JSON asked for */
export function readSaid(text: string): Said | undefined {
  const json = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!json) return undefined
  try { const parsed = said.safeParse(JSON.parse(json)); return parsed.success ? parsed.data : undefined } catch { return undefined }
}

/** The why, the two captions and each file's note: the agent's words after the facts when it answered, the facts alone when it
 *  didn't (design answer 14 Dec 08:30, B: "Dark · Approved", "Dark · Make the hero art follow Dark", "+4 lines") */
export function changeText(facts: ChangeFacts, agent?: Said) {
  const subject = facts.commits[0]?.subject ?? 'not committed yet'
  const clean = (words: string) => words.trim().replace(/[.\s]+$/, '')
  return {
    why: factsWhy(facts) + (agent ? ' ' + agent.why.trim() : ''),
    before: facts.mode + ' · ' + (agent ? clean(agent.before) : 'Approved'),
    after: facts.mode + ' · ' + (agent ? clean(agent.after) : subject),
    files: facts.files.map(file => ({ ...file, note: fileCount(file) + (agent?.files?.[file.path] ? ' · ' + clean(agent.files[file.path]) : '') })),
    by: agent ? 'agent' as const : 'facts' as const
  }
}
