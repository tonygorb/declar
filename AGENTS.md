# Working on Declar

Read [PRODUCT.md](PRODUCT.md) before changing scope. Record explicit product decisions there when the scope changes. Check Git history for implementation progress.

- Use Node 22 or later. Run `npm ci`, then `npm run dev` for the local workspace.
- Run `npm run check`, `npm test`, and `npm run build` before calling a change complete.
- The browser, agent composer, and stdio MCP server share the domain operations. Keep approval and publishing human-controlled.
- Treat approved tokens as the source for CSS output. Use the shipped starter to keep the product and preview in sync.
