# Declar

Declar is a local workspace for the design systems humans and agents build together. Browse live specimens, import and export tokens, ask an agent about the approved system, and review suggestions before they become part of the repo.

**[Try the public demo](https://tonygorb.github.io/declar/)**

## Run it

Install Git and Node 22.18 or later. In your app's Git repo:

```sh
npx declarapp
```

The npm package is `declarapp`; the command it installs is `declar`. Declar opens in your browser at `127.0.0.1:4370`.

## Work on Declar

```sh
git clone https://github.com/tonygorb/declar.git
cd declar
npm ci
npm run build:local
npm start -- --repo /absolute/path/to/your-product
```

Use the Declar checkout as the repo path to open the starter that powers Declar. Run `npm run dev` to work on Declar itself. The app listens on `127.0.0.1:4370` by default. Choose another port with `--port`.

## Connect your agents

In Settings, check the status of the official local CLIs. Use `claude auth login` or `codex login` in a terminal and refresh the connection. The composer uses your provider's existing native session. The provider handles usage and credentials. In hosted demo mode, the example conversation is pre-recorded.

External agents connect to the same repo with a stdio MCP server. Set the command to the absolute path to Node and replace both paths below.

```json
{
  "mcpServers": {
    "declar": {
      "command": "/absolute/path/to/node",
      "args": ["/path/to/declar/server/cli.ts", "mcp", "--repo", "/path/to/product"]
    }
  }
}
```

Claude Code and Codex can register the same command with their MCP CLI. In Cursor, use `.cursor/mcp.json` or the MCP settings panel. Grok Build also accepts that format or a project-scoped `.grok/config.toml` with `[mcp_servers.declar]`, `command`, and `args`. Approve the repo-local server in the provider when it prompts. The design tools let external agents search, read, export, and draft. Review drafts in Declar before applying them.

## Review, export, and publish

- Use **Changes** to compare the proposed value with the current value, then apply or reject it.
- Export **DTCG JSON**, **CSS variables**, or **DESIGN.md** from the approved system. CLI example: `node /path/to/declar/server/cli.ts export css --repo /path/to/product`.
- To publish, sign in to GitHub CLI with `gh auth login`. Open a local repo with a GitHub `origin` and check out its latest default-branch commit. Declar publishes an isolated branch with the approved system file and returns a draft PR link.
- Profile, drafts, and threads live in the directory shown in **Settings**. The canonical design system is `.declar/system.json` inside your Git repo.

## Contribute

See [PRODUCT.md](PRODUCT.md) for product decisions and [AGENTS.md](AGENTS.md) for development and verification. Licensed under the GNU Affero General Public License v3.0 ([LICENSE](LICENSE)). The fonts, icons and Library systems keep their upstream licenses.
