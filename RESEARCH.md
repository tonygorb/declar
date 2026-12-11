# Declar beta evidence

## Reference audit

REA 6.5.0 passively observed the [designsystems.surf product walkthrough](https://designsystems.surf/), [directory](https://designsystems.surf/design-systems), and [Material detail page](https://designsystems.surf/design-systems/google) in an isolated browser session. Captures recorded only public page structure and accessibility text, with script capture disabled. The editor entry opened a sign-in page.

| Observation | Declar implementation |
|---|---|
| The directory pairs recognizable systems with links to primary resources. | A small Library links directly to Primer, Carbon, and USWDS, with original notes on what to learn from each. |
| The walkthrough surfaces where an imported value came from and puts humans in the approval loop. | Drafts identify their author and source revision. Import previews report invalid values and expose changes for human review. |
| Foundation and component guidance appear together on system detail pages. | An approved component entry combines the specimen, actual source or story link, and usage guidance. |

[Storybook MCP](https://storybook.js.org/docs/10/ai/mcp/overview) already supports component lookup and tests. [Supernova Editor MCP](https://learn.supernova.io/latest/ai/mcp/editor-mcp-zZuzFobd) supports agent edits. [zeroheight’s 2026 survey](https://report.zeroheight.com/2026) found adoption a top challenge and token automation present in 40% of responding teams. It skewed toward larger teams. Declar tests whether a local repo workflow is immediately useful for smaller ones.

## Pilot

Recruit eight builders who already use coding agents on real web repos. Start from the public demo, then have each participant connect an agent and ask it to reuse a real component or token in a task they already need to ship. Observe for at most 15 minutes, log setup failures and manual corrections, and check for a self-directed return within seven days. Targets are five first-task successes and three returns.

For the comparison, give the same settings-screen task and same source files to a fresh agent session in each condition. Enable Declar MCP in one condition. Record exact imported components, invented token names or literal values, and corrections required before the output can merge. A single comparison is a smoke test. Use tester results when assessing demand.

### First comparison

On December 11, 2026, two fresh Claude Code sessions received the same request for a workspace settings form with a labeled name field, primary Save changes action, and secondary Cancel. The baseline composer ran with system context detached. The connected composer could look up the approved system and export CSS. Neither session had shell or product-file tools.

| Result | Detached | Connected |
|---|---:|---:|
| Verified component types reused | 0 | 1 |
| Verified component instances reused | 0 | 2 |
| Approved CSS variable names used | 0 | 9 |
| Invented token names or literal colors | 0 | 0 |
| Component replacements needed to match the sample system | 3 | 1 |

The baseline returned native HTML. The connected answer imported `Button` and used the approved primary and secondary variants plus real CSS variables. It still used a native text field and incorrectly reported a gap even though `TextInput` was in the system. It also used a literal 1px border where the fixture had no border-width token. This was one smoke test, and the detached composer could not inspect product source files. It measures the effect of giving the composer this context under those conditions.

A live [draft GitHub PR](https://github.com/tonygorb/declar/pull/1) records an approved change to `action.primary`. Declar created it from a temporary worktree with only the canonical system file in its diff. The unrelated local README edit stayed in the original checkout.

Playwright also applied that color change in the resettable demo. The token specimen measured `#304ee2` before approval. After approval, the specimen, the workspace’s primary action, and the separate sample app’s Save changes button all measured `#253dbf`.
