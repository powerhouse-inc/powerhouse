---
title: Read and change the document
description: Type an editor's `document` and `dispatch` props from the document model, dispatch its actions, create ids with `generateId`, read other documents with the `@powerhousedao/reactor-browser` hooks, and call the reactor client. Read it when you build an editor's UI.
---

# Read and change the document

Connect renders an editor with two props. `document` is the open document, and `dispatch` applies actions to it. Type both from the document model.

The examples use the document model that `ph generate document-model --name Todo` writes. Its latest version is the `Todo` export of `document-models/todo`. Its global state holds `items`, and its operations are `addItem` and `setItemDone`.

## Type the props

```tsx
// editors/todo-editor/editor.tsx
import { DocumentToolbar } from "@powerhousedao/design-system/connect";
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Todo } from "document-models/todo";
import { ItemList } from "./components/ItemList.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof Todo>, ActionOf<typeof Todo>>) {
  return (
    <div>
      <DocumentToolbar document={document} />
      <ItemList document={document} dispatch={dispatch} />
    </div>
  );
}
```

- `DocumentOf<typeof Todo>` is the document type. `document.state.global` has the model's state type.
- `ActionOf<typeof Todo>` is the union of the actions that `Todo.actions` creates.
- Render `<DocumentToolbar document={document} />` from `@powerhousedao/design-system/connect` first, at the top, with nothing beside it. It shows the document's name and controls such as undo, redo, download, revision history, and close. Without `document`, it shows the document of the nearest `EditorDocumentProvider`, else Connect's selected document.
- The scaffold imports the model under the local name `documentModel`. These examples import it by its export name, `Todo`. Where the model appears only in types, import it with `import type`.

## Dispatch an action

`Todo.actions` holds one action creator per operation, named after the operation. It also holds the base actions every document has, such as `setName`. Pass the creator's result to `dispatch`.

```tsx
// editors/todo-editor/components/ItemList.tsx
import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { generateId } from "document-model";
import { Todo } from "document-models/todo";

type Props = Pick<
  EditorProps<DocumentOf<typeof Todo>, ActionOf<typeof Todo>>,
  "document" | "dispatch"
>;

export function ItemList({ document, dispatch }: Props) {
  const { items } = document.state.global;

  return (
    <div>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <input
              type="checkbox"
              checked={item.done}
              onChange={(e) =>
                dispatch(
                  Todo.actions.setItemDone({
                    id: item.id,
                    done: e.target.checked,
                  }),
                )
              }
            />
            {item.label}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() =>
          dispatch(
            Todo.actions.addItem({ id: generateId(), label: "New item" }),
          )
        }
      >
        Add item
      </button>
    </div>
  );
}
```

- Create the id of a new object with `generateId()` from `document-model`, and pass it in the action's input.
- `dispatch` returns nothing. When the reactor applies the action, Connect renders the editor again with the new `document`.
- To learn whether an action applied, pass `dispatch` callbacks. See [Show rejected actions](03-show-rejected-actions.md).
- Pass `document` and `dispatch` to child components as props. A document model declared with `defineDocumentModel` has no generated hooks.
- To name a part of the state, use `GlobalStateOf` from `document-model`: `type TodoItem = GlobalStateOf<typeof Todo>["items"][number];`.

[Use a document model in code](../02-document-models/08-use-a-document-model-in-code.md) covers the model's exports.

## Read other documents

The `@powerhousedao/reactor-browser` hooks read documents other than the editor's own.

| To read | Call |
| --- | --- |
| A document by id | `useDocumentById(id)`. It returns `[document, dispatch]`. |
| The documents in the open drive | `useDocumentsInSelectedDrive()` |
| The documents in the open folder | `useDocumentsInSelectedFolder()` |
| The model's documents in every drive, a page at a time | `useDocumentsOfType(Todo)` |

The first three hooks return documents of every type. Keep the model's documents with `Todo.utils.isDocumentOfType`, which also narrows their TypeScript type. `useDocumentsOfType(Todo)` checks each document against the model and returns the ones that fail in `invalid`.

```tsx
// editors/todo-editor/components/OtherLists.tsx
import { useDocumentsInSelectedDrive } from "@powerhousedao/reactor-browser";
import { Todo } from "document-models/todo";

export function OtherLists() {
  const lists = useDocumentsInSelectedDrive()?.filter(
    Todo.utils.isDocumentOfType,
  );
  return (
    <ul>
      {lists?.map((list) => (
        <li key={list.header.id}>
          {list.header.name}: {list.state.global.items.length} items
        </li>
      ))}
    </ul>
  );
}
```

