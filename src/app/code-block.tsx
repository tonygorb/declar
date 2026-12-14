// One code block for every multi-character code or command block (D105): the component page's example, the npx and mcp
// commands (Guides, the browser demo, an agent set up by hand) and fenced code in Declar's replies. The code font, GitHub's
// light and dark syntax colors (design components.css, .sy-*), and a copy button that shows on hover or focus.
// The colors come from a small tokenizer (syntax.ts), not a package: tags, attributes, strings, keywords and punctuation or comments
// are all the classes the design defines. Shell commands stay plain ink but for the program name of an agent's own CLI (#265).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './icons.tsx'
import { tokens } from './syntax.ts'
import './code-block.css'

/** The highlighted runs, for a block whose container is drawn elsewhere (Declar's replies) */
export const Highlighted = ({ text, lang }: { text: string; lang?: string }) => <>{tokens(text, lang).map((t, i) => t.kind ? <span key={i} className={'sy-' + t.kind}>{t.text}</span> : t.text)}</>

/** A copy button that says "Copied" for 1.5 s (D105) */
function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => { void navigator.clipboard?.writeText(text); setCopied(true); clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1500) }
  return <button type="button" className="d-ib cp" aria-label={copied ? 'Copied' : 'Copy'} title={copied ? undefined : 'Copy'} onClick={copy}>
    <Icon name={copied ? 'check' : 'copy'} size={14} />{copied && <span className="d-tip" role="status">Copied</span>}</button>
}

/** className: the block's place ("snip", "code"; "snip sc" on a gray surface, #265) */
export function CodeBlock({ text, lang, className = 'd-code', copy, after }: { text: string; lang?: string; className?: string; /** What Copy puts on the clipboard, when it isn't the text as shown */ copy?: string; after?: ReactNode }) {
  return <div className={className}><Highlighted text={text} lang={lang} /><Copy text={copy ?? text} />{after}</div>
}
