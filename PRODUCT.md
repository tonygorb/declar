# Declar

Declar is the source of truth that humans and agents use to build, reuse, and maintain a design system. The first audience is small teams shipping web products with AI agents. The long-term goal is to use the same approved design decisions across websites, apps, and brand materials.

## Product decisions

- v0.1 is a free, open-source (AGPL-3.0) local browser app launched from a Git repo, with a public, no-login sample workspace.
- A repo owns its system and the human owns approval. An agent can look up, export, or propose system changes. GitHub handles merge.
- Claude Code leads the local composer, followed by Codex. Each owns its native sign-in. Cursor and Grok Build connect through external MCP. A future hosted product uses provider APIs.
- The app uses warm neutral surfaces, ink text, cobalt accents, and live specimens. Navigation, specimen, and review remain in context.
- Start with one theme, one system per repo, one installable starter, and DTCG token import. Link to existing component sources or stories. The local shell includes an editable profile, settings, help, and recent workspaces.
- Defer hosted accounts, billing, desktop packaging, and live Figma or Storybook sync.
- Everything Declar writes is AGPL-3.0 (12 Dec): the local app now, and the hosted version (accounts, multiplayer) later, so a hosted copy of Declar must share its source.

## Beta acceptance

An invited user can open a repo, import tokens or start from the kit, connect an agent, reuse a real component and review a proposed design decision. They can export the system or open a draft PR containing only the approved system file. A public sample exercises the workflow without provider credentials.

Run a pilot with eight active web builders. Aim for five to reuse a real token or component in their repo within 15 minutes and three to return within seven days. Compare reuse, invented values, and manual corrections on the same task with and without Declar. Dogfood a token change across Declar, its specimen, and the example app.
