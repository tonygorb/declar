// The code block's syntax runs (D105): a small tokenizer, not a package, giving only the classes the design defines (.sy-*)
type Kind = 'tg' | 'at' | 'st' | 'kw' | 'pu' | 'cm'
const keywords = new Set(['import', 'from', 'export', 'default', 'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'new', 'class', 'extends', 'async', 'await', 'type', 'interface', 'true', 'false', 'null', 'undefined', 'this', 'typeof', 'in', 'of', 'switch', 'case', 'break', 'try', 'catch', 'throw'])
const shells = new Set(['sh', 'bash', 'shell', 'zsh', 'console', 'terminal'])

/** A file's language for its diff (D105 for diffs, 14 Dec 12:33): CSS, JSON, or markup and script (JSX, TSX, HTML) */
export function langOf(path: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''
  return ['css', 'scss', 'less', 'pcss'].includes(ext) ? 'css' : ext === 'json' ? 'json' : ['html', 'htm', 'jsx', 'tsx', 'js', 'ts', 'mjs', 'cjs', 'vue', 'svelte'].includes(ext) ? ext : ''
}

/** One CSS line, as the design's diffs color it (tools/screens.py hl_css): the selector before "{" as a tag, a property before ":" as an
 *  attribute, values (a --custom-property, a hex color, a number with its unit) as strings, and { } : ; as punctuation */
function css(text: string) {
  const out: { text: string; kind?: Kind }[] = []
  const push = (t: string, kind?: Kind) => { if (!t) return; const last = out[out.length - 1]; if (last && last.kind === kind) last.text += t; else out.push({ text: t, kind }) }
  let rest = text
  const brace = rest.indexOf('{')
  if (brace >= 0 && !/^\s*[\w-]+\s*:[^{]*;/.test(rest.slice(0, brace))) {
    const selector = rest.slice(0, brace), lead = /^\s*/.exec(selector)![0], tail = /\s*$/.exec(selector)![0]
    push(lead); push(selector.trim(), 'tg'); push(tail); push('{', 'pu'); rest = rest.slice(brace + 1)
  }
  let i = 0
  while (i < rest.length) {
    const r = rest.slice(i)
    let m: RegExpExecArray | null
    if ((m = /^\/\*[\s\S]*?(\*\/|$)/.exec(r))) { push(m[0], 'pu'); i += m[0].length; continue }
    if ((m = /^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/.exec(r))) { push(m[0], 'st'); i += m[0].length; continue }
    if ((m = /^([a-z-]+)(\s*):/i.exec(r)) && !/^--/.test(m[1]) || (m = /^(--[\w-]+)(\s*):/.exec(r))) { push(m[1], 'at'); push(m[2]); push(':', 'pu'); i += m[0].length; continue }
    const before = i ? rest[i - 1] : ''
    if (!/[\w-]/.test(before) && (m = /^(--[\w-]+|#[0-9a-f]{3,8}\b|-?\d*\.?\d+(?:px|rem|em|%|ms|s|vh|vw|deg|fr)?\b)/i.exec(r))) { push(m[0], 'st'); i += m[0].length; continue }
    if (/[{};]/.test(r[0])) { push(r[0], 'pu'); i++; continue }
    if ((m = /^[\w-]+/.exec(r))) { push(m[0]); i += m[0].length; continue }
    push(r[0]); i++
  }
  return out
}

/** One JSON line: keys as attributes, strings and numbers as strings, the rest as written */
function json(text: string) {
  const out: { text: string; kind?: Kind }[] = []
  const re = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g
  let at = 0, m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) })
    if (m[1]) { out.push({ text: m[1], kind: m[2] ? 'at' : 'st' }); if (m[2]) out.push({ text: m[2] }) } else out.push({ text: m[3], kind: 'st' })
    at = re.lastIndex
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

/** The text as runs, each plain or one of the design's syntax classes */
export function tokens(text: string, lang = ''): { text: string; kind?: Kind }[] {
  if (lang === 'css') return css(text)
  if (lang === 'json') return json(text)
  if (shells.has(lang) || (!lang && /^(npx|npm|pnpm|yarn|bun|codex|claude|grok|git|cd)\b/.test(text))) {
    // The first word of every command is colored, whatever it is (design, 14 Dec 11:47); a line that continues the one before
    // it (after a trailing backslash) is not a new command
    let continued = false
    return text.split(/(\n)/).flatMap(line => {
      if (line === '\n') return [{ text: line }]
      const m = /^(\s*)(\S+)([\s\S]*)$/.exec(line), was = continued
      continued = /\\\s*$/.test(line)
      return m && !was ? [{ text: m[1] }, { text: m[2], kind: 'cm' as Kind }, { text: m[3] }] : [{ text: line }]
    }).filter(t => t.text)
  }
  const out: { text: string; kind?: Kind }[] = []
  const push = (t: string, kind?: Kind) => { if (!t) return; const last = out[out.length - 1]; if (last && last.kind === kind) last.text += t; else out.push({ text: t, kind }) }
  let i = 0, inTag = false, depth = 0  // depth: braces inside a tag ({ask})
  while (i < text.length) {
    const rest = text.slice(i)
    let m: RegExpExecArray | null
    if ((m = /^(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)/.exec(rest)) && !(inTag && !depth)) { push(m[0], 'pu'); i += m[0].length; continue }
    if ((m = /^("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/.exec(rest))) { push(m[0], 'st'); i += m[0].length; continue }
    if (!inTag && (m = /^(<\/?)([A-Za-z][\w.:-]*)/.exec(rest))) { push(m[1], 'pu'); push(m[2], 'tg'); inTag = true; depth = 0; i += m[0].length; continue }
    if (inTag && !depth) {
      if ((m = /^\/?>/.exec(rest))) { push(m[0], 'pu'); inTag = false; i += m[0].length; continue }
      if ((m = /^[A-Za-z_:@][\w:.-]*/.exec(rest))) { push(m[0], 'at'); i += m[0].length; continue }
      if (rest[0] === '=') { push('=', 'pu'); i++; continue }
      if (rest[0] === '{') { push('{', 'pu'); depth = 1; i++; continue }
      push(rest[0]); i++; continue
    }
    if (inTag && depth) {
      if (rest[0] === '{') depth++
      if (rest[0] === '}' && !--depth) { push('}', 'pu'); i++; continue }
    }
    if ((m = /^[A-Za-z_$][\w$]*/.exec(rest))) { push(m[0], keywords.has(m[0]) ? 'kw' : undefined); i += m[0].length; continue }
    push(rest[0]); i++
  }
  return out
}

