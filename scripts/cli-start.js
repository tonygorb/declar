#!/usr/bin/env node
// The published command. An older Node can't even load the bundle, and says so with a stack trace, so this checks first, in
// words, and only then loads it. Keep the syntax here old enough for Node 14.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major > 23 || (major === 22 && minor >= 19)) await import('./main.js')
else {
  console.error('Declar needs Node 24, or 22.19 or later. You have ' + process.versions.node + '. Get the latest from https://nodejs.org, then run this again.')
  process.exitCode = 1
}
