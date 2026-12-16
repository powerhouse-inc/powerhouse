---
title: Show operation history
description: List a document's operations with `useDocumentOperations`, page through them, count them with `header.revision`, and open or render the revision history. Read it when an editor shows history, or when `document.operations` is empty.
---

# Show operation history

In Connect, an editor's `document.operations` holds an empty array for each scope, however long the history is. Documents read from a reactor carry no operations. Only a document that a reducer builds, as in a test, has them. Read the history with `useDocumentOperations` from `@powerhousedao/reactor-browser`.

## List the operations of a scope

```tsx
// editors/todo-editor/components/History.tsx
import { useDocumentOperations } from "@powerhousedao/reactor-browser";
import type { PHDocument } from "document-model";

export function History({ document }: { document: PHDocument }) {
  const { operations, isLoading, error, hasNextPage, fetchNextPage } =
    useDocumentOperations(document.header.id, "global");

  return (
    <section>
      <h3>{document.header.revision.global} operations</h3>
      <ol>
        {operations.map((operation) => (
          <li key={operation.index}>
            {operation.index}: {operation.action.type}
            {operation.error && (
              <span className="text-red-700"> {operation.error}</span>
            )}
          </li>
        ))}
      </ol>
      {hasNextPage && (
        <button type="button" disabled={isLoading} onClick={fetchNextPage}>
          Load more
        </button>
      )}
      {error && <p role="alert">{error.message}</p>}
    </section>
  );
}
```

`useDocumentOperations(documentId, scope, options)` returns these fields:

| Field | Value |
| --- | --- |
| `operations` | The scope's operations loaded so far, oldest first. |
| `isLoading` | `true` while a page loads. |
| `error` | The error of the last page that failed. The operations loaded before it stay. |
| `hasNextPage` | `true` when another page exists. |
| `fetchNextPage()` | Loads the next page and appends it. |
| `refetch()` | Drops the loaded operations and loads the first page again. |

- `options.limit` sets the page size. The default is 100.
- `options.enabled: false` loads nothing. Use it until the history is needed.
- To load the whole history, call `fetchNextPage` while `hasNextPage` is `true`.
- When the document changes, the hook loads the first page again.
- An operation has `index`, `action.type`, `action.input` and `timestampUtcMs`. A rejected action's operation also has `error`, the reducer's message. The reactor doesn't store a declared error's name or code, so the error's `is()` returns `false` for an operation read here. To recognize a declared error, use the callbacks of `dispatch`. See [Show rejected actions](03-show-rejected-actions.md).
- Always pass the scope. The form without a scope, `useDocumentOperations(documentId)`, is deprecated.

## Count the operations

`document.header.revision.global` is the number of operations in the `global` scope, rejected ones included. For another scope, read `document.header.revision[scope]`. The count needs no extra load.

## See the history in Connect

The history button of `DocumentToolbar` opens Connect's revision history. It lists the document's operations and their errors.

Connect keeps the revision history in the URL. `?history` opens it, and `?history&historyPage=2` shows its second page, counted from the newest operations. While the URL has `?history`, Connect shows the revision history in place of the editor. These exports of `@powerhousedao/reactor-browser` open it from your own controls:

| Export | Does |
| --- | --- |
| `showRevisionHistory()` | Opens the revision history in a new browser history entry, so Back closes it. |
| `hideRevisionHistory()` | Closes the revision history. |
| `setRevisionHistoryPage(page)` | Opens the revision history on page `page`, from 1. Back returns to the page before. |
| `useRevisionHistoryVisible()` | Returns `true` while the URL opens the revision history. |
| `useRevisionHistoryPage()` | Returns the page in the URL, from 1. A missing or invalid value gives 1. |

## Render the revision history in your own view

`RevisionHistory` from `@powerhousedao/design-system/connect` is the view Connect shows. To show it inside an editor, pass it one scope's operations from `useDocumentOperations`:

```tsx
// editors/todo-editor/components/HistoryPanel.tsx
import { RevisionHistory } from "@powerhousedao/design-system/connect";
import { useDocumentOperations } from "@powerhousedao/reactor-browser";
import type { PHDocument } from "document-model";
import { useState } from "react";

type Props = { document: PHDocument; onClose: () => void };

export function HistoryPanel({ document, onClose }: Props) {
  const { id, name, revision } = document.header;
  const [scope, setScope] = useState("global");
  const { operations, isLoading, hasNextPage, fetchNextPage, error } =
    useDocumentOperations(id, scope, { limit: 500 });

  return (
    <RevisionHistory
      documentTitle={name}
      documentId={id}
      operations={operations}
      isLoading={isLoading}
      hasNextPage={hasNextPage}
      onLoadNextPage={fetchNextPage}
      error={error}
      scopes={Object.keys(revision)}
      scope={scope}
      onScopeChange={setScope}
      onClose={onClose}
    />
  );
}
```

- `RevisionHistory` loads every page of the scope before it shows the list. It calls `onLoadNextPage` while `hasNextPage` is `true`, so pass a function that keeps its identity between renders, such as `fetchNextPage`.
- When a page fails, it shows the operations loaded so far and stops loading.
- It shows `itemsPerPage` operations per page, 100 by default. Pass `page` and `onPageChange` to control the page. Without them, it keeps the page itself.
- `documentState` adds a header button that copies the state as JSON. `onCopyState` runs after that copy, and `onCopyDocId` after the user copies the document id.
- Don't pass `setRevisionHistoryPage` as `onPageChange` inside an editor. It opens Connect's revision history in place of the editor.
