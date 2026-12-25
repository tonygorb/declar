// One code block for every multi-character code or command block (D105): the component page's example, the npx and mcp
// commands (Guides, the browser demo, an agent set up by hand) and fenced code in Declar's replies. The code font, GitHub's
// light and dark syntax colors (design components.css, .sy-*), and a copy button that shows on hover or focus.
// The colors come from a small tokenizer (syntax.ts), not a package: tags, attributes, strings, keywords and punctuation or comments
// are all the classes the design defines. In a shell command only its first word is colored (#265; design 14 Dec 11:47).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons.tsx'
import { langOf, tokens } from './syntax.ts'
import './code-block.css'

/** The highlighted runs, for a block whose container is drawn elsewhere (Declar's replies) */
export const Highlighted = ({ text, lang }: { text: string; lang?: string }) => <>{tokens(text, lang).map((t, i) => t.kind ? <span key={i} className={'sy-' + t.kind}>{t.text}</span> : t.text)}</>

/** One line of a diff (D105 for diffs, 14 Dec 12:33): the code font, colored for the file's language, wrapped as the row is */
export const DiffCode = ({ text, path }: { text: string; path: string }) => <code><Highlighted text={text} lang={langOf(path)} /></code>

/** A copy button that says "Copied" for 1.5 s (D105), in the design's .d-tip 6px above it. The bubble is drawn on the app's root, so a
 *  sheet or dialog body that scrolls never clips it (usability recheck-bda7f76) */
export function Copy({ text, className = 'd-ib cp', bare, children }: { text: string; className?: string; /** Words only, on a line that begins with its own icon (sc-components-wont-start, sc-change-applied-some) */ bare?: boolean; /** A button with words (Copy request) keeps them */ children?: ReactNode }) {
  const [at, setAt] = useState<{ bottom: number; right: number }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = (event: React.MouseEvent<HTMLButtonElement>) => {
    void navigator.clipboard?.writeText(text)
    const r = event.currentTarget.getBoundingClientRect()
    setAt({ bottom: innerHeight - r.top + 6, right: innerWidth - r.right })
    clearTimeout(timer.current); timer.current = setTimeout(() => setAt(undefined), 1500)
  }
  return <button type="button" className={className} aria-label={children ? undefined : at ? 'Copied' : 'Copy'} title={at || children ? undefined : 'Copy'} onClick={copy}>
    {!bare && <Icon name={at ? 'check' : 'copy'} size={14} />}{children}{at && createPortal(<span className="d-tip cpt" role="status" style={at}>Copied</span>, document.querySelector('.d') ?? document.body)}</button>
}

/** className: the block's place ("snip", "code"; "snip sc" on a gray surface, #265) */
export function CodeBlock({ text, lang, className = 'd-code', copy, after }: { text: string; lang?: string; className?: string; /** What Copy puts on the clipboard, when it isn't the text as shown */ copy?: string; after?: ReactNode }) {
  // The text scrolls sideways inside; the block itself doesn't, so the Copied bubble above the button is never clipped
  return <div className={className}><div className="scr"><Highlighted text={text} lang={lang} /></div><Copy text={copy ?? text} />{after}</div>
}
