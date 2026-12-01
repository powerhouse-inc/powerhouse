---
title: Create an editor
description: Scaffold an editor for a document model with `ph generate editor`, and see which of its files you edit and which ones codegen rewrites. Read it when a document model needs a UI in Connect.
---

# Create an editor

An editor is the React component Connect shows for the documents of one type. `ph generate document-model --name` writes one with every new document model. To add another editor, run `ph generate editor`.

## Start from the editor of a new document model

`ph generate document-model --name Todo` writes the document model and its editor, `Todo Editor`, in `editors/todo-editor/`. The command lists each file it wrote and ends with this line:

```
Generated editor "Todo Editor" in editors/todo-editor
```

Edit that editor. [Create a document model](../02-document-models/02-create-a-document-model.md) covers the rest of the command.

## Generate an editor

1. Find the document type. It is the `id` that `document-models/<name>/v<n>/definition.ts` passes to `defineDocumentModel`, for example `my-project/todo`.
2. Check `editors/` for an editor of the same document type. The command doesn't refuse a second editor for a type, so decide whether to change the existing editor or add another.
3. Run `ph generate editor` with a name and the document type:

   ```bash
   ph generate editor --name "Todo Board" --document-type my-project/todo
   ```

4. Open `editors/todo-board/editor.tsx`.

The editor's id and folder name are the kebab-cased name. An editor has one document type. If no document model in the project declares the type, the command fails and lists the types the document models declare.

## Know which files are yours

| Path | Owner |
| --- | --- |
| `editors/<id>/editor.tsx` | You. Codegen writes it once. |
| `editors/<id>/components/` | You. Create it for the editor's components. |
| `editors/<id>/module.ts` | Codegen. It rewrites the file each time it generates the editor. |
| `editors/editors.ts`, `editors/index.ts` | Codegen. They list every editor and drive app in the project. |
| `powerhouse.manifest.json` | Codegen adds the editor to its `editors` list. |

`module.ts` holds the editor's id, name and document type, and loads `editor.tsx`. It types the module as `EditorModule<DocumentOf<typeof documentModel>, ActionOf<typeof documentModel>>`. When codegen generates the editor again, it reads these values from `module.ts`.

To change the editor's document type, for example after the document model's type id changes, set `documentTypes` in `module.ts` to the new type. Then run `ph generate editor --dir <id>`. It rewrites the editor's generated files for the new type and keeps your `editor.tsx`.

## Keep the `Editor` function

`editor.tsx` default-exports a function named `Editor`. Codegen generates the editor again when you run `ph generate editor --dir <id>`, `ph generate editor --all` or `ph generate all`. Each time, it keeps an `editor.tsx` that declares a function named `Editor`. It replaces any other `editor.tsx` with the scaffold.

- Keep the main component a `function Editor` declaration. A `const Editor = () => ...` arrow function is not kept.
- Build the UI in `editor.tsx`. Don't create a second main component.
- Put the other components in `components/`, one per file.

## Read the scaffold

The generated `editor.tsx` does these things:

- It imports the document model from `../../document-models/<name>/index.js` under the local name `documentModel`.
- It types its props as `EditorProps<DocumentOf<typeof documentModel>, ActionOf<typeof documentModel>>`.
- It renders `DocumentToolbar`, a name input that dispatches `setName` and shows a rejected action's message, the document's id, type and dates, and `DocumentStateViewer` with the state.

Replace the body with your UI. [Read and change the document](02-read-and-change-the-document.md) covers the props, the actions and `dispatch`. After a change, run the checks in [Check your work](../01-get-started/07-check-your-work.md).

## Other ways to create an editor

- For a legacy document model, `ph generate editor` writes an editor that imports types and `actions` from the model's barrel. See [Legacy document models](../13-legacy-and-migration/02-legacy-document-models.md).
- [Vetra Studio](../01-get-started/06-vetra-studio.md) creates an editor as a document in the Vetra drive. Codegen then writes the same files.
