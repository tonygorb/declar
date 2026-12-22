<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.png">
  <img src="docs/assets/readme-banner-light.png" alt="Declar: Design, declared." width="100%">
</picture>

# Declar

**The home of your app's design system.** You build your app with Claude Code, Codex or another agent. Declar shows the colors, type, spacing and components your app really uses, helps you fix them, and gives your agent one place to look them up. Nothing an agent suggests is saved until you say yes.

It runs on your computer and uses the agent you already have: Claude Code, Codex, OpenCode or Grok Build. No account, free and open source.

## Quick start

You need [Git](https://git-scm.com) and [Node](https://nodejs.org) 24, or 22.19 or later. In your app's folder (if it isn't a Git repo yet, run `git init` there first):

```sh
cd your-app
npx declarapp
```

Declar opens in your browser at http://127.0.0.1:4370 and asks a few short questions. Press Ctrl+C in the terminal to stop it.

Want to look first? [Try the demo in your browser](https://tonygorb.github.io/declar/), with nothing to install.

<img src="docs/assets/hero-demo.gif" alt="Someone asks Declar to use a new brand green. Declar finds that white text is hard to read on it and drafts a darker green. They apply the change and open a draft pull request." width="100%">

*Recorded in Declar with a scripted reply. A real agent takes longer.*

## How it works

1. **Bring your system in.** Declar reads your colors, type and spacing from your code, a Figma file (.fig), a tokens file, or links and images you like. Each value gets a name, called a token. You can also start from an open system (Primer or Tailwind CSS), or start blank.
2. **Ask for a change, or edit by hand.** "Use our new brand green." Declar drafts it and shows what changes, down to the line of code. **Apply** writes it to your files. An edit you make by hand is saved right away. **Revert** takes back either one.
3. **Publish.** Declar opens a draft pull request on GitHub, and main doesn't change until you merge it. If your app isn't on GitHub yet, Declar offers to create the repo first. It uses GitHub's own tool, `gh`, and offers to install it if you don't have it.

**Check** finds text that is hard to read, values typed by hand, and tokens that repeat or aren't used, and can draft fixes for most of them. When you turn a change down and say why, Declar can keep the reason as a rule your agents get too.

## Use it from your own agent

Keep working where you work now. Your agent can look up your system while it builds.

1. In Declar, open **Settings › Outside agents** and click **Connect** next to Claude Code or Codex. Once is enough for every project on your computer that has a Declar system.
2. Start a new chat with your agent in your app's folder and ask for something you can see, such as "Add a settings row for the version number". It looks up your tokens and components by itself.
3. To change the system, say so: "Make the window corners 16px everywhere." Your agent drafts the change and gives you a link. Open it and click **Apply**.

An outside agent's tools in Declar can't apply or publish. Grok Build and OpenCode can connect too, but we've tried those less.

## What stays on your computer

- Your system is one file in your repo, `.declar/system.json`. You can export it any time in the open [DTCG](https://www.designtokens.org) format. Your conversations and drafts stay in a folder on your computer.
- Declar has no accounts and collects no usage data.
- What you ask goes to the agent you picked, on your own sign-in and plan. Declar itself goes online for things you use: a link you add as a reference, the font picker (Google Fonts and Fontshare), and GitHub, to see if you're signed in, check your pull requests and publish.

## Take it out

```sh
npx declarapp export css    # CSS variables
npx declarapp export json   # DTCG tokens, first mode only
npx declarapp export md     # DESIGN.md, for people and agents
```

Add `> tokens.css` to save it as a file. The app's own export has every mode, and Figma variables too.

## Beta

Declar is built and tested on a Mac. It also installs and runs on Linux, with less testing. It hasn't been tested on Windows yet. Reading PDFs as references works only on a Mac for now. Expect rough edges, and please [open an issue](https://github.com/tonygorb/declar/issues) when something breaks or doesn't make sense. We aren't taking outside code yet; [CONTRIBUTING.md](CONTRIBUTING.md) says why. For a security problem, see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Tony Gorb. [AGPL-3.0](LICENSE): use it, change it and share it. If you let other people use a changed version, you share your changes with them under the same license. The license covers the code, not the [Declar name and logo](TRADEMARK.md). Fonts, icons and Library systems [keep their own licenses](THIRD-PARTY-NOTICES.txt).
