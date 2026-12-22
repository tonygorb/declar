import declar from '../.declar/system.json' with { type: 'json' }
import { validateSystem } from './system.ts'

/** Declar's own design system: this repo's .declar/system.json, which the app itself is drawn with. Only the app's build reads it, so
 *  the package doesn't carry the file; the server never imports this. */
export const declarSystem = validateSystem(declar)