These hooks suspend until their documents load. Render the component inside a `<Suspense>` boundary. To list every document of one type across drives, see [List documents of one type across drives](../08-connect/04-list-documents-of-a-type.md). For links to other documents and navigation, see [Load data and navigate in a route](../08-connect/03-load-data-and-navigate.md).

A legacy document model exports generated hooks, such as `useSelected<Model>Document()`, from its barrel. See [Legacy document models](../13-legacy-and-migration/02-legacy-document-models.md).

## Read one document of a type

`useDocumentOfType(id, documentType)` from `@powerhousedao/reactor-browser` reads a document by id and checks its type. It returns `[document, dispatch]`, typed by its two type parameters. `Todo.documentModel.global.id` is the model's document type.

```tsx
const [list, dispatchToList] = useDocumentOfType<
  DocumentOf<typeof Todo>,
  ActionOf<typeof Todo>
>(listId, Todo.documentModel.global.id);
```

- It suspends while the document loads, as `useDocumentById` does.
- It throws when the document isn't found, when no loaded package has a document model of that type, or when the document has another type. Render the component inside an error boundary.
- Without an id or a type, it returns an empty array.

## Read a document without suspending

`useDocumentSafe(id)` from `@powerhousedao/reactor-browser` doesn't suspend or throw. Use it when the id can point at a deleted document, and render a placeholder instead.

```tsx
// editors/todo-editor/components/LinkedList.tsx
import { useDocumentSafe } from "@powerhousedao/reactor-browser";

export function LinkedList({ id }: { id: string }) {
  const { status, data } = useDocumentSafe(id);
  if (status === "pending") return <p>Loading</p>;
  if (status !== "success") return <p>List not found</p>;
  return <p>{data.header.name}</p>;
}
```

| Field | Value |
| --- | --- |
| `status` | `"initial"` without an id, then `"pending"`, `"success"` or `"error"`. |
| `data` | The document, when `status` is `"success"`. |
| `isPending` | `true` while `status` is `"pending"`. |
| `error` | The reason the load failed, such as a missing document. |
| `reload()` | Loads the document again. `undefined` without an id. |
| `isRefetching` | `true` while a loaded document loads again. `data` keeps the loaded one. |
| `refetchError` | The error of the last reload that failed. `data` keeps the loaded one. |

The hook renders again when the document changes. `useGetDocumentAsync(id)` returns the same fields but doesn't subscribe to changes, so prefer `useDocumentSafe`.

## Load documents in an event handler

`useGetDocument()` from `@powerhousedao/reactor-browser` returns a function that loads a document by id and returns a promise. `useGetDocuments()` returns one that takes an array of ids. The array version skips documents it can't load, so its result can be shorter than the ids. Neither suspends, so call them in event handlers and effects.

## Dispatch to a document you already have

`useDocumentById` returns a `dispatch` for the document it reads. For a document from another hook, such as `useDocumentsInSelectedDrive()`, call `useDispatch(document)` from `@powerhousedao/reactor-browser`. It returns `[document, dispatch]`. The `dispatch` takes the same callbacks as the editor's, and stays the same function while the document's id stays the same.

```tsx
// editors/todo-editor/components/AddToList.tsx
import { useDispatch } from "@powerhousedao/reactor-browser";
import type { DocumentOf } from "document-model";
import { generateId } from "document-model";
import { Todo } from "document-models/todo";

export function AddToList({ list }: { list: DocumentOf<typeof Todo> }) {
  const [, dispatch] = useDispatch(list);
  return (
    <button
      type="button"
      onClick={() =>
        dispatch(Todo.actions.addItem({ id: generateId(), label: "New item" }))
      }
    >
      Add to {list.header.name}
    </button>
  );
}
```

## Call the reactor client

`useReactorClient()` from `@powerhousedao/reactor-browser` returns the reactor client Connect runs, or `undefined` before it loads. It holds a part of `IReactorClient`: the reads `get`, `find`, `getOperations` and `subscribe`, the writes on `client.write`, and `undo`, `redo`, `undoRedoTargets` and `undoRedoAvailability`. The client's top-level `execute`, `create` and `deleteDocument` are deprecated: write through `client.write`. Use the client for what the hooks don't cover, such as a document by slug: `client.get(slug)`. The hooks cache documents and render again on changes, and the client does neither. [Reactor client reference](../03-documents-and-drives/02-reactor-client-reference.md) describes each method.
