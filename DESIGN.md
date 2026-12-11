# Declar interface

Declar is a design-system workbench. The overview puts the approved specimen and foundation samples side by side. The repo and branch sit in the window header, system navigation sits above the canvas, and Ask Declar and change review share the adjacent dock.

## Surfaces and hierarchy

- Keep the canvas opaque. Use translucent surfaces around the dock and tab bar to distinguish controls from the work.
- Render real components and approved color values. The specimen surface can switch independently of the app theme. Token links open the exact entry and aliases link to their targets.
- Keep values, source paths, and code in Geist Mono. Use Geist for interface text. Reserve cobalt for actions, selection, and focus.
- Use a single bordered group for related controls and ruled rows for foundations and change history. Show the approved revision in the overview and export, and the base revision in review.
- At compact widths, stack foundations under the specimen and keep system navigation above the canvas. Ask Declar and review open full-screen. Closing a review returns to the conversation when it was open.

## Implementation

Approved starter tokens live in `.declar/system.json`. The app and the sample use the same shared controls in `src/ui.tsx`. Use live specimens to verify a visual change before approval.
