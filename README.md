<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/header-dark.webp">
  <img src="docs/assets/header-light.webp" alt="Declar. The design system your app never had. A big key that says Apply change, among tiles with the parts of an app: buttons, a slider, a chart, a theme switch." width="100%">
</picture>

[![Version](https://img.shields.io/npm/v/declarapp?label=version&labelColor=0a0a0a&color=525252)](https://www.npmjs.com/package/declarapp) [![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-525252?labelColor=0a0a0a)](LICENSE) [![Check](https://github.com/tonygorb/declar/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/tonygorb/declar/actions/workflows/check.yml)

**Apps built with AI often look fine. Underneath, the same gray is typed in five slightly different ways, and the same button has been built three times.** So a small change turns into a search through the whole app, and the next screen your agent makes adds one more gray.

Declar reads the colors, fonts, spacing and components already in your app's code and puts them in one place. That's your design system: one list, each thing with a name, that every screen uses. Change a color once, and everything that uses it changes. You fix things with your own AI agent or by hand, and send the changes to GitHub as a pull request.

**[Look around the demo](https://tonygorb.github.io/declar/)**, or run `npx declarapp` to [try it on your own app](#try-it).

<p align="center">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/ask-light.webp#gh-light-mode-only" alt="Ask. Ask for a change. Review it first. Someone asked Declar to make the violet the same everywhere. Declar lists seven violets that become one color, named brand, and waits for Apply change." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/ask-dark.webp#gh-dark-mode-only" alt="Ask. Ask for a change. Review it first. Someone asked Declar to make the violet the same everywhere. Declar lists seven violets that become one color, named brand, and waits for Apply change." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/components-light.webp#gh-light-mode-only" alt="Components. Your components, drawn from your code. Declar's Components page: a button, a card, a chart and more, each drawn from the app's code." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/components-dark.webp#gh-dark-mode-only" alt="Components. Your components, drawn from your code. Declar's Components page: a button, a card, a chart and more, each drawn from the app's code." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/screens-light.webp#gh-light-mode-only" alt="Screens. Your app's real pages, in one place. Declar's Screens page: pictures of an app's own pages, a dashboard first, each marked Approved." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/screens-dark.webp#gh-dark-mode-only" alt="Screens. Your app's real pages, in one place. Declar's Screens page: pictures of an app's own pages, a dashboard first, each marked Approved." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/typography-light.webp#gh-light-mode-only" alt="Typography. Your text styles, shown at real size. Declar's Typography page, showing an example with six headings: Heading 1 to Heading 6, from 40 down to 16 pixels, each with its size, line height, weight and font." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/typography-dark.webp#gh-dark-mode-only" alt="Typography. Your text styles, shown at real size. Declar's Typography page, showing an example with six headings: Heading 1 to Heading 6, from 40 down to 16 pixels, each with its size, line height, weight and font." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/check-light.webp#gh-light-mode-only" alt="Check. Problems Declar found, with a fix for most. Declar's Check page: nine findings, most with a button that fixes it." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/check-dark.webp#gh-dark-mode-only" alt="Check. Problems Declar found, with a fix for most. Declar's Check page: nine findings, most with a button that fixes it." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/publish-light.webp#gh-light-mode-only" alt="Publish. Your changes, as a draft pull request. Declar's Publish window: a title, the two files that change, and Create draft PR." width="411">
  <img src="https://raw.githubusercontent.com/tonygorb/declar/main/docs/assets/publish-dark.webp#gh-dark-mode-only" alt="Publish. Your changes, as a draft pull request. Declar's Publish window: a title, the two files that change, and Create draft PR." width="411">
</p>

## Try it

```sh
npx declarapp
```

Declar opens in your browser and asks a few short questions. Run it from any folder: one Declar holds all your projects, and **New project** adds the next one. It's free, open source and in beta, and you don't need an account.

Would you rather have your agent do it? Paste this into Claude Code or Codex, in your app's folder:

```text
Set up Declar for me. It's one app on my computer that holds all my projects.
If this folder is for one app, even a new empty one, and has no Git yet, run git init.
From here, run npx -y declarapp@latest in the background and give me its address.
Then ask if you should connect to Declar. If I say yes, add it to your own settings
as an MCP server for all my projects: npx -y declarapp@latest mcp
```

You need [Git](https://git-scm.com) and [Node](https://nodejs.org) 24, or 22.19 or later. Your app needs to be a Git repo: if it isn't one yet, run `git init` in its folder. Is it in Lovable or Bolt? [Here's how to bring it over and send changes back](docs/lovable-and-bolt.md).

## Ask for it

> Make it orange.

> The gray text is hard to read. Fix it.

> Clean up my colors.

Your agent drafts the change, and Declar shows it to you first, down to the line of code. Nothing changes in your files until you click **Apply change**, and **Revert** takes it back. You can also skip the agent and edit a value yourself. Those edits save right away.

When it looks right, **Publish** opens a draft pull request on GitHub. Your main branch stays as it is until you merge.

## Keep building where you build now

Connect Claude Code or Codex once, in **Settings › Outside agents**. Ask it for a new screen, and it looks up your colors and components in Declar instead of making up new ones. It can suggest changes to the system. Only you can apply or publish them. OpenCode and Grok Build connect too, but we've tried those less.

## What works today, and what doesn't yet

- **Reading your code:** CSS variables, Tailwind colors and design tokens, in React and Vue apps. Not Sass variables or styles written inside scripts yet. Components are listed in React apps only.
- **Other ways to start:** a Figma file (`.fig`), a design tokens file, links and pictures of things you like, Primer (GitHub's own design system), Tailwind CSS, or blank.
- **Components you can click:** in most React apps made with Next.js or Vite, including new Lovable apps. Declar runs a copy of your app, and your agent writes a small example of each component, using your plan. It asks you once per project.
- **Pictures of your pages:** Declar opens your app and takes them. It needs Google Chrome or Microsoft Edge. When pages need a sign-in, you sign in yourself, in a window Declar opens.
- **Check:** finds text that's hard to read, values typed by hand, and values that repeat or that nothing uses. It can draft a fix for most of them.
- **Cleaning up colors in your code:** in apps that use Tailwind, Declar can name the colors you typed into classes again and again.
- **Cleaning up sizes and repeated components:** only on a Mac for now, in React apps made with Next.js, Vite or Create React App. We haven't tried it on new Lovable apps yet.

How much a cleanup changes depends on your app. Declar shows how many places it reaches, and why it leaves the others.

It's built on a Mac and tested most there. The automatic tests also pass on Windows and Linux, but few people have used it there yet. When something breaks or doesn't make sense, please [open an issue](https://github.com/tonygorb/declar/issues).

## What stays yours

- **Your system** is one file in your repo, `.declar/system.json`. Take it out any time with `npx declarapp export css`, `json` or `md`.
- **Your conversations and drafts** stay in a folder on your computer. Declar collects no usage data.
- **What you ask** goes to the agent you picked, on your own sign-in and plan. So does the code of your components when it writes examples, and pictures of a page that changed, so it can say what's different. Pages behind a sign-in are never sent for that. Declar itself goes online only for things you use: links you add, fonts and GitHub.

## Good to know

Declar runs at http://127.0.0.1:4370, and Ctrl+C in its terminal stops it. Your projects are still there the next time. `npx declarapp@latest` gets the newest version, and the [changelog](CHANGELOG.md) says what's new. Twelve short guides with pictures are inside Declar: click your name and choose **Guides**.

We aren't taking outside code yet, and [CONTRIBUTING.md](CONTRIBUTING.md) says why. For a security problem, see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Tony Gorb. [AGPL-3.0](LICENSE): use it, change it and share it. If you share a changed version, or let people use one over a network, you share its code under the same license. The [Declar name and logo](TRADEMARK.md) aren't part of that. Fonts, icons and the design systems that come with Declar [keep their own licenses](THIRD-PARTY-NOTICES.txt).
