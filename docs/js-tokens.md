# JavaScript tokens in Import from code (D097)

Some systems ship their tokens only as JavaScript objects (`@fluentui/tokens`: `webLightTheme`, `webDarkTheme`, …).
Import from code reads them from the package's own built entry in the app's `node_modules`, the file its `package.json`
names under `exports` or `main`. No TypeScript is compiled and none of the app's own code runs.

## Where it runs

`server/js-tokens.ts` starts a separate Node process for each package:

```
node --permission --allow-fs-read=<app>/node_modules --allow-fs-read=<guard> --allow-fs-read=<reader>
     --max-old-space-size=256 --disallow-code-generation-from-strings
     --import server/sandbox/guard.mjs server/sandbox/read.mjs <entry>
```

- No `--allow-fs-write`, `--allow-child-process`, `--allow-worker`, `--allow-addons` or `--allow-wasi`: the permission
  model refuses all of them.
- The environment is empty (no tokens or keys), the working folder is a new temp folder, removed afterwards.
- A 5 second limit; past it the process is killed and the dialog says "it took too long to load".
- `read.mjs` imports the entry and walks each export with `Object.getOwnPropertyDescriptor`: getters are never called,
  functions and classes are skipped, a leaf is kept when it is a string or a finite number. It prints one JSON object.

## The network, by platform and Node version

| Layer | Node 24 | Node 25 and later |
|---|---|---|
| `--permission` denies the network | no (Node 24 has no network permission) | yes (`--allow-net` is not given) |
| `guard.mjs`: `fetch`, `WebSocket`, `EventSource` deleted; `net`, `http`, `https`, `http2`, `tls`, `dgram`, `dns`, `child_process`, `worker_threads`, `cluster`, `inspector` resolve to a module that throws | yes | yes |
| macOS: `sandbox-exec` with `(deny network*)` | yes, on macOS | yes, on macOS |

The package is read as soon as the folder is opened, so it only runs where macOS holds it: `sandbox-exec` denies the network
and every file of the person's outside `node_modules` (Node follows a link out of the folder it allows). On other systems a
package made to hurt could get past the guard (security audit, 24 Dec), so it isn't run, and the dialog says why.

`tests/js-tokens.test.ts` runs a package that tries `fetch`, `http`, `https`, `net`, `tls`, `dgram`, `dns`,
`child_process`, `worker_threads`, a write, a read outside `node_modules` and the environment, and expects each to be
refused; and one that loops forever, which is stopped.

## What comes in

Exports whose keys mostly match (80% or more) form one mode set; each is a mode named by its export. Every other export's
leaves are tokens named by their path. Types follow the CSS variable rules (`shared/css-tokens.ts`); anything else is
kept as written. Keys in only some themes are counted and said.

## The dialog (sc-code-import-js, -install, -failed)

- Read: "Found 459 tokens in @fluentui/tokens. Its 7 themes come in as modes."
- Not installed: "Found @fluentui/tokens, but it isn't installed yet. Declar asks before installing it." Import opens the
  import's card, which asks before running the install; the package is read once it's installed.
- Can't read: "Couldn't read @fluentui/tokens: <reason>." with Try again. Other sources in the folder still come in.
