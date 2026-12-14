import Markdown from 'react-markdown'
import { CodeBlock } from './code-block.tsx'
import type { ReactNode } from 'react'
import type { System } from '../../shared/system.ts'
import { css } from './model.ts'
import { hexRe, linkParts, rehypeReply, webHref } from './reply-shape.ts'

// D067: what goes inside Declar's replies. Agents write Markdown; Declar renders it with a few quiet pieces (app.css "D067",
// design frame sc-reply-plan): inline code is a token pill in Onest, never monospace (D006); a color token shows its swatch; a hex
// value written in the reply gets a swatch inline; lists stay one level; a list item that is only names becomes a block.

// A token pill: placeholders such as <hue> in ink-3 between ‹ ›, a * wildcard in ink-3
function pieces(value: string) {
  // One text run, as the design draws it (the pill's 6px gap is for the swatch only)
  return <span>{value.split(/(<[^<>]+>|\*)/).filter(Boolean).map((part, i) => part === '*' ? <i key={i} className="any">*</i>
    : /^<.+>$/.test(part) ? <i key={i}>{part.slice(1, -1)}</i> : part)}</span>
}

/** A web address as a link, opened in a new tab and given no access back to Declar; anything that isn't http(s) stays text */
export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  return webHref(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>
}
/** Plain text with each reference's shown name as a link to it (the opening "Start from linear.app and are.na.") */
export function Linked({ text, links }: { text: string; links: { label: string; href: string }[] }) {
  return <>{linkParts(text, links).map((part, i) => part.href ? <WebLink key={i} href={part.href}>{part.text}</WebLink> : part.text)}</>
}

export function Reply({ text, system, onToken }: { text: string; system?: System; onToken?: (key: string) => void }) {
  return <Markdown rehypePlugins={[rehypeReply]} components={{
    code: ({ node: _node, children, ...props }) => {
      const p = props as Record<string, unknown>
      if (!p['data-inline']) return <code>{children}</code>
      const shown = String(children ?? '')
      const name = String(p['data-full'] ?? shown)
      if (new RegExp('^' + hexRe.source + '$', 'i').test(name)) return <span className="d-hex"><span className="d-sw" style={{ background: name }} />{name}</span>
      const token = system?.tokens[name]
      // A swatch shows only where the value is known: a color token in this system (D067)
      const swatch = token && token.type === 'color' && system ? css(system, name) : ''
      const inner = <>{swatch && <span className="d-sw" style={{ background: swatch }} />}{pieces(shown)}</>
      return token && onToken ? <button type="button" className="d-tk" title={'Add ' + name + ' to the message'} onClick={() => onToken('token:' + name)}>{inner}</button>
        : <span className="d-tk">{inner}</span>
    },
    // A fenced block is the one code block (D105): the code font, its syntax colors and Copy
    pre: ({ node }) => {
      const code = node?.children[0]
      const text = (function flat(n: unknown): string { const x = n as { type?: string; value?: string; children?: unknown[] }; return x.type === 'text' ? x.value ?? '' : (x.children ?? []).map(flat).join('') })(code).replace(/\n$/, '')
      const lang = code && code.type === 'element' ? String((code.properties?.className as string[] | undefined)?.find(c => c.startsWith('language-'))?.slice(9) ?? '') : ''
      return <CodeBlock text={text} lang={lang} />
    },
    // Every link opens outside Declar, in a new tab, and gives the page no hold on Declar's window; only web addresses link
    a: ({ node: _node, children, href }) => <WebLink href={typeof href === 'string' ? href : ''}>{children}</WebLink>,
    span: ({ node: _node, children, ...props }) => {
      const hex = (props as Record<string, unknown>)['data-hex']
      return typeof hex === 'string' ? <span className="d-hex"><span className="d-sw" style={{ background: hex }} />{children}</span> : <span {...props}>{children}</span>
    }
  }}>{text.replace(/\n*Options:[^\n]*$/, '')}</Markdown>
}

/** A change's description, as the agent wrote it: `code` becomes the D067 pill (a color token with its swatch), never raw
 *  backticks or monospace (live re-test, 13 Dec). The rest stays plain text. */
export function Prose({ text, system }: { text: string; system?: System }) {
  return <>{text.split(/(`[^`\n]+`)/).map((part, i) => {
    if (!/^`.+`$/.test(part)) return part
    const name = part.slice(1, -1)
    if (new RegExp('^' + hexRe.source + '$', 'i').test(name)) return <span key={i} className="d-hex"><span className="d-sw" style={{ background: name }} />{name}</span>
    const token = system?.tokens[name]
    const swatch = token && token.type === 'color' && system ? css(system, name) : ''
    return <span key={i} className="d-tk">{swatch && <span className="d-sw" style={{ background: swatch }} />}{pieces(name)}</span>
  })}</>
}
