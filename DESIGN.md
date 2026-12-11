# Declar interface

Declar is a design-system workbench. The main pane opens on the approved system and a live specimen. Ask Declar and change review share the dock beside it. Workspace and system navigation stay visible at desktop widths.

## Surfaces and hierarchy

- Use frosted surfaces on the sidebar, conversation dock, and specimen controls, where they establish a boundary between controls and work. Use an opaque reading surface for the editor.
- Show real components in the overview. The preview can change component or surface, and its token links open the exact token.
- Keep values, source paths, and code in Geist Mono. Use Geist for interface text. Reserve cobalt for actions, selection, and focus.
- Use a single bordered group for related controls. Use ruled rows for the system index and change history.
- At compact widths, navigation and the conversation dock open on demand. Keep task controls reachable with the keyboard in either theme.

## Implementation

Approved starter tokens live in `.declar/system.json`. The app and the sample use the same shared controls in `src/ui.tsx`. Use live specimens to verify a visual change before approval.
