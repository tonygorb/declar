# Changelog

## 0.1.6 (beta)

- Fixes in Check, one at a time or with Fix all, write each value exactly where it stands. In a stylesheet with several declarations on one line, a short value could be written inside a longer one: 36px became a broken value. If a Fix all change from an earlier version is still waiting in Changes, reject it and run Fix all again.
- Fix all keeps a token that its own edits point at, so a color the code starts using no longer leaves the system.
- A change from an agent Declar has no logo for opens as any other. It used to show a blank page.

## 0.1.5 (beta)

- Check says how many text sizes, spacing values and corners are typed by hand again and again, with Clean up beside it. Before, it called those areas clean.
- Ask Declar to merge near-identical sizes, such as 13.5px and 13px, and it changes the classes in your code, as one change to review. It does the same for shadows that are almost alike.
- In a Tailwind 4 app, a cleanup also names a color typed in a drawing, such as `stroke="#1fcb6b"`, and one in your stylesheet's own rules, so both follow when you change that color. A logo with colors of its own stays as it is.
- An app that types all of its text sizes gets names that say the size, such as `text-13` and `text-15`. An app that already uses `text-sm` and the like keeps to words.

Fixed:

- A cleanup in a Tailwind 4 app no longer drops all of its size names because of a negative margin, or because the app had no Tailwind spacing step yet.
- Declar no longer drafts a stylesheet rule that covers up a size typed in your code, or one that reads a variable nothing sets, which made text fall back to its default size.
- Check no longer offers to remove a name such as `text-3.5xl` while your app uses it.
- A color is no longer left typed in your code only because the same line asks a list something else, such as `on.includes(id)`.
- A cleanup now reaches links that style themselves when they are active, such as a tab bar's.
- Changing the default mode no longer overwrites another mode that has the same value.

## 0.1.4 (beta)

Fixed:

- Asked to make every purple use your main color, Declar now changes all of those Tailwind 4 classes, also the ones your code keeps in a list. If a class has to stay as it is, Declar tells your agent which one, so it can tell you.
- Declar can now add and use colors in a Tailwind 4 app that keeps them in a plain `@theme` block. Before, it refused, and your agent had to find its own way.
- An app that is dark first, with a separate light theme, is now imported with both. Before, its dark colors were left out, so a change to the main color reached only light.
- When your agent changes a color in your stylesheet, Declar no longer saves a different one for it in the system to keep text readable. Check still reports it.

## 0.1.3 (beta)

Fixed:

- Apply no longer refuses a change where your agent edits several lines of your stylesheet at once. Before, it said that a line "changed since this was drafted" when nobody had touched it. If a change is already stuck this way, ask your agent for it again.
- When Apply, Reject or Revert fails, the reason now shows under the change's title. On many changes it was at the bottom of the page, out of sight.

## 0.1.2 (beta)

- When you ask a connected agent to build UI in an app that has no design system yet, it asks once if you want to start one in Declar. If you say no, it builds without Declar and doesn't ask again in that chat.
- After a yes, your agent drafts the first system as one change: colors, type, spacing and corners. Nothing is applied until you review it, and then the same chat goes on with the new system. If your app's code already holds styles, it points you to Import from code instead.
- Declar tells your agent never to start Git in your home folder, or in a folder that holds other projects, and drafts nothing there.
- If your agent already made that first draft when you open Declar for the first time, Declar opens your app with the draft ready to review.
- An app that is still empty offers "Use it in" your agent as a next step.

Fixed:

- Color opens in the mode Declar is shown in. Before, it always opened in the system's first mode, often Light.
- Going to another page and quickly back no longer leaves the wrong page open.
- On most phones, the count of findings on an Overview tile stays on one line.

## 0.1.1 (beta)

- Running `npx declarapp` in another app's folder while Declar is open now adds that app and opens it in the Declar you already have. Before, it ended with "Port 4370 is in use".
- The project list keeps all your projects. Before, it kept only the 12 latest.
- The README, the Start Declar guide and `--help` now say that one Declar holds all your projects.
- The pictures in the README open full size when you click them.
- The demo now has Declar's Home and Projects too, so you can see where a new project starts. On a tablet and a phone, its examples are in the conversation, as in the app.

## 0.1.0 (beta)

The first beta of Declar, a local web app for your app's design system. Run `npx declarapp` in your app's folder.

