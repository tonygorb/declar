// Hash routes, one per place on the design's Sitemap: Home, Projects, Library, Settings, First run, and a project's areas.
import { useEffect, useState } from 'react'

export const areas = {
  overview: { title: 'Overview' }, screens: { title: 'Screens' }, changes: { title: 'Changes' },
  color: { title: 'Color' }, typography: { title: 'Typography' }, spacing: { title: 'Spacing' }, radius: { title: 'Radius and borders' },
  elevation: { title: 'Elevation' }, motion: { title: 'Motion' }, components: { title: 'Components' }, guidelines: { title: 'Guidelines' }
} as const
export type Area = keyof typeof areas
// An area's views sit centered in the bar (components.VIEWS)
const views: Partial<Record<Area, { id: string; title: string }[]>> = {
  color: [{ id: 'overview', title: 'Overview' }, { id: 'tokens', title: 'Tokens' }, { id: 'contrast', title: 'Contrast' }],
  typography: [{ id: 'overview', title: 'Overview' }, { id: 'tokens', title: 'Tokens' }]
}
export const viewsOf = (area: Area) => views[area]

export type Route =
  | { page: 'home' | 'projects' | 'library' | 'settings' | 'welcome' }
  | { page: 'first'; step: number }
  | { page: 'project'; id: string; area: Area; view?: string; entry?: string }

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'p' && parts[1]) {
    const area = (parts[2] && parts[2] in areas ? parts[2] : 'overview') as Area
    return { page: 'project', id: parts[1], area, view: parts[3], entry: parts[4] }
  }
  if (parts[0] === 'first') return { page: 'first', step: Number(parts[1]) || 1 }
  if (parts[0] === 'projects' || parts[0] === 'library' || parts[0] === 'settings' || parts[0] === 'welcome') return { page: parts[0] }
  return { page: 'home' }
}

export function href(route: Route): string {
  if (route.page === 'project') return '#/' + ['p', route.id, route.area, route.view, route.entry].filter(Boolean).map(x => encodeURIComponent(x!)).join('/')
  if (route.page === 'first') return '#/first/' + route.step
  return route.page === 'home' ? '#/' : '#/' + route.page
}
export const go = (route: Route) => { location.hash = href(route) }

export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const change = () => setRoute(parse(location.hash))
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  return route
}
