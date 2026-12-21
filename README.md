<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.png">
  <img src="docs/assets/readme-banner-light.png" alt="Declar: Design, declared." width="100%">
</picture>

# Declar

**The home of your app's design system.** You build your app with Claude Code, Codex or another agent. Declar shows the colors, type, spacing and components your app really uses, helps you fix them, and gives your agent one place to look them up. Every change waits for your yes.

It runs on your computer, on the agent you already have. No account, free and open source.

## Quick start

You need [Git](https://git-scm.com) and [Node](https://nodejs.org) 22.18 or later. In your app's folder:

```sh
cd your-app
npx declarapp
```

Declar opens in your browser at http://127.0.0.1:4370 and asks a few short questions. Press Ctrl+C in the terminal to stop it.

Want to look first? [Try the demo in your browser](https://tonygorb.github.io/declar/), with nothing to install.

<img src="docs/assets/hero-demo.gif" alt="Someone asks Declar to use a new brand green. Declar finds that white text is hard to read on it and drafts a darker green. They apply the change and open a draft pull request." width="100%">

## How it works

1. **Bring your system in.** Declar reads it from your code, a Figma file, a tokens file, or links and images you like. You can also start from an open system (Primer or Tailwind CSS), or start blank.
2. **Ask for a change, or edit by hand.** "Use our new brand green." Declar drafts it and shows what changes, down to the line of code. **Apply** writes it to your files, and **Revert** takes it back.
3. **Publish.** Declar opens a draft pull request on GitHub. Nothing changes on main until you merge it.

**Check** finds text that is hard to read, values typed by hand, and tokens that repeat or aren't used, and drafts the fixes. When you turn a change down and say why, Declar can keep the reason as a rule your agents get too.

## Use it from your own agent

Keep working where you work now. In Declar, open **Settings › Outside agents** and click **Connect** next to Claude Code, Claude Desktop, Codex, Grok Build or OpenCode. One time is enough for every project on your computer.

Then ask your agent for screens as you always do. It can look up your tokens, components and rules while it builds. When it wants to change the system, it drafts the change, and the draft waits for you in Declar. An outside agent can't apply or publish.

## What stays on your computer

- Your system is one file in your repo, `.declar/system.json`, in the open [DTCG](https://www.designtokens.org) format. Your conversations and drafts stay in a folder on your computer.
- Declar has no accounts and collects no usage data.
- What you ask goes to the agent you picked, on your own sign-in and plan. Declar goes online for things you use, such as a link you add as a reference, a font from Google Fonts or Fontshare, or GitHub when you publish.

## Take it out

```sh
npx declarapp export css    # CSS variables
npx declarapp export json   # DTCG tokens
npx declarapp export md     # DESIGN.md, for people and agents
```

Add `> tokens.css` to save it as a file. The app also exports Figma variables.

## Beta

Declar is built and tested on a Mac. It hasn't been tested on Windows or Linux yet. Expect rough edges, and please [open an issue](https://github.com/tonygorb/declar/issues) when something breaks or doesn't make sense. We aren't taking outside code yet; [CONTRIBUTING.md](CONTRIBUTING.md) says why. For a security problem, see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Tony Gorb. [AGPL-3.0](LICENSE): use it, change it and share it. If you let other people use a changed version, you share your changes with them under the same license. The license covers the code, not the [Declar name and logo](TRADEMARK.md). Fonts, icons and Library systems [keep their own licenses](THIRD-PARTY-NOTICES.txt).
