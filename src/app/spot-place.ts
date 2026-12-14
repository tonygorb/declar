// Where the spotlight viewer draws a ring and its tag (spotlight.tsx), kept inside the picture: a box that reaches the capture's
// edge (a full-width header) is ringed up to the edge, never past it, and its tag stays on the picture (usability spotlight-3494e04)
type Crop = { x: number; y: number; w: number; h: number }

/** A box on a 1440 x 900 capture as CSS percent of the picture, 2px outside the element, clamped to the picture */
export function placeOf(c: Crop) {
  const left = `max(0px, calc(${c.x / 14.4}% - 2px))`, top = `max(0px, calc(${c.y / 9}% - 2px))`
  const right = `min(100%, calc(${(c.x + c.w) / 14.4}% + 2px))`, bottom = `min(100%, calc(${(c.y + c.h) / 9}% + 2px))`
  return { left, top, x: left, y: top, width: `calc(${right} - ${left})`, height: `calc(${bottom} - ${top})` }
}

/** The tag's left edge, in px from the ring's: 1.5px left of the ring (the ring's outer edge); right-aligned to it when it would
 *  pass the picture's right edge; never outside the picture */
export function tagLeft(ringLeft: number, ringWidth: number, tagWidth: number, picWidth: number) {
  let at = ringLeft - 1.5
  if (at + tagWidth > picWidth) at = ringLeft + ringWidth + 1.5 - tagWidth
  at = Math.min(Math.max(at, 0), Math.max(0, picWidth - tagWidth))
  return at - ringLeft
}
