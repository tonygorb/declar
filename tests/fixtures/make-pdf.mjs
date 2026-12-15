// A small PDF with `count` pages, each a colored block and its page number, written by hand so the tests need no package.
export function makePdf(count) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '']
  const kids = []
  for (let i = 0; i < count; i++) {
    const page = objects.length + 1, content = page + 1
    kids.push(page + ' 0 R')
    const stream = `0.19 0.31 0.89 rg 40 600 200 120 re f BT /F1 24 Tf 40 560 Td (Page ${i + 1}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`)
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(at => String(at).padStart(10, '0') + ' 00000 n \n').join('')
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
