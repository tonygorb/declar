// The code block's syntax runs (D105): a small tokenizer, not a package, giving only the classes the design defines (.sy-*)
type Kind = 'tg' | 'at' | 'st' | 'kw' | 'pu' | 'cm'
const keywords = new Set(['import', 'from', 'export', 'default', 'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'new', 'class', 'extends', 'async', 'await', 'type', 'interface', 'true', 'false', 'null', 'undefined', 'this', 'typeof', 'in', 'of', 'switch', 'case', 'break', 'try', 'catch', 'throw'])
const shells = new Set(['sh', 'bash', 'shell', 'zsh', 'console', 'terminal'])

/** The text as runs, each plain or one of the design's syntax classes */
export function tokens(text: string, lang = ''): { text: string; kind?: Kind }[] {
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

