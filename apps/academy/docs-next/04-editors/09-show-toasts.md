---
title: Show toasts
description: Show a toast from an editor or a drive app with `usePHToast`, and render your own toasts with `toast`, `dismiss` and `ToastContainer` from the design system. Read it when an editor must confirm an action or report an error briefly.
---

# Show toasts

`usePHToast()` from `@powerhousedao/reactor-browser` returns the host's toast function. In Connect, its toasts appear in Connect's toast area, at the bottom right. Use it in editors and drive apps.

## Show a toast in Connect

```tsx
// editors/todo-editor/components/CopyIdButton.tsx
import { usePHToast } from "@powerhousedao/reactor-browser";

export function CopyIdButton({ documentId }: { documentId: string }) {
  const toast = usePHToast();

  function copy() {
    navigator.clipboard
      .writeText(documentId)
      .then(() => toast?.("Copied the document id", { type: "success" }))
      .catch(() => toast?.("Could not copy the id", { type: "error" }));
  }

  return (
    <button type="button" onClick={copy}>
      Copy id
    </button>
  );
}
```

- `usePHToast()` returns `undefined` in a host that sets no toast function, such as a test. Call it as `toast?.(...)`.
- The first argument is a string or a React node.
- `type` is `"default"`, `"success"`, `"error"`, `"warning"` or `"info"`. Connect's own types, `"connect-success"`, `"connect-warning"`, `"connect-loading"` and `"connect-deleted"`, add Connect's icons.
- `autoClose` sets the time in milliseconds before the toast closes. `false` keeps it open until the user closes it.
- The function returns nothing, so a caller can't close a toast it showed.

A host sets the function with `setPHToast(fn)`. Connect sets it when it starts. An editor doesn't call it.

## Render your own toasts

`@powerhousedao/design-system/connect/toast` exports the parts Connect builds its toasts from, on `react-toastify`:

| Export | Does |
| --- | --- |
| `toast(content, options?)` | Shows a toast and returns its id. `options.type` takes the same types as `usePHToast`, and is required when you pass `options`. The other options are `react-toastify`'s. |
| `dismiss(toastId?)` | Closes the toast with that id, or every toast without an id. |
| `ToastContainer` | Renders the toasts, with Connect's close button. It takes `react-toastify`'s container props, such as `position`. |

A `toast` call without a `containerId` shows only in a `ToastContainer` without one. Connect's toast area has its own id, so these toasts don't appear there. Render a `ToastContainer` of your own, for example in a page that runs outside Connect:

```tsx
import {
  ToastContainer,
  toast,
} from "@powerhousedao/design-system/connect/toast";

export function SaveButton() {
  return (
    <>
      <button
        type="button"
        onClick={() => toast("Saved", { type: "connect-success" })}
      >
        Save
      </button>
      <ToastContainer position="bottom-right" />
    </>
  );
}
```
