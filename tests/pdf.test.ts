import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
// @ts-expect-error a plain .mjs fixture
import { makePdf } from './fixtures/make-pdf.mjs'

// References take PDFs (build questions 15 Dec 18:45): the first 20 pages rendered at 2x with macOS's PDFKit, no package
const root = mkdtempSync(join(tmpdir(), 'declar-pdf-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
after(() => rmSync(root, { recursive: true, force: true }))
const { readPdf, pagesOf, pdfPage, pdfOffMac } = await import('../server/pdf.ts')

test('a 24-page PDF: Declar reads the first 20 pages, each at 2x', { skip: process.platform !== 'darwin' }, () => {
  const read = readPdf({ name: 'brand-guide.pdf', data: (makePdf(24) as Buffer).toString('base64') })
  assert.equal(read.pages, 24)
  assert.equal(read.read, 20)
  assert.equal(pagesOf(read.id, read.read).length, 20)
  const png = pdfPage(read.id, 1)!
  assert.equal(png.readUInt32BE(16), 1224)  // PNG width: 612 pt at 2x
  assert.equal(pdfPage(read.id, 21), undefined)
  assert.equal(pdfPage('../../etc', 1), undefined)
})

test('a file that is not a PDF says so in plain words', { skip: process.platform !== 'darwin' }, () => {
  assert.throws(() => readPdf({ name: 'notes.pdf', data: Buffer.from('hello').toString('base64') }), /Declar can’t read notes\.pdf/)
})

test('off a Mac, PDFs wait', { skip: process.platform === 'darwin' }, () => {
  assert.throws(() => readPdf({ name: 'a.pdf', data: '' }), new RegExp(pdfOffMac))
})
