---
title: Open and restyle modals
description: Open Connect's modals with `showPHModal` or a link, see which modals live in the URL, and replace a modal's view or frame every core modal with `staticData`. Read it to open a modal or change how a modal looks.
---

# Open and restyle modals

Editors, drive apps and Connect open modals with `showPHModal(modal)` from `@powerhousedao/reactor-browser`. The open modal's view reads it with `usePHModal()` and closes it with `closePHModal()`.

## Modals that live in the URL

A routed modal lives in the URL as `?modal=<id>` plus its fields. A link opens it, `modalHref(modal)` returns that link's href, and a reload keeps the modal open. Opening and closing replace the current history entry, so Back leaves the page, not the modal.

| Modal | `?modal=` | View from |
| --- | --- | --- |
| `createDocument` | `create-document&documentType=<type>`, with optional `&documentModelVersion=<n>` and `&driveId=<id>` | core |
| `login` | `login` | core |
| `addDrive` | `add-drive` | generic plugin |
| `driveSettings` | `drive-settings&driveId=<id>` | generic plugin |
| `debugSettings` | `debug-settings` | generic plugin |
| `inspector` | `inspector` | generic plugin |
| `disclaimer` | `disclaimer` | generic plugin |
| `cookiesPolicy` | `cookies-policy` | Connect's analytics consent |

Confirmations and notices stay out of the URL:

- Core's: `deleteItem`, `confirmDocumentUpgrade`, `downloadDocumentWithErrors`, `documentVersionUnsupported` and `driveAuthRequired`.
- The generic plugin's: `deleteDrive`, `upgradeDrive` and `clearStorage`.
- Connect's file handler: `openFileDocuments`.

Core has a plain view for each of its modals, so every host can show what editors and drive apps open. With the generic plugin, Connect shows its design-system views for all of them.

## Link to a modal

A plain `<a href={modalHref(modal)}>` reloads Connect. `useModalLinkProps(modal)` returns a link that opens the modal in place on a plain click, and gives its URL to new tabs and copied links:

```tsx
import { useModalLinkProps } from "@powerhousedao/reactor-browser";

const modal = { type: "createDocument", documentType: "powerhouse/todo" } as const;

function NewTodoListLink() {
  return <a {...useModalLinkProps(modal)}>New todo list</a>;
}
```

- The href follows the page's query params as they change.
- A confirmation, such as `deleteItem`, has no URL of its own. Open it with `showPHModal(modal)` from a button.
- `createDocument` creates the document in the open drive and its open folder, then opens the new document in its drive, wherever the modal was opened. Outside a drive it asks which drive, preselects the only one, and offers to add a drive when there is none. To choose the drive yourself, give it `driveId`: `{ type: "createDocument", documentType: "powerhouse/todo", driveId }`.

## Replace a modal's view

A route's `staticData.modals` replaces the host's view of a modal while the route matches. The deepest matched route wins. The view reads the modal with `usePHModal()`.

`ModalDialog` opens the view as a modal, centered, with a backdrop. Escape and a click on the backdrop close it. A plain `<dialog open>` gets none of that. In `_app.tsx` and in overrides of Connect's routes, import `ModalDialog` from `@powerhousedao/connect/layout`. In a route a package offers, import it from `@powerhousedao/connect-core/router`.

```tsx
// hosts/connect/routes/_app.tsx
import { ModalDialog } from "@powerhousedao/connect/layout";
import { closePHModal, usePHModal } from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  component: Layout,
  staticData: { modals: { createDocument: CreateTodoList } },
});

function CreateTodoList() {
  const modal = usePHModal();
  if (modal?.type !== "createDocument") return null;
  return (
    <ModalDialog labelledBy="new-todo-list" className="rounded-xl p-6">
      <h2 id="new-todo-list">New {modal.documentType}</h2>
      <button onClick={closePHModal}>Cancel</button>
    </ModalDialog>
  );
}
```

- On an override of one of Connect's routes, spread `options.staticData` into your `staticData` first, when it has any.
- When a view throws, Connect closes the modal and logs the error.

## Frame every core modal

A route's `staticData.modalFrame` lays out every core modal while the route matches, so one component restyles all of them. Each modal passes its title, content and buttons. `ModalDialog` keeps the dialog's behavior.

A frame applies only in a host whose composition leaves out the generic plugin. With the generic plugin, which a default Connect runs, the design system draws every modal.

```tsx
// hosts/connect/routes/_app.tsx
import type { ModalFrameProps } from "@powerhousedao/connect/layout";
import { ModalDialog } from "@powerhousedao/connect/layout";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  component: Layout,
  staticData: { modalFrame: Frame },
});

function Frame({ title, titleId, actions, children }: ModalFrameProps) {
  return (
    <ModalDialog labelledBy={titleId} className="rounded-xl p-0 shadow-2xl">
      <h2 id={titleId}>{title}</h2>
      <div>{children}</div>
      <footer>{actions}</footer>
    </ModalDialog>
  );
}
```

- The deepest matched route's frame wins. On `_app`, it frames the modals opened inside the layout.
- It frames core's modals only. A view a route gives in `staticData.modals` draws its own frame.
- The content and buttons keep core's markup. Style them from the frame, for example with Tailwind classes that start with `[&_button]:`.
