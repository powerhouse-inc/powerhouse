---
title: Check permissions in an editor
description: Ask whether the user may run an action with `useCanExecute`, read `useUserPermissions`, and know when each answer means something. Read it when an editor should disable a control the user can't use.
---

# Check permissions in an editor

`useCanExecute` predicts whether the reactor will accept a set of actions on a document, so an editor can disable a control before the user clicks it. `useUserPermissions` reads Connect's allow list. Both come from `@powerhousedao/reactor-browser`.

A check is a prediction. The write path decides when the action arrives, so keep handling rejected actions as [Show rejected actions](03-show-rejected-actions.md) describes.

## Know when a check means something

The reactor decides from the document's policy only when it enforces policies, with the `authEnforcement` feature flag on. Connect's flags are in [Reactor and sign-in settings](../08-connect/10-reactor-and-sign-in-settings.md). `authEnforcement` is off by default.

With `authEnforcement` off, no document policy decides a write, so there is nothing to predict. `useCanExecute` then returns the status `"unsupported"`, which is not a denial. Render the control as you would without the check.

## Disable a control the user can't use

Pass the document's id and the actions to check, each as `{ scope, type, input? }`. `type` is the action's type, such as `ADD_ITEM`.

```tsx
// editors/todo-editor/components/AddItemButton.tsx
import { useCanExecute } from "@powerhousedao/reactor-browser";

type Props = { documentId: string; onAdd: () => void };

export function AddItemButton({ documentId, onAdd }: Props) {
  const { status, allAllowed, evaluations } = useCanExecute(documentId, [
    { scope: "global", type: "ADD_ITEM" },
  ]);
  const denied = status === "ready" && !allAllowed;
  const verdict = evaluations?.[0];

  return (
    <button
      type="button"
      disabled={denied || status === "loading"}
      title={verdict?.decision === "deny" ? verdict.reason : undefined}
      onClick={onAdd}
    >
      Add item
    </button>
  );
}
```

- Write the candidates as plain objects. The hook compares them by content, so an inline array doesn't load the answer again on each render. Don't pass the result of an action creator: it carries a new id and timestamp each time.
- When the policy's answer depends on the action's input, pass `input`. Without it, the reactor predicts the answer for an empty input.
- The third argument is the branch, `"main"` by default.

## Read the result

| Field | Value |
| --- | --- |
| `status` | `"idle"` without a document id. `"loading"` while it asks, or while sign-in is still settling. `"ready"` with an answer. `"unsupported"` when the reactor doesn't enforce policies or no reactor is loaded. `"error"` when the check failed. |
| `evaluations` | One entry per candidate, in order: `{ decision: "allow" }` or `{ decision: "deny", reason }`. Set when `status` is `"ready"`. |
| `allAllowed`, `anyAllowed`, `allDenied`, `anyDenied` | The verdicts combined. Over an empty list of candidates, all four are `false`. |
| `error` | The error, when `status` is `"error"`. |
| `refetch()` | Asks again. |

The hook asks again when the document's revision changes, when the signed-in user changes, and when the candidates change. A write to another document doesn't trigger it, even when the policy reads that document. Call `refetch()` then.

The types are `CanExecuteState` and `CanExecuteStatus` from `@powerhousedao/reactor-browser`, and `ActionCandidate` and `Evaluation` from `@powerhousedao/reactor`.

## Check outside React

`useCanExecute` calls `evaluateActions(documentId, branch, candidates)` on the reactor client. Server code calls it on a write client, such as `request.clients.write` in a subgraph resolver. It throws `AuthEnforcementDisabledError` from `@powerhousedao/reactor` when `authEnforcement` is off. The client that `useReactorClient()` returns doesn't have the method. See [Reactor client reference](../03-documents-and-drives/02-reactor-client-reference.md).

To check the caller of a GraphQL request instead, see [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Read Connect's allow list

`useUserPermissions()` returns `{ isAllowedToCreateDocuments, isAllowedToEditDocuments }`. It doesn't read document policies. It checks the signed-in user's address against the `allowList` of Connect's config:

- Without an allow list, both values are `true`. Connect sets none by default, so in most projects both are always `true`.
- With an allow list, both are `true` only when the list holds the user's address.

`getUserPermissions()` returns the same values outside React. The drive functions of `@powerhousedao/reactor-browser`, such as `addFolder` and `deleteNode`, check `isAllowedToCreateDocuments` and throw when it is `false`.
