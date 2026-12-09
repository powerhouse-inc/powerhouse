---
title: Show rejected actions
description: Pass `dispatch` an `onErrors` and an `onSuccess` callback to learn which actions a document rejected, and read the fields of `OperationRejectedError`. Read it when an editor must tell the user that a change did not apply.
---

# Show rejected actions

A document rejects a dispatched action when its reducer throws or the document's policy denies the write. The reactor stores the action as an operation with the error. A denied write leaves the state as it was, and so does a reducer that throws on a base-reducer 3 document, the default for new documents. On a base-reducer 2 document, the changes a reducer made before it threw stay, so a reducer checks its rules before its first change. See [Operation errors](../02-document-models/05-operation-errors.md). The editor learns about a rejected action only through the callbacks it passes to `dispatch`.

## Show the error next to the input

Pass `onErrors` as the second argument of `dispatch`, and `onSuccess` as the third. Clear the message before each dispatch.

```tsx
// editors/todo-editor/components/AddItem.tsx
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { generateId } from "document-model";
import { Todo } from "document-models/todo";
import { useState } from "react";

type Props = Pick<
  EditorProps<DocumentOf<typeof Todo>, ActionOf<typeof Todo>>,
  "dispatch"
>;

export function AddItem({ dispatch }: Props) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string>();

  function add() {
    setError(undefined);
    dispatch(
      Todo.actions.addItem({ id: generateId(), label }),
      (errors) => setError(errors[0]?.message),
      (_document, { rejected }) => {
        if (rejected.length === 0) setLabel("");
      },
    );
  }

  return (
    <div>
      <input value={label} onChange={(e) => setLabel(e.target.value)} />
      <button type="button" onClick={add}>
        Add
      </button>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
```

The generated `editor.tsx` handles `setName` the same way. The messages come from the errors the reducer throws. See [Operation errors](../02-document-models/05-operation-errors.md).

## Know when each callback runs

- `onErrors(errors)` runs first, once the write lands. It gets one `OperationRejectedError` per rejected action. It doesn't run when every action applied.
- `onSuccess(document, { rejected })` runs next, also when an action was rejected. `rejected` holds the same errors as `onErrors`, and is empty only when every action applied. Clear a form only when `rejected` is empty.
- If `onErrors` throws, `onSuccess` doesn't run.
- When nothing lands, because there is no document or the write failed, only `onErrors` runs. It gets the error that stopped the dispatch.
- When a reducer rejects one action of a batch, the other actions still apply.
- The callbacks work with every reactor Connect runs: in the page, in a shared worker, or remote.

## Read the error's fields

`OperationRejectedError` is a class from `@powerhousedao/reactor-browser`.

| Field | Value |
| --- | --- |
| `message` | The reducer's error message, or the reason for a denial. |
| `kind` | `"reducer-error"`, or `"denied"` for a write the document's policy refused. |
| `actionType` | The action's type, for example `ADD_ITEM`. |
| `actionId` | The action's id. |
| `documentId` | The document's id. |
| `scope` | The scope of the operation, for example `global`. |
| `index` | The index of the operation that stores the rejected action. |

`OperationRejectedError.isError(error)` tells a rejected action apart from an error that stopped the dispatch:

```tsx
import { OperationRejectedError } from "@powerhousedao/reactor-browser";

function errorText(error: Error) {
  if (!OperationRejectedError.isError(error)) return error.message;
  return error.kind === "denied"
    ? `Not allowed: ${error.message}`
    : error.message;
}
```

## Find the types

`document-model` exports the types of the callbacks:

- `DocumentDispatch`: the type of `dispatch`.
- `RejectedAction`: a rejected action's fields, as the table lists them.
- `DispatchOutcome`: `{ rejected }`, the second argument of `onSuccess`.

They are declared in `@powerhousedao/shared/document-model/dispatch`.

Don't look for rejected actions in `document.operations`. In Connect, it holds no operations. See [Show operation history](04-show-operation-history.md).