- **See your system.** Every token of your app with its value in each mode (Light and Dark, or more), by part: color, typography, spacing, radius and borders, elevation, motion, layout, layers and opacity, plus components and guidelines. Values your code writes that no token holds yet are shown as "Not tokens yet", with a way to make tokens from them. If you let Declar open your app, it takes pictures of the pages it finds, in Light, and in Dark when your app has it. When pages need a sign-in, you sign in yourself in a window Declar opens. A page that is left out says why.
- **Components live.** Click your components and try their variants inside Declar. It runs a copy of your app, and your agent writes an example of each component, using your plan. Declar asks once per project. It works in most React apps made with Next.js or Vite, including new Lovable apps (TanStack Start).
- **Bring it in.** Import from your code (CSS variables, Tailwind 4's `@theme` and the colors of a Tailwind 3 app), a Figma file, a DTCG tokens file or references (sites and images), start from an open system in the Library, or start blank. Importing again adds new components, and keeps your screens and the descriptions you wrote where the code has none. The system lives in your repo as `.declar/system.json`, and exports as DTCG 2025.10.
- **Fix it with your agent or by hand.** Ask Declar's conversation in plain words, using the agent you already have on your own sign-in: Claude Code, Codex, OpenCode or Grok Build. Every change an agent suggests is a draft you review, with a preview, every color that changes and the lines of code, before you apply it. An edit you make by hand is saved right away. A follow-up adds to the same draft.
- **Clean up.** Ask Declar to give names to colors typed by hand in Tailwind classes. On a Mac, in React apps made with Next.js, Vite or Create React App, it can also name text sizes, spacing, corners, shadows and borders, and turn parts written out three or more times into one component. It tries those changes in a temporary copy of your app first. How much changes depends on the app.
- **Check.** Finds low contrast, hard-coded values, unused and duplicate tokens, and proposes fixes. It also says which colors are typed by hand again and again in Tailwind classes and have no name yet.
- **Rules your agents follow.** Turn down a change and say why; Declar offers to save it as a rule. Rules are guidelines in your repo, and both Declar's agent and your own agents (over MCP) get them.
- **Ship.** Publish opens a draft pull request with the system file and the stylesheet lines that change. Main doesn't change until you merge it. If your app isn't on GitHub yet, Declar offers to create the repo first. Revert undoes any applied change as a new change.
- **Connect your agents.** Connect Claude Code, Codex, Grok Build or OpenCode once in Settings. They search, read and export the system and draft changes, and can't apply or publish.
- **Every screen size.** Desktop, tablet and phone.

Fixed:

- Saving a color now changes your stylesheet when its only theme is set through a selector, such as `[data-theme="paper"]` or `:root, .dark`. Before, only `.declar/system.json` changed.
- A theme written as `:root.light`, `:root.dark` or `html.dark` is now read as that theme, and saving changes its own line. Before, it was read as the default theme or left out.
- When a saved value doesn't reach your stylesheet, Declar now says so, and gives you a request to copy for your agent. Before, it didn't tell you.
- Import from code now says how many names it left out because they don't have a value in every mode.
- The color picker no longer starts from black for colors not written as a full hex, such as `hsl()` or `oklch()`. Before, changing only the opacity could replace your color.
- In large apps, Declar's agent can now read the colors typed by hand: the most used first, with how often each is used. Before, the list was too long for it to read.
- "Make it one violet everywhere" now merges the other violets into the one you use most, also when they're typed as hex in Tailwind classes, and the answer says how many places keep an old color. Before, it named one violet, left the others, and added sizes and corners you didn't ask for.
- In large apps, Declar drafts color changes and cleanups much faster. Before, its agent could run out of time.
- The Typography page now shows a type scale for systems that keep size, weight and line height as separate values: headings, text, then caption and code, each by its own name. Before, it said "No text styles yet". Your tokens and code stay as they are.
- Line heights and letter spacing written with a hyphen, such as `line-height-body`, are now under Typography. Before, they were under Other or Spacing.
- On a phone, a color that changes shows the old color, the new one and its count on one line.
- A color or font change now shows a real screen, now and after, large. Before, it was a small sample. A fix that changes nothing you can see says so.
- A rejected change says you rejected it, and has Undo on a phone too. After a rejected import, you can import from code again.

Beta: expect rough edges. Declar is built on a Mac and tested most there. Its automatic tests also pass on Windows and Linux, but few people have used it there yet. Declar is AGPL-3.0.
