---
title: Show rejected actions
description: Pass `dispatch` an `onErrors` and an `onSuccess` callback to learn which actions a document rejected, read the fields of `OperationRejectedError`, and recognize an error the model declares. Read it when an editor must tell the user that a change did not apply.
---

# Show rejected actions

A document rejects a dispatched action when its reducer throws. The reactor stores the action as an operation with the error. On a base-reducer 3 document, the default for new documents, the state stays as it was. On a base-reducer 2 document, the changes a reducer made before it threw stay, so a reducer checks its rules before its first change. See [Operation errors](../02-document-models/05-operation-errors.md). The editor learns about a rejected action only through the callbacks it passes to `dispatch`.

When the document's policy denies a write, the dispatch fails instead. Nothing is stored, and the other actions of the batch don't apply either.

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
- When nothing lands, because there is no document, the policy denied the write, or the write failed, only `onErrors` runs. It gets the error that stopped the dispatch, not an `OperationRejectedError`.
- When a reducer rejects one action of a batch, the other actions still apply.
- The callbacks work with every reactor Connect runs: in the page, in a shared worker, or remote.

## Read the error's fields

`OperationRejectedError` is a class from `@powerhousedao/reactor-browser`.

| Field | Value |
| --- | --- |
| `message` | The reducer's error message. |
| `kind` | `"reducer-error"`. The type also has `"denied"`, which a new action doesn't get, because a denied write fails the dispatch. |
| `actionType` | The action's type, for example `ADD_ITEM`. |
| `actionId` | The action's id. |
| `documentId` | The document's id. |
| `scope` | The scope of the operation, for example `global`. |
| `index` | The index of the operation that stores the rejected action. |
| `errorName` | The declared error's name, such as `DuplicateItem`. Only on a base-reducer 2 document. |
| `errorCode` | The declared error's code, such as `DUPLICATE_ITEM`. Only on a base-reducer 2 document. |

`OperationRejectedError.isError(error)` tells a rejected action apart from an error that stopped the dispatch:

```tsx
import { OperationRejectedError } from "@powerhousedao/reactor-browser";

function errorText(error: Error) {
  return OperationRejectedError.isError(error)
    ? error.message
    : `The change was not saved: ${error.message}`;
}
```

To disable a control that the policy would refuse, see [Check permissions](08-check-permissions.md).

## Recognize a declared error

To replace the message of one error, test the rejection with the `is()` of the error the model declares:

```tsx
// editors/todo-editor/error-text.ts
import { DuplicateItem } from "../../document-models/todo/v1/errors.js";

export function addItemErrorText(error: Error) {
  return DuplicateItem.is(error)
    ? "This item is already in the list."
    : error.message;
}
```

Call it in `onErrors`, as in `(errors) => setError(addItemErrorText(errors[0]))`.

On a base-reducer 3 document, the default for documents a reactor creates, a rejection carries only its message, so `is()` returns `false`. Always fall back to `error.message`. To tell the errors apart there, check the rule against `document.state.global` before you dispatch. See [Operation errors](../02-document-models/05-operation-errors.md).

## Find the types

`document-model` exports the types of the callbacks:

- `DocumentDispatch`: the type of `dispatch`.
- `RejectedAction`: a rejected action's fields, as the table lists them.
- `DispatchOutcome`: `{ rejected }`, the second argument of `onSuccess`.

They are declared in `@powerhousedao/shared/document-model/dispatch`.

Don't look for rejected actions in `document.operations`. In Connect, it holds no operations. See [Show operation history](04-show-operation-history.md).
