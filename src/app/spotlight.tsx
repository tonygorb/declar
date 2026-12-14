// The spotlight viewer (sc-component-crop, sc-component-used-on, sc-component-used-on-hover; #267-#270): a 1440 x 900
// capture opened full size in the guides' lightbox. At rest every instance is a spotlight: the capture dims 45% and each one
// is a cutout with a white ring 2px outside it, with no labels. Hover or keyboard focus lights one alone: the capture dims 64%,
// the others lose their cutout and their rings fade, and the lit one shows Figma's selection tag. A variant crop opens with its
// one instance lit. The same viewer opens a token's Used on row, with the elements that read the token.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Lightbox } from './guides.tsx'
import { Icon } from './icons.tsx'
import { cx } from './shell.tsx'

type Crop = { x: number; y: number; w: number; h: number }
/** One instance: its box on the capture, and its tag (a component's name and variant, or an element and the property that reads a token) */
export type Spot = { crop: Crop; name: string; detail?: string }
export type Shown = { src: string; screen: string; what: string; spots: Spot[]; /** The instance lit when it opens (a variant crop) */ lit?: number }

/** A box on the capture in percent of the picture, 2px outside the element at any size */
const place = (c: Crop): CSSProperties => ({ x: `calc(${c.x / 14.4}% - 2px)`, y: `calc(${c.y / 9}% - 2px)`, left: `calc(${c.x / 14.4}% - 2px)`, top: `calc(${c.y / 9}% - 2px)`,
  width: `calc(${c.w / 14.4}% + 4px)`, height: `calc(${c.h / 9}% + 4px)` } as CSSProperties)

/** mark: what leads the tag, the cube for a component or a swatch for a token */
export function Spotlight({ shown, close, ask, mark = <Icon name="cube" size={12} /> }: { shown: Shown; close: () => void; ask?: ReactNode; mark?: ReactNode }) {
  // The pointer wins over keyboard focus; either wins over the instance it opened with
  const [hover, setHover] = useState<number>()
  const [focus, setFocus] = useState<number>()
  const lit = hover ?? focus ?? shown.lit
  const tag = useRef<HTMLSpanElement>(null)
  const [side, setSide] = useState({ below: false, right: false })
  // No room above the ring (within 28px of the capture's top): 6px below it. Wider than the space to the capture's right edge:
  // the tag's right edge meets the ring's. Labels never shift sideways to dodge each other; only one shows at a time
  useLayoutEffect(() => {
    const t = tag.current, ring = t?.parentElement, pic = ring?.parentElement
    if (!t || !ring || !pic) return
    setSide({ below: ring.offsetTop < 28, right: pic.clientWidth - ring.offsetLeft < t.offsetWidth })
  }, [lit, shown])
  const holes = lit === undefined ? shown.spots : [shown.spots[lit]]
  // On the app's root (.d, which sizes its icons), so a panel or sheet that opens it (a token's Used on) never clips or contains it
  return createPortal(<Lightbox label={shown.screen + ', ' + shown.what} caption={<><b>{shown.screen}</b> · {shown.what}</>} close={close} ask={ask}>
    <img src={shown.src} alt="" />
    <svg className={cx('dim', lit !== undefined && 'lit')} aria-hidden="true"><defs><mask id="dim-holes"><rect width="100%" height="100%" fill="#fff" />
      {holes.map((s, i) => <rect key={i} rx="6" fill="#000" style={place(s.crop)} />)}</mask></defs><rect width="100%" height="100%" mask="url(#dim-holes)" /></svg>
    {shown.spots.map((s, i) => <span key={i} className={cx('ring', lit !== undefined && (i === lit ? 'on' : 'off'))} style={place(s.crop)} tabIndex={0}
      aria-label={s.name + (s.detail ? ', ' + s.detail : '')} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(undefined)} onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)}>
      {i === lit && <span ref={tag} className={cx('tag', side.below && 'below', side.right && 'right')}>{mark}<b>{s.name}</b>{s.detail && <i>{s.detail}</i>}</span>}</span>)}
  </Lightbox>, document.querySelector('.d') ?? document.body)
}
