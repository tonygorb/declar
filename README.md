<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/header-dark.png">
  <img src="docs/assets/header-light.png" alt="Declar. The design system your app never had. A message box says: Make it orange. Below it, a chart, a storage bar and two switches in one app are all orange." width="100%">
</picture>

[![Version](https://img.shields.io/npm/v/declarapp?label=version&labelColor=0a0a0a&color=525252)](https://www.npmjs.com/package/declarapp) [![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-525252?labelColor=0a0a0a)](LICENSE) [![Check](https://github.com/tonygorb/declar/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/tonygorb/declar/actions/workflows/check.yml)

**Declar reads the colors, fonts, spacing and components already in your app's code, puts them in one place, and writes your changes back to that code.** You fix things with your own AI agent or by hand, and send them to GitHub as a pull request.

It's for apps built with Claude Code, Codex or another agent. It runs on your computer, needs no account, and is free and open source. It's in beta.

## Works in Claude Code and Codex

Keep building where you build now. Ask Claude Code or Codex for a new screen, and it looks up your colors and components in Declar instead of making up new ones. Ask it to change a color or add one, and it prepares the change and gives you a link. You check the lines, click **Apply change**, and your app updates.

To set it up, open **Settings › Outside agents** in Declar, click **Connect** next to your agent, and start a new chat. It can suggest changes to the system. Only you can apply or publish them. OpenCode and Grok Build connect too, but we've tried those less.

## Why

Apps built with AI often look fine. Underneath, the same gray is typed in five slightly different ways, and the same button has been built three times. So a small change turns into a search through the whole app, and the next screen your agent makes adds one more gray.

A design system fixes that. It's one list of your app's colors, sizes and components, each with a name, that every screen uses. Declar makes that list from the app you already have, and helps you move the strays into it. From then on you change a color once, and everything that uses it changes.

## Try it

```sh
cd your-app
npx declarapp
```

Declar opens in your browser and asks a few short questions. To look around first, [open the demo](https://tonygorb.github.io/declar/). There's nothing to install.

## How it works

### Bring it in

Start from your code, and Declar reads what's already there: CSS variables, Tailwind colors and design tokens, in React and Vue apps. It can't read Sass variables or styles written inside scripts yet. You can also bring a Figma file (`.fig`), a design tokens file (a list of named colors and sizes, often exported from a design tool), or links and pictures of things you like. With nothing yet, start from Primer (GitHub's own design system), Tailwind CSS, or blank.

### See it as it is

Your colors, type, spacing, corners, shadows and components, with the values your app uses today. Colors typed straight into a screen show up too, marked as not in the system yet. Those are the strays: they won't follow a change until you move them in, and in some apps Declar can do that for you (see [Fix it](#fix-it)).

**Check** looks for problems and can draft fixes for most of them:

- text without enough contrast to read easily
- values typed by hand in your stylesheets where the system already has one
- values that repeat, or that nothing uses

### Fix it

Ask in your own words:

> Make it orange.

> The gray text is hard to read. Fix it.

> Put the colors I typed by hand into the system.

> Clean up my components.

Your agent drafts the change, and Declar shows it to you first, down to the line of code. Nothing changes in your files until you click **Apply**, and **Revert** takes it back.

You can also skip the agent and edit a value yourself. Your own edits save right away, and you can revert those too.

The last two examples change your app's own code, so they only work in some apps for now:

- **Colors typed by hand:** React apps on Tailwind 4, for colors typed in Tailwind classes. Your stylesheet needs a `:root` block.
- **Components:** Next.js and Vite apps written in React (`.jsx` or `.tsx` files), on a Mac. Declar finds parts written out three or more times, such as the same button, and turns them into one component. It tries each change in a temporary copy of your app first and compares the pages.

In other apps, Declar leaves that code as it is.

### Ship it

**Publish** puts your changes on a new branch and opens a draft pull request on GitHub. Your main branch stays as it is until you merge.

## What stays yours

- **Your system** is one file in your repo, `.declar/system.json`. When you change it, Declar updates the matching lines in your stylesheet too. Take it out any time as CSS, as [design tokens](https://www.designtokens.org), or as a DESIGN.md your agent can read: `npx declarapp export css`, `json` or `md`.
- **Your conversations and drafts** stay in a folder on your computer. Declar collects no usage data.
- **What you ask** goes to the agent you picked, on your own sign-in and plan. Declar itself goes online only for things you use: links you add, the font picker and GitHub.

## Before you start

You need [Git](https://git-scm.com) and [Node](https://nodejs.org) 24, or 22.19 or later. If your app isn't a Git repo yet, run `git init` in its folder first. Declar opens at http://127.0.0.1:4370, and Ctrl+C in the terminal stops it. Publish uses GitHub's own tool, `gh`, and Declar offers to install it if you don't have it.

This is a beta. Declar is built and tested on a Mac. It also runs on Linux, with less testing, and hasn't been tested on Windows yet. When something breaks or doesn't make sense, please [open an issue](https://github.com/tonygorb/declar/issues). We aren't taking outside code yet, and [CONTRIBUTING.md](CONTRIBUTING.md) says why. For a security problem, see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Tony Gorb. [AGPL-3.0](LICENSE): use it, change it and share it. If you share a changed version, or let people use one over a network, you share its code under the same license. The [Declar name and logo](TRADEMARK.md) aren't part of that. Fonts, icons and the design systems that come with Declar [keep their own licenses](THIRD-PARTY-NOTICES.txt).
