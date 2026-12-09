---
title: Attach a drive app to a drive
description: Make a drive open in a drive app with `preferredEditor`, through Connect's Create Drive dialog, the `addDrive` tool of `reactor-mcp`, `addDrive` in code, `connect.drives.defaultDrives` or `vetra.previewDrive.app`. Read it when a drive opens in the wrong view.
---

# Attach a drive app to a drive

A drive opens in the drive app that its `header.meta.preferredEditor` names. The value is the drive app's id, `config.id` in its `module.ts`.

When the drive names no drive app, or one that no loaded package provides, Connect shows its Drive Explorer. The Create Drive dialog lists the Drive Explorer as **Drive Explorer App**, and its id is `GenericDriveExplorer`. Each drive's card on Connect's home page shows the name of the drive's app, or **Drive Explorer App**. If a named drive app is still missing 3 seconds after the drive opens, Connect logs a warning in the browser console.

## Choose the drive app for a new drive in Connect

1. Open Connect's add drive dialog.
2. On the **Create Drive** tab, enter the **Drive Name**.
3. Pick the drive app in **Drive App**. Drive apps from packages come before Connect's own, and the dialog preselects the first one.
4. Click **Create new drive**.

## Create a drive with `reactor-mcp`

Call the `addDrive` tool with the drive app's id:

```json
{ "name": "Todos", "preferredEditor": "todo-drive" }
```

Vetra Studio lists the drives on the local Switchboard, so the new drive shows there.

## Create a drive in code

Pass the drive app's id as the second argument of `addDrive` from `@powerhousedao/reactor-browser`:

```ts
import { addDrive } from "@powerhousedao/reactor-browser";

const drive = await addDrive({ global: { name: "Todos" } }, "todo-drive");
```

## Give every user a drive

A local entry in `connect.drives.defaultDrives` of `powerhouse.config.json` names its drive app in `app`:

```json
{
  "connect": {
    "drives": {
      "defaultDrives": [
        { "local": true, "id": "todos", "name": "Todos", "app": "todo-drive" }
      ]
    }
  }
}
```

Connect creates the drive with that id on first boot and opens it in the drive app. Later boots don't create it again. See [Connect runtime config](../08-connect/09-runtime-config.md).

## Open the Vetra Preview drive in the drive app

Set the drive app's id in `powerhouse.config.json`:

```json
{
  "vetra": { "previewDrive": { "app": "todo-drive" } }
}
```

- `ph vetra --watch` creates the Vetra Preview drive and sets this drive app on it each time it starts. Restart Vetra after you change the field: call the `restartVetra` tool that `ph mcp` serves, or run `ph vetra --watch --restart`.
- `ph run vetra` sets the drive app only when it creates the drive. It leaves an existing Vetra Preview drive as it is.
- The field is in the project's files, so a fresh clone gets the same drive app.

## Change the drive app of an existing drive

Connect has no control for this. Change the drive's header with the `SET_PREFERRED_EDITOR` action.

- With `reactor-mcp`, call `addActions` on the drive with this action:

  ```json
  {
    "type": "SET_PREFERRED_EDITOR",
    "scope": "header",
    "input": { "preferredEditor": "todo-drive" }
  }
  ```

- In code, call `setPreferredEditorOnNode(driveId, "todo-drive")` from `@powerhousedao/reactor-browser`.

The change syncs like any other operation on the drive. `null` as `preferredEditor` clears the drive app, and the drive opens in the Drive Explorer.

To read which drive app a drive uses, call `useAppModuleById(drive.header.meta?.preferredEditor)` from `@powerhousedao/reactor-browser`. It returns the drive app's module, or `undefined` when no loaded package provides it.
