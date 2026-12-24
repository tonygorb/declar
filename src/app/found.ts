// What the code says of the components a list shows
import type { StandardRead } from '../../server/standard.ts'

/** The folder components.json names, when every one of these came from it: others are listed beside it once 3 files draw them (design D147) */
export const allFrom = (std: StandardRead | undefined, files: string[]) => std?.componentsFrom && files.every(file => file.startsWith(std.componentsFrom + '/')) ? std.componentsFrom : undefined
/** What the code says of one: its own entry where a file holds several, and by its file alone once the person renamed it */
export const foundOf = (std: StandardRead | undefined, item: { name: string; source: string }) => std?.components.find(c => c.file === item.source && c.name === item.name) ?? (std?.componentsFrom ? std.components.find(c => c.file === item.source) : undefined)
