---
title: Create a drive app
description: Scaffold a drive app with `ph generate app`, see the files it writes in `editors/<id>/`, and learn when codegen writes them again. Read it when a drive needs its own view in Connect.
---

# Create a drive app

A drive app is the view Connect shows for a drive: its own listing, forms, and tools around the open document. It is an editor module for the `powerhouse/document-drive` document type. It lives in `editors/`, beside the project's editors.

## Generate the drive app

1. Check `editors/` for a drive app. A drive app's `module.ts` lists `powerhouse/document-drive`. If the project has one, decide whether to change it or add a second drive app.
2. Run `ph generate app` with a name and the document types the drive app holds:

   ```bash
   ph generate app --name "Todo Drive" --document-types my-project/todo
   ```

   - `--document-types` takes a comma-separated list, and you can repeat it. Without it, the drive app allows every document type.
   - `--disable-drag-and-drop` turns off file drops on the drive.

3. Open `editors/todo-drive/editor.tsx`.

The drive app's id and folder name are the kebab-cased name. Run `ph generate app --help` for every option.

## Read the files it writes

| Path | What it holds |
| --- | --- |
| `editors/<id>/editor.tsx` | The drive app's root component, `Editor`. It applies `config.ts` and renders `DriveExplorer`. |
| `editors/<id>/components/` | `DriveExplorer.tsx`, which shows `FolderTree.tsx` beside the open document or `DriveContents.tsx`. `DriveContents.tsx` renders `NavigationBreadcrumbs.tsx`, `Folders.tsx`, `Files.tsx`, `EmptyState.tsx` and `CreateDocument.tsx`. |
| `editors/<id>/config.ts` | `editorConfig`, with `allowedDocumentTypes` and `isDragAndDropEnabled`. |
| `editors/<id>/module.ts` | The module's id, name and document type, `powerhouse/document-drive`. |

Codegen registers the drive app in `editors/editors.ts` and `editors/index.ts`, and adds it to the `apps` list of `powerhouse.manifest.json`. [Build the drive app](02-build-the-drive-app.md) covers the props and the hooks the components use.

## Edit the scaffold

All four parts are yours. Codegen generates the drive app again when you run `ph generate app --dir <id>`, `ph generate app --all` or `ph generate all`.

- When `editor.tsx` declares a function named `Editor`, codegen leaves `editor.tsx`, `components/`, `config.ts` and `module.ts` as they are. It only registers the drive app again.
- Without that function, codegen writes `editor.tsx`, `config.ts` and `module.ts` again, and adds any missing file to `components/`.

Keep the root component a `function Editor` declaration. To change the document types the drive app allows, edit `allowedDocumentTypes` in `config.ts`.

A drive opens in the drive app only when the drive names it. See [Attach a drive app to a drive](03-attach-an-app-to-a-drive.md).

[Vetra Studio](../01-get-started/06-vetra-studio.md) creates a drive app as a document in the Vetra drive. Codegen then writes the same files.
