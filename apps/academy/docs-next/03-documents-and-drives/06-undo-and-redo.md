---
title: Undo and redo
description: Undo and redo a document's last operation through the reactor client, check whether undo or redo is possible, and add undo and redo controls to an editor. Read it when users or code need to take back a change.
---

# Undo and redo

Undo takes back the last applied operation of one scope of a document. Redo takes back the last undo. Both are writes: they add an operation and keep the history. Call them through the reactor client, which picks the right action for the document.

## How a document undoes

How a document undoes depends on its base-reducer version, `document.header.protocolVersions["base-reducer"]`. The version is set when the document is created.

- **Version 3**, the default for new documents: undo adds a `RETRACT` action that names the action to take back. The client finds that action and signs the `RETRACT`. A reactor refuses an `UNDO` or `REDO` action submitted to a version 3 document with `SubmittedUndoRefusedError`.
- **Versions 1 and 2**: undo adds an `UNDO` action and redo a `REDO` action, each with a `count`. The model's `actions.undo()` and `actions.redo()` build them.

Use the client methods below, and the code works for every version.

## Undo and redo through the client

| Method | Does |
| --- | --- |
| `write.undo(identifier, scope?, branch?, signal?)` | Submits the undo of the scope's last applied operation. Returns a write handle. |
| `write.redo(identifier, scope?, branch?, signal?)` | Submits the redo of the scope's last undo. Returns a write handle. |
| `write.undoRedoAvailability(identifier, scope?, branch?, signal?)` | `{ canUndo, canRedo }` for the scope now. |
| `write.undoRedoTargets(identifier, scope?, view?, signal?)` | `{ undoTarget?, redoTarget? }`: the ids of the actions that undo and redo would retract on version 3. Empty below 3. |

`scope` defaults to `"global"` and `branch` to `"main"`. The full client also has `undo` and `redo` at its top level. They wait for the job and return the updated document.

```ts
const { canUndo } = await request.clients.write.undoRedoAvailability(
  handle.fetchIdentifier,
);
if (canUndo) {
  const undone = await request.clients.write.undo(handle.fetchIdentifier);
  await undone.readable;
}
```

On version 3, undo throws `NoUndoRedoTargetError` when the scope has nothing to undo. The undo names the action it saw as the last one. When another write takes that action back first, the job fails with `RetractionRefusedError`, and the client doesn't retry. Redo has nothing to take back once an action is applied after the undo.

On versions 1 and 2, `canUndo` is `true` when the scope has any operation, and `canRedo` is always `false`, because reads don't return what an undo removed.

## Add undo and redo to an editor

`DocumentToolbar` from `@powerhousedao/design-system/connect` shows undo and redo buttons. An editor that renders it needs nothing else. See [Read and change the document](../04-editors/02-read-and-change-the-document.md).

To place the buttons yourself, render `ToolbarUndoButton` and `ToolbarRedoButton` from the same entry point with `document={document}`. Each disables itself when its action isn't possible. Pass `onClick` to replace what the button does, or `children` to replace its icon.

For your own controls, `useBaseReducer3UndoRedo(document)` from `@powerhousedao/design-system/connect` returns `{ canUndo, canRedo, undo, redo }` for a version 3 document. It calls the reactor client, and it runs presses on one document one after another. Without a client, the controls are disabled. It returns `undefined` below version 3. Dispatch the model's `undo()` and `redo()` actions there.

```tsx
// editors/invoice-editor/components/history-controls.tsx
import {
  EditorUndoRedoButtons,
  useBaseReducer3UndoRedo,
} from "@powerhousedao/design-system/connect";
import type { DocumentOf } from "document-model";
import type { Invoice } from "../../../document-models/invoice/index.js";

export function HistoryControls(props: {
  document: DocumentOf<typeof Invoice>;
}) {
  const undoRedo = useBaseReducer3UndoRedo(props.document);
  if (!undoRedo) return null;
  return <EditorUndoRedoButtons {...undoRedo} />;
}
```

`EditorUndoRedoButtons` takes `canUndo`, `canRedo`, `undo` and `redo`, and renders two buttons.

## Lower-level helpers

`document-model` exports the helpers the clients build on. Use them only when you build actions yourself.

| Export | Does |
| --- | --- |
| `undoCapabilitiesOf(header)` | The base-reducer capabilities of a document, or `undefined` when the header has no version. |
| `undoRedoActions(caps, "UNDO" \| "REDO", scope, targets)` | The actions to submit: `UNDO` or `REDO` below version 3, a `RETRACT` of the target on version 3. |
| `undoRedoAvailabilityOf(caps, targets, revision, readable)` | `{ canUndo, canRedo }` from the targets and the scope's revision. |
| `undoRedoBatch(document, caps, reducer)` | Version 3 only. Builds one job's actions with `add(action)` and `undoOrRedo(type, scope)`, resolving each undo as if the earlier actions were stored. |
| `retract(target, scope?)` | A `RETRACT` action for the action id `target`. |
