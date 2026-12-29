---
title: Editor components and styling
description: The component libraries and their form fields, imports, `tsconfig.json` path aliases, `style.css` rules and the light and dark theme that editors and drive apps use. Read it before you write the UI of an editor or a drive app.
---

# Editor components and styling

Editors and drive apps share one set of conventions. The project's `tsconfig.json` and lint config enforce most of the import rules, and the checks in [Check your work](../01-get-started/07-check-your-work.md) report them.

## Components

- Every project has `@powerhousedao/design-system` and `@powerhousedao/document-engineering` as dev dependencies. Build the UI from their React components first.
- `@powerhousedao/design-system/connect` exports the components Connect's own views use, such as `DocumentToolbar`, `DocumentStateViewer`, `FolderItem`, `FileItem` and `Breadcrumbs`.
- Add shadcn or Vercel AI Elements only for primitives these libraries lack, such as a chat UI. See [Add shadcn and AI Elements](07-add-shadcn-and-ai-elements.md).
- Split the UI into components, one per file, in the editor's `components/` folder.
- Keep business logic out of presentation components.

## Form fields from `@powerhousedao/design-system/ui`

`@powerhousedao/design-system/ui` exports form fields and small primitives. Some of them:

| Component | Use |
| --- | --- |
| `Form` | A form on `react-hook-form`. `onSubmit` gets the values, keyed by each field's `name`. `defaultValues` fills the fields. |
| `TextField`, `SelectField`, `RadioGroupField`, `EnumField` | Fields with a label, a description, and validation messages. `SelectField` takes `options`, each `{ value, label }`, and `multiple` and `searchable`. |
| `TextInput`, `Input`, `Checkbox` | The inputs without a form. |
| `Button` | A button. `variant` is `"default"`, `"outline"` or `"ghost"`. `asChild` renders its child instead of a `<button>`. |
| `Popover`, `PopoverTrigger`, `PopoverContent` | A popover. |
| `Tooltip` | A tooltip on its children. `content` is what the tooltip shows. |
| `JsonViewer` | A collapsible view of a JSON value, passed as `data`. |
| `IdAutocomplete` | A field for an id, with options from `fetchOptionsCallback(userInput)`. |
| `SearchAutocomplete` | A search box that calls `fetchOptions(query)` and `onSelect(value)`. |
| `withFieldValidation(Component)` | Turns an input component into a field of a `Form`. |

A field such as `TextField` reads the form's state, so render it inside a `Form` and give it a `name`. It throws without a `name`. `required`, `minLength`, `maxLength` and `pattern` add those checks. `validators` takes one function or a list. Each function gets the value and the form's values, and returns `true` or an error message.

```tsx
// editors/todo-editor/components/NewItemForm.tsx
import { Button, Form, TextField } from "@powerhousedao/design-system/ui";

export function NewItemForm({ onAdd }: { onAdd: (label: string) => void }) {
  return (
    <Form
      onSubmit={(values: { label: string }) => onAdd(values.label)}
      resetOnSuccessfulSubmit
    >
      <TextField name="label" label="Label" required />
      <Button type="submit">Add</Button>
    </Form>
  );
}
```

## Other Connect components

Besides the components Connect's views use, `@powerhousedao/design-system/connect` has parts an editor can reuse:

- `DefaultEditorLoader`: a centered loader with a `message`. Use it as the fallback of a `<Suspense>` boundary.
- `Tabs` with `TabContent` children: tabs, each with a `label` and its content. `defaultValue` names the tab that opens first, by its `value` or, without one, by its label.
- `Disclosure`: a section that opens and closes, with `title`, `isOpen` and `onOpenChange`.
- `Toggle`: a switch, with the props of a checkbox `<input>`.
- `RevisionHistory`: Connect's revision history. See [Show operation history](04-show-operation-history.md).
- `EditorUndoRedoButtons`, `ToolbarUndoButton` and `ToolbarRedoButton`: undo and redo controls. See [Undo and redo](../03-documents-and-drives/06-undo-and-redo.md).
- `SyncStatusIcon`: a drive's sync status. See [Sync drives](../03-documents-and-drives/07-sync-drives.md).

To show a toast, see [Show toasts](09-show-toasts.md). To mark a drive app's drives in Connect, see [Show a badge on a drive](10-show-a-drive-badge.md).

## Imports

- Import a document model from its barrel, `document-models/<name>`. Its `<Name>` export is the latest version, and its `actions` and `utils` are properties of that export.
- Don't import files inside a model's folder, such as `document-models/todo/v1/modules/items.ts`. A path like that names one version, and it stays on that version when the model gets a new one.
- Take the model's types from `document-model`: `DocumentOf<typeof Todo>`, `ActionOf<typeof Todo>` and `GlobalStateOf<typeof Todo>`.
- Avoid `any` and type casts. The project's lint config turns `typescript/no-explicit-any` off, so the linter doesn't flag `any`. The `typescript/no-unsafe-*` rules catch only some uses of an `any` value.
- Write type-only imports as a separate `import type` statement. The lint rule `typescript/consistent-type-imports` requires it.
- End every relative import with `.js`, also when the source file is `.ts` or `.tsx`: `./components/ItemList.js`. The project compiles with `"module": "nodenext"`.
- When a third-party CLI writes relative imports without an extension, add `.js` to each of them.

## Path aliases

`tsconfig.json` maps these import paths:

| Import | File |
| --- | --- |
| `document-models` | `document-models/index.ts` |
| `document-models/<name>` | `document-models/<name>/index.ts` |
| `editors` | `editors/index.ts` |
| `editors/<name>` | `editors/<name>/index.ts` |
| `pieces`, `pieces/<name>` | `pieces/index.ts`, `pieces/<name>/index.ts` |
| `processors/<name>` | `processors/<name>/index.ts` |
| `scalars`, `scalars/<name>` | `scalars/index.ts`, `scalars/<name>/index.ts` |
| `subgraphs`, `subgraphs/<name>` | `subgraphs/index.ts`, `subgraphs/<name>/index.ts` |

Don't add an `@/*` alias to `tsconfig.json`. Import with the preceding aliases or with relative paths.

## Styles

- Style with Tailwind classes. The project's `style.css` imports Tailwind and Connect's styles, so the design system's tokens work as classes, such as `bg-background`, `text-foreground` and `text-muted-foreground`.
- The semantic tokens change with Connect's dark mode. Prefer them to fixed colors.
- The `ph-default-styles` class gives the elements inside it default styles: `h1`, `h2`, `h3`, paragraphs, `small`, text inputs, `textarea`, `select`, checkboxes, radios, buttons, links, lists, labels and `hr`. The generated `editor.tsx` uses it. The styles are in `@layer base`, so a utility class on an element wins.
- Put the package's own CSS rules and tokens in `style.css` at the project root. `ph build` ships them in the package's style sheet, so they apply in every Connect that loads the package.
- To theme this project's Connect, edit `hosts/connect/style.css`, not `style.css`. See [Theme and brand Connect](../08-connect/08-styles-and-branding.md).
- A `<style>` tag in a component also works. Scope its selectors to the editor's own elements.

## Follow Connect's light and dark theme

The semantic tokens follow the theme, so most editors need no code for it. To branch on the theme in a component, call `useTheme()` from `@powerhousedao/reactor-browser`:

```tsx
const { theme, isSystem, setTheme } = useTheme();
```

- `theme` is `"light"` or `"dark"`.
- `isSystem` is `true` when the user chose the system theme.
- `setTheme("light" | "dark" | "system")` changes the theme of Connect, not only of the editor.
