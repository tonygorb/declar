// Hash routes, one per place on the design's Sitemap: Home, Projects, Library, Guides, Settings, First run, and a project's areas.
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const areas = {
  overview: { title: 'Overview' }, preview: { title: 'Preview' }, screens: { title: 'Screens' }, changes: { title: 'Changes' },
  color: { title: 'Color' }, typography: { title: 'Typography' }, spacing: { title: 'Spacing' }, radius: { title: 'Radius and borders' },
  elevation: { title: 'Elevation' }, motion: { title: 'Motion' }, layout: { title: 'Layout' }, 'z-index': { title: 'Z-index' }, opacity: { title: 'Opacity' }, other: { title: 'Other' }, components: { title: 'Components' }, guidelines: { title: 'Guidelines' }
} as const
export type Area = keyof typeof areas
// An area's views sit centered in the bar (components.VIEWS)
const views: Partial<Record<Area, { id: string; title: string }[]>> = {
  color: [{ id: 'overview', title: 'Overview' }, { id: 'tokens', title: 'Tokens' }, { id: 'contrast', title: 'Contrast' }],
  typography: [{ id: 'overview', title: 'Overview' }, { id: 'tokens', title: 'Tokens' }]
}
export const viewsOf = (area: Area) => views[area]

// Settings is a page with its own address per tab (D064): #/settings/usage, and Connect in place at #/settings/outside-agents/connect
export const settingsSlugs = { profile: 'Profile', agents: 'Agents', usage: 'Usage', 'outside-agents': 'Outside agents', appearance: 'Appearance', about: 'About' } as const
export type SettingsSlug = keyof typeof settingsSlugs
export const slugOf = (tab: string) => (Object.keys(settingsSlugs) as SettingsSlug[]).find(slug => settingsSlugs[slug] === tab) ?? 'profile'

export type Route =
  | { page: 'home' | 'projects' | 'trash' | 'library' | 'welcome' }
  | { page: 'settings'; tab: SettingsSlug; sub?: string }
  | { page: 'first'; step: number }
  | { page: 'guides'; guide?: string }
  | { page: 'project'; id: string; area: Area; view?: string; entry?: string }

// Areas with no views: the address after the area is the picked entry (#/p/<id>/spacing/space.2), never a view
const flat = new Set<string>(['spacing', 'radius', 'elevation', 'motion', 'other'])
export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'p' && parts[1]) {
    const area = (parts[2] && parts[2] in areas ? parts[2] : 'overview') as Area
    if (flat.has(area)) return { page: 'project', id: parts[1], area, ...(parts[3] ? { entry: parts[3] } : {}) }
    return { page: 'project', id: parts[1], area, view: parts[3], entry: parts[4] }
  }
  if (parts[0] === 'guides') return { page: 'guides', guide: parts[1] }
  if (parts[0] === 'first') return { page: 'first', step: Number(parts[1]) || 1 }
  if (parts[0] === 'settings') return { page: 'settings', tab: parts[1] && parts[1] in settingsSlugs ? parts[1] as SettingsSlug : 'profile', ...(parts[2] ? { sub: parts[2] } : {}) }
  if (parts[0] === 'projects' && parts[1] === 'trash') return { page: 'trash' }
  if (parts[0] === 'projects' || parts[0] === 'library' || parts[0] === 'welcome') return { page: parts[0] }
  return { page: 'home' }
}

export function href(route: Route): string {
  if (route.page === 'project') return '#/' + ['p', route.id, route.area, flat.has(route.area) ? undefined : route.view, route.entry].filter(Boolean).map(x => encodeURIComponent(x!)).join('/')
  if (route.page === 'first') return '#/first/' + route.step
  if (route.page === 'guides') return '#/guides' + (route.guide ? '/' + encodeURIComponent(route.guide) : '')
  if (route.page === 'settings') return '#/settings/' + route.tab + (route.sub ? '/' + route.sub : '')
  if (route.page === 'trash') return '#/projects/trash'
  return route.page === 'home' ? '#/' : '#/' + route.page
}
export const go = (route: Route) => { location.hash = href(route) }

// Moving between places cross-fades (D081: 160 ms) and the sidebar and rail morph into each other (240 ms; view-transition-name
// d-nav, d-logo in app.css), with the View Transitions API where the browser has it. Under reduced motion the fade stays and
// the morph holds still (app.css).
export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.hash))
  const now = useRef(route)
  now.current = route
  useEffect(() => {
    const change = () => {
      const next = parse(location.hash)
      // Cross-fade only when the page itself changes. Picking a row or a step inside a page swaps in place: a transition there
      // would also hold the pointer for its 160 ms and swallow the second click of a double-click.
      const { entry: _a, ...from } = now.current as Route & { entry?: string }
      const { entry: _b, ...to } = next as Route & { entry?: string }
      const same = JSON.stringify(from) === JSON.stringify(to) || (from.page === 'first' && to.page === 'first')
      if (same || !document.startViewTransition || document.visibilityState !== 'visible') { setRoute(next); return }
      // A transition the browser skips (the tab went hidden mid-change) still lands the new page; only its animation is lost
      // The browser may run this after the address has changed again (Library, then straight back Home), so it draws the address as it
      // is by then, never the one it started with
      const shift = document.startViewTransition(() => flushSync(() => setRoute(parse(location.hash))))
      shift.ready.catch(() => undefined); shift.finished.catch(() => undefined); shift.updateCallbackDone.catch(() => undefined)
    }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  return route
}
