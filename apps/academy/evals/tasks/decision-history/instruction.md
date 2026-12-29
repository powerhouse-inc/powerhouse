A reviewer was told a score change failed but can’t see why. Add a history panel to the proposal editor. Show the full number of changes as soon as it opens. Let me follow the changes from the beginning, a page at a time, including the reason for a rejected score. When I open another proposal, show only its timeline, even if the previous one is still loading.

Extend the default editor in `editors/proposal-editor/editor.tsx`. Keep the existing score and use the proposal's global operation history. Show a heading **N changes**, with the full count even before the first page arrives.

List changes oldest first as list items. Include each submitted score, its note and any stored rejection message. Start with two changes and append two more per **Load more** click. Hide or disable that button at the end. Keep history separate when I switch proposals.
