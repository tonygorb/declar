// What this computer is called on screen, by system. Declar serves only this computer (127.0.0.1), so the browser's platform is
// the server's too; Node has the same `navigator.platform`.
const name = globalThis.navigator?.platform ?? ''
export const onMac = /mac/i.test(name), onWindows = /win/i.test(name)
/** "Read on this Mac.", "Read on this computer." */
export const here = onMac ? 'this Mac' : 'this computer'
export const Here = onMac ? 'This Mac' : 'This computer'
/** "Its folder stays on your Mac." */
export const yours = onMac ? 'your Mac' : 'your computer'
export const showInFiles = onMac ? 'Show in Finder' : onWindows ? 'Show in File Explorer' : 'Show in folder'
/** What the terminal is called there */
export const terminal = onMac ? 'Terminal' : 'a terminal'
/** A shortcut as this computer's keyboard has it: ⌘K on a Mac, Ctrl+K elsewhere */
export const keys = (key: string, mac = onMac) => mac ? '⌘' + key : 'Ctrl+' + key
/** One key of a shortcut: ⌘ is Ctrl, ⇧ is Shift and ⌫ is Backspace off a Mac */
export const keyName = (key: string, mac = onMac) => mac ? key : ({ '⌘': 'Ctrl', '⇧': 'Shift', '⌫': 'Backspace', '↵': 'Enter' } as Record<string, string>)[key] ?? key
/** A path as a person reads it: the home folder is ~ (/Users/maya, /home/maya, C:\Users\maya) */
export const shortPath = (path: string) => path.replace(/^(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\\/]+(?=[\\/]|$)/, '~')
/** The last part of a path, whichever way its slashes lean */
export const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path
