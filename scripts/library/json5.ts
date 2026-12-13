// JSON5 as Primer writes its token sources (comments, bare keys, single quotes, trailing commas), read without eval.
/** JSON5 text to a value: rewritten to JSON, then parsed. */
export function parseJson5(text: string): unknown {
  let out = '', i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 2; continue }
    if (c === '"' || c === "'") {
      let s = ''; i++
      while (text[i] !== c) { if (text[i] === '\\') { s += text[i] + text[i + 1]; i += 2 } else { s += text[i] === '"' ? '\\"' : text[i]; i++ } }
      i++; out += '"' + s.replace(/\\'/g, "'") + '"'; continue
    }
    if (/[A-Za-z_$]/.test(c)) {
      let w = ''; while (i < n && /[\w$-]/.test(text[i])) w += text[i++]
      let j = i; while (/\s/.test(text[j] ?? '')) j++
      out += text[j] === ':' ? JSON.stringify(w) : w; continue
    }
    if (c === ',') { let j = i + 1; while (j < n && (/\s/.test(text[j]) || (text[j] === '/' && (text[j + 1] === '/' || text[j + 1] === '*')))) { if (text[j] === '/') { j = text[j + 1] === '/' ? text.indexOf('\n', j) : text.indexOf('*/', j) + 2 } else j++ }
      if (text[j] === '}' || text[j] === ']') { i++; continue } }
    out += c; i++
  }
  return JSON.parse(out)
}
