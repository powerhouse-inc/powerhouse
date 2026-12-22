---
title: Show a badge on a drive
description: Put a number or an unread mark on your drive app's drives in Connect's home page and sidebar with the module's `useDriveBadge` hook. Read it when a drive app has something waiting for the person, such as unread messages or items to review.
---

# Show a badge on a drive

A drive app can put a badge on each of its drives where Connect lists them: the home page tile and the sidebar icon. The badge is for the person looking, such as their unread mentions in a chat or the items waiting for their review. Add a `useDriveBadge` hook to the app's module.

## Add the hook to the module

```tsx
// editors/review-board/module.ts
import type { EditorModule } from "document-model";
import { lazy } from "react";
import { useWaitingReviews } from "./badge.js";

export const ReviewBoard: EditorModule = {
  Component: lazy(() => import("./editor.js")),
  documentTypes: ["powerhouse/document-drive"],
  config: { id: "review-board", name: "Review Board" },
  useDriveBadge: (drive) => {
    const waiting = useWaitingReviews(drive.header.id);
    return waiting > 0
      ? { count: waiting, label: `${waiting} to review` }
      : null;
  },
};
```

Connect calls the hook for every drive that opens in the app while the drive's tile or sidebar icon shows, including on the home page, when the app's editor isn't open. It returns:

- `count`: a red number on the icon's corner. 0 shows no number, and Connect shows 99+ past 99.
- `unread`: something is new. With no number, the tile shows a dot and the sidebar a bar at its edge, as chat apps mark a server.
- `label`: what the badge means, read out with the drive's name by screen readers, such as "3 mentions". Without it, Connect says "3 new" or "unread".
- `null` or `undefined`: no badge.

Connect also adds up the counts of all drives and shows the total on the installed app's icon and in front of the page title, such as "(3) Team chat". Drives that are only `unread` don't add to it.

## Keep the hook light

The hook runs on Connect's home page for each of the app's drives, so keep it cheap:

- Load what it needs in the module, not in the editor's lazy chunk, and keep that code small.
- Share one request or subscription per drive between the editor and the hook, for example with a store at module level and `useSyncExternalStore`, so the badge changes as soon as the editor marks something read.
- Poll gently, such as every 30 seconds and when the window gets focus, or listen to a stream you already have.
- Hooks follow React's rules: call the same hooks on every render.

If the hook throws, Connect logs a warning and shows no badge for that drive. The tile and the icon stay.

A Connect older than 6.3.3 ignores `useDriveBadge`, so a package can add it without raising the Connect version it needs.
