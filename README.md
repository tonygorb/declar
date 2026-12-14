<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.png">
  <img src="docs/assets/readme-banner-light.png" alt="Declar: Design, declared." width="100%">
</picture>

# Declar

Declar is the home of your app's design system. It runs on your machine, reads the system from your repo, and shows every token as it is today. You fix it with your own coding agent or by hand, and every change goes back to your code as a draft pull request. Nothing changes on main until you merge it.

## Quick start

You need Git and Node 22.18 or later. In your app's repo:

```sh
cd your-app
npx declarapp
```

Declar opens in your browser at http://127.0.0.1:4370. Press Ctrl+C in the terminal to stop it.

<img src="docs/assets/hero-demo.gif" alt="You ask Declar for the new brand green. Declar checks its contrast, you apply it, and it opens a draft pull request." width="100%">

## What you can do

- **See** every color, type style and token of your app, with its value in each mode.
- **Fix** it with your agent: ask in plain words, review the change, then apply it.
- **Ship** each change as a draft pull request that you review and merge.
- **Import** a system from your code, Figma, a tokens file or references, or start fresh.
- **Light and dark**: every token keeps a value for each mode.

## Works with

Claude Code, Codex, OpenCode and Grok Build. Declar uses the agent you already have, on your own sign-in.

## Status

Beta. Expect rough edges, and please [open an issue](https://github.com/tonygorb/declar/issues) when something breaks.

## License

[AGPL-3.0](https://github.com/tonygorb/declar/blob/main/LICENSE)
