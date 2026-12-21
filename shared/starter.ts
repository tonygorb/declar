import declar from '../.declar/system.json' with { type: 'json' }
import starter from '../library/starter.json' with { type: 'json' }
import { validateSystem } from './system.ts'

/** The example system a new project can start from. Its values are fixed; Declar's own system changes without it. */
export const starterSystem = validateSystem(starter)
/** Declar's own design system: this repo's .declar/system.json, which the app itself is drawn with */
export const declarSystem = validateSystem(declar)

export const references = [
  { name: 'Primer', team: 'GitHub', initial: 'P', color: '#eef1ff', url: 'https://primer.style/', description: 'Study how dense product interfaces keep navigation, actions, and status legible.' },
  { name: 'Carbon', team: 'IBM', initial: 'C', color: '#e8f0f4', url: 'https://carbondesignsystem.com/', description: 'Explore foundations and component guidance for complex enterprise products.' },
  { name: 'USWDS', team: 'U.S. General Services Administration', initial: 'U', color: '#f5ede3', url: 'https://designsystem.digital.gov/', description: 'Learn from accessibility guidance designed for public services.' }
]
