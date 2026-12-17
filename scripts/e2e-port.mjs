// A port no other process holds, from the system: an end-to-end script's Declar server takes one of these, never a guess in a
// fixed range, so a server a killed run left behind can't answer in its place (stress run, 17 Dec: 28 leftover servers held
// ports in 4390 to 5280, and the pages a script opened reached them)
import { createServer } from 'node:net'

export function freePort() {
  return new Promise((done, fail) => {
    const server = createServer()
    server.unref()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)) })
  })
}
