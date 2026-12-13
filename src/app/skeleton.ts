// Loading by what is known (D081, frame f-motion): under 200 ms nothing shows; past that a skeleton of the exact shape shows and
// stays at least 400 ms, so it never flashes (Vercel's Web Interface Guidelines). The state itself never waits on this: what
// is loaded is in the page's data at once; only the picture is held.
import { useEffect, useRef, useState } from 'react'

export const showAfter = 200, holdFor = 400

type Timers = { set: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void; now: () => number }
const real: Timers = { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now() }

/** The skeleton's clock: tell it when loading starts and stops; it says when the skeleton shows and hides. */
export function skeletonClock(onChange: (shown: boolean) => void, timers: Timers = real) {
  let shown = false, since = 0, pending: unknown
  const settle = (next: boolean) => { if (next !== shown) { shown = next; onChange(next) } }
  return (loading: boolean) => {
    timers.clear(pending); pending = undefined
    if (loading && !shown) pending = timers.set(() => { since = timers.now(); settle(true) }, showAfter)
    else if (!loading && shown) pending = timers.set(() => settle(false), Math.max(0, holdFor - (timers.now() - since)))
  }
}

/** True while the skeleton shows. Render the skeleton when it's true, and the content when nothing loads and it's false. */
export function useSkeleton(loading: boolean) {
  const [shown, setShown] = useState(false)
  const clock = useRef<(loading: boolean) => void>(undefined)
  clock.current ??= skeletonClock(setShown)
  useEffect(() => { clock.current!(loading) }, [loading])
  return shown
}
