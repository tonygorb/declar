// A PDF as references (card 15 Dec 18:35, "Add PDFs, skip video"; build questions 15 Dec 18:45): Declar renders its
// first 20 pages at 2x with macOS's own PDFKit, through osascript, so no package is added. The pages stay on this Mac, under
// Declar's data folder, for the agent to look at and for the browser to measure their colors.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { dataPath } from './store.ts'

/** The most pages Declar reads from one PDF */
export const pdfPages = 20
export const pdfOffMac = 'PDFs need macOS for now.'

// JXA: open the PDF with PDFKit, draw each of the first `limit` pages at `scale` into a PNG, and answer the page count
const render = `ObjC.import('PDFKit'); ObjC.import('AppKit')
function run(argv) {
  const [input, out, scale, limit] = [argv[0], argv[1], Number(argv[2]), Number(argv[3])]
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(input))
  if (!doc || doc.isNil()) return 'unreadable'
  const n = doc.pageCount
  for (let i = 0; i < Math.min(n, limit); i++) {
    const page = doc.pageAtIndex(i)
    const box = page.boundsForBox($.kPDFDisplayBoxMediaBox)
    const image = page.thumbnailOfSizeForBox($.NSMakeSize(Math.round(box.size.width * scale), Math.round(box.size.height * scale)), $.kPDFDisplayBoxMediaBox)
    const png = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $())
    png.writeToFileAtomically(out + '/' + (i + 1) + '.png', true)
  }
  return String(n)
}`

const folder = (id: string) => join(dataPath, 'runtime', 'pdf', id)

/** Renders a dropped PDF's first pages; answers its id, its page count and how many pages Declar read */
export function readPdf(input: { name: string; data: string }) {
  if (process.platform !== 'darwin') throw new Error(pdfOffMac)
  const id = randomUUID(), dir = folder(id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'file.pdf'), Buffer.from(input.data, 'base64'))
  writeFileSync(join(dir, 'render.js'), render)
  const run = spawnSync('osascript', ['-l', 'JavaScript', join(dir, 'render.js'), join(dir, 'file.pdf'), dir, '2', String(pdfPages)], { encoding: 'utf8', timeout: 120_000 })
  const pages = Number(run.stdout.trim())
  if (run.status !== 0 || !Number.isInteger(pages) || pages < 1) throw new Error('Declar can’t read ' + input.name + '. Export it as a PDF again and drop that.')
  return { id, pages, read: Math.min(pages, pdfPages) }
}

/** The pages Declar rendered, as pictures for the agent */
export function pagesOf(id: string, read: number) {
  return Array.from({ length: read }, (_, i) => ({ path: join(folder(id), i + 1 + '.png'), page: i + 1 })).filter(item => /^[0-9a-f-]{36}$/.test(id) && existsSync(item.path))
    .map(({ path }) => ({ path, data: readFileSync(path).toString('base64'), media: 'image/png' }))
}
/** One rendered page, as PNG bytes (undefined when there is no such page) */
export function pdfPage(id: string, page: number) {
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isInteger(page) || page < 1 || page > pdfPages) return undefined
  const path = join(folder(id), page + '.png')
  return existsSync(path) ? readFileSync(path) : undefined
}
