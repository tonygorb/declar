# Declar

Declar is the home of an app's design system. People who build apps with AI agents, and design teams who keep their system in Figma, bring their system in, see it as it is, fix it with their own agent or by hand, and ship every change back to the code as a pull request.

## Product decisions

- v0.1 is a free, open-source (AGPL-3.0) local web app. It starts with one command, `npx declarapp`, inside a Git repo and opens in the browser. There are no accounts. GitHub is optional and is needed only to publish.
- A repo owns its system in `.declar/system.json`, and a person approves every change. Agents can read the system, search it, export it and draft changes. Publishing opens a draft pull request; nothing changes on main until it is merged.
- Tokens follow the DTCG format (2025.10): every token type, including composites, and any number of modes (Light and Dark, or more).
- Ways in: start blank, start from references, import from Figma or a tokens file, import from code, or start from an open system in the Library. Check finds problems such as low contrast and proposes fixes.
- Declar runs the agent the person already has, on their own sign-in: Claude Code, Codex, OpenCode or Grok Build. Outside agents connect once for every project on the computer.
- Declar keeps the system, not the app's screens: it does not design pages.
- Later: a hosted version. Everything Declar writes stays AGPL-3.0, so a hosted copy must share its source.
