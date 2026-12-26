<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/header-dark.webp">
  <img src="docs/assets/header-light.webp" alt="Declar open in a browser window, on its home page: a box to describe your app's look, and six ways to start, from code to Figma." width="100%">
</picture>

[![Version](https://img.shields.io/npm/v/declarapp?label=version&labelColor=0a0a0a&color=525252)](https://www.npmjs.com/package/declarapp) [![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-525252?labelColor=0a0a0a)](LICENSE) [![Check](https://github.com/tonygorb/declar/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/tonygorb/declar/actions/workflows/check.yml)

**Apps built with AI often look fine. Underneath, the same gray is typed in five slightly different ways, and the same button has been built three times.** So a small change turns into a search through the whole app, and the next screen your agent makes adds one more gray.

Declar reads the colors, fonts, spacing and components already in your app's code and puts them in one place. That's your design system: one list, each thing with a name, that every screen uses. Change a color once, and everything that uses it changes. You fix things with your own AI agent or by hand, and send the changes to GitHub as a pull request.

**[Look around the demo](https://tonygorb.github.io/declar/).** There's nothing to install. Then [try it on your own app](#try-it).

It's for apps built with Claude Code, Codex or another agent. It runs on your computer, needs no account, and is free and open source. It's in beta.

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

## Works in Claude Code and Codex

Keep building where you build now. Ask Claude Code or Codex for a new screen, and it looks up your colors and components in Declar instead of making up new ones. Ask it to change a color or add one, and it prepares the change and gives you a link. You check the lines, click **Apply change**, and your app updates.

To set it up, open **Settings › Outside agents** in Declar, click **Connect** next to your agent, and start a new chat. It can suggest changes to the system. Only you can apply or publish them. OpenCode and Grok Build connect too, but we've tried those less.

## Try it

One Declar runs on your computer and holds all your projects. To set it up and add your first app, open Claude Code in that app's folder, or in an empty folder if the app is new. Copy this prompt and paste it in:

```text
Set up Declar on my computer. It's one free, open source app that holds the design systems of all my projects: https://github.com/tonygorb/declar

1. Check for Git, and Node 24 (or 22.19 or later). If one is missing, tell me where to get it and stop.
2. Use this folder as my first project. If it's my home folder, Desktop, Documents or Downloads, ask me which folder to use. If it doesn't use Git yet, run git init.
3. Start Declar in the background and leave it running: npx -y declarapp@latest
4. Give me its address, and ask if you should connect Declar to yourself for all my projects. Only if I say yes, run the command below. On Windows, point me to Settings > Outside agents in Declar instead.
   Claude Code: claude mcp add declar --scope user -- npx -y declarapp@latest mcp
   Codex: codex mcp add declar -- npx -y declarapp@latest mcp

Don't change my app's files.
```

Then answer Declar's first questions in your browser. Once your agent is connected, start a new chat in the same folder and say what to build. On Windows, connect in **Settings › Outside agents** in Declar instead.

If you use a terminal, you can start Declar yourself in a folder that uses Git:

```sh
cd your-app
npx declarapp
```

Declar opens in your browser and asks a few short questions.

To add another app, click **New project** in Declar, or open a second terminal in the other app's folder and run `npx declarapp` there too. It opens in the Declar you already have.

To look around first, [open the demo](https://tonygorb.github.io/declar/). There's nothing to install.

### If your app is in Lovable or Bolt

Declar works on a copy of your app on your computer. GitHub passes changes between that copy and Lovable or Bolt, so start by connecting your project to GitHub.

You need a free [GitHub](https://github.com) account, [GitHub Desktop](https://desktop.github.com), [Git](https://git-scm.com), [Node](https://nodejs.org), and Claude Code or Codex.

1. **Connect your project to GitHub.** In Lovable, open **More › Developer › Git › GitHub** and click **Connect** (the first time, the button says **Add connection**). In Bolt, click the GitHub icon at the top right and choose **Log in to GitHub**. Install its GitHub app through the **Configure the GitHub App** link, then name your repository and click **Create repository**. If GitHub asks which repositories to allow, choose **Only select repositories**.
2. **Copy it to your computer.** In GitHub Desktop, choose **File › Clone Repository**, pick your project and click **Clone**.
3. **Open Declar.** Open the copied folder in Claude Code and paste [the prompt above](#try-it). Or, in GitHub Desktop, press **Ctrl** and the backtick key (above Tab on most keyboards). A terminal opens in your project's folder. Type `npx declarapp` and press Enter.
4. **Send your changes back.** In Declar, click **Publish**, then **Create draft PR**, then **Open on GitHub**. Click **Ready for review**, **Merge pull request** and **Confirm merge**. Open your project in Lovable or Bolt and wait about a minute for the change to appear. If Lovable says **Preview is out of date**, click **Update preview**. In Lovable, your live site changes only when you publish it there again.

After you merge, or change the app in Lovable or Bolt, click **Fetch origin** and then **Pull origin** in GitHub Desktop before you go back to Declar.

A downloaded zip works too, once you run `git init` in its folder. But changes you make to it don't go back to Lovable or Bolt.

### Guides

Twelve short guides with pictures are inside Declar, from your first import to your first pull request. Click your name at the bottom left (on a phone, your initial at the top right) and choose **Guides**.

## How it works

### Bring it in

Start from your code, and Declar reads what's already there: CSS variables, Tailwind colors and design tokens, in React and Vue apps. It can't read Sass variables or styles written inside scripts yet, and it lists components in React apps only. You can also bring a Figma file (`.fig`), a design tokens file (a list of named colors and sizes, often exported from a design tool), or links and pictures of things you like. With nothing yet, start from Primer (GitHub's own design system), Tailwind CSS, or blank.

### See it as it is

Your colors, type, spacing, corners, shadows and components, with the values your app uses today. Colors typed straight into a screen show up too, marked as not in the system yet. Those are the strays: they won't follow a change until you move them in, and in some apps Declar can move some of them for you (see [Fix it](#fix-it)).

Declar can also open your app and take a picture of each page it finds. When pages need a sign-in, you sign in yourself, in a window Declar opens. If a page is left out, Declar says why.

Your components can work live inside Declar, so you can click them and try their variants. For that, Declar runs a copy of your app, and Claude Code or Codex writes a small example of each component, using your plan. Declar asks you once per project. After that, new and changed components get an example without asking again. It works in most React apps made with Next.js or Vite, including new Lovable apps. If a component can't be shown, Declar says why.

**Check** looks for problems and can draft fixes for most of them:

- text without enough contrast to read easily
- values typed by hand in your stylesheets where the system already has one
- values that repeat, or that nothing uses

### Fix it

Ask in your own words:

> Make it orange.

> The gray text is hard to read. Fix it.

> Clean up my colors.

> Clean up my components.

Your agent drafts the change, and Declar shows it to you first, down to the line of code. Nothing changes in your files until you click **Apply**, and **Revert** takes it back.

You can also skip the agent and edit a value yourself. Your own edits save right away, and you can revert those too.

The last two examples change your app's own code, so for now they only work in some apps:

- **Colors:** in apps that use Tailwind, Declar can give names to colors you typed into classes again and again.
- **Sizes and components:** Declar can also name text sizes, spacing, corners, shadows and borders, and turn parts written out three or more times, such as the same button, into one component. For now this needs a Mac and a React app made with Next.js, Vite or Create React App, with its packages installed. Declar tries these changes in a temporary copy of your app first and compares the pages it can open. We haven't tried this part on new Lovable apps yet.

How much changes depends on your app. A name may reach only some of the places, and Declar shows how many and why. If it changes nothing, it tells you why. In other apps, Declar leaves that code as it is.

### Ship it

**Publish** puts your changes on a new branch and opens a draft pull request on GitHub. Your main branch stays as it is until you merge.

## What stays yours

- **Your system** is one file in your repo, `.declar/system.json`. When you change it, Declar updates the matching lines in your stylesheet too. Take it out any time as CSS, as [design tokens](https://www.designtokens.org), or as a DESIGN.md your agent can read: `npx declarapp export css`, `json` or `md`.
- **Your conversations and drafts** stay in a folder on your computer. Declar collects no usage data.
- **What you ask** goes to the agent you picked, on your own sign-in and plan. So does the code of your components when it writes examples, and pictures of a page that changed, so it can say what's different. Pages behind a sign-in are never sent for that. Declar itself goes online only for things you use: links you add, fonts and GitHub.

## Before you start

You need [Git](https://git-scm.com) and [Node](https://nodejs.org) 24, or 22.19 or later. If your app isn't a Git repo yet, run `git init` in its folder first. Declar opens at http://127.0.0.1:4370, and Ctrl+C in the terminal where you started it stops it. Your projects are still there the next time. To get the newest version later, run `npx declarapp@latest`; the [changelog](CHANGELOG.md) says what's new. Publish uses GitHub's own tool, `gh`, and Declar offers to install it if you don't have it. Pictures of your pages need Google Chrome or Microsoft Edge.

This is a beta. Declar is built on a Mac and tested most there. Its automatic tests also pass on Windows and Linux, but few people have used it there yet. When something breaks or doesn't make sense, please [open an issue](https://github.com/tonygorb/declar/issues). We aren't taking outside code yet, and [CONTRIBUTING.md](CONTRIBUTING.md) says why. For a security problem, see [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 Tony Gorb. [AGPL-3.0](LICENSE): use it, change it and share it. If you share a changed version, or let people use one over a network, you share its code under the same license. The [Declar name and logo](TRADEMARK.md) aren't part of that. Fonts, icons and the design systems that come with Declar [keep their own licenses](THIRD-PARTY-NOTICES.txt).
