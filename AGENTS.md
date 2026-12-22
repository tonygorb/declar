# Working on Declar

Read [PRODUCT.md](PRODUCT.md) before changing scope and [DESIGN.md](DESIGN.md) before changing the interface. Setup and commands are in [docs/development.md](docs/development.md).

- Use Node 24, or 22.19 or later. Run `npm ci`, then `npm run dev` for the local workspace.
- Run `npm run check` and `npm test` before calling a change complete. End-to-end scripts: `npm run build:local` and `npm run build` (the browser demo), then `npm run e2e`.
- Tests run in a safe environment (`tests/fixtures/safe-env.mjs`): a scratch home, stand-in agents and a stand-in `gh`. Never let a test reach a real agent, a real GitHub account or the person's own data.
- The browser, the agent composer and the stdio MCP server share the same domain operations. Approval and publishing stay with the person.
