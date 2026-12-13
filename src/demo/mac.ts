/** An action that needs Declar on the Mac (D085). The app shows the one dialog for it, not an error line. */
export class MacOnly extends Error {
  constructor() { super('This runs on your Mac.'); this.name = 'MacOnly' }
}
export const macEvent = 'declar-demo-mac'
