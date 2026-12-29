---
title: Send push notifications
description: Reach people with Connect closed, also on their phone, with `subscribeToPush` and a sender in your package's subgraph. Read it when a drive app has news that shouldn't wait until someone opens it.
---

# Send push notifications

A drive app can notify people through their browser or phone while Connect is closed. Connect shows the notification and opens the right page when it is clicked. Your package does the rest: it keeps the subscriptions and sends the pushes from its subgraph.

## What people need

- Connect built with offline support (`connect.app.offline`, on by default). Without it, and in development, `subscribeToPush` rejects.
- On iPhone and iPad, iOS 16.4 or later and Connect added to the Home Screen.
- To allow notifications when the browser asks.

`pushSupport()` tells you which of these is missing: `"ready"`, `"install-first"`, `"denied"` or `"unsupported"`.

## Subscribe from a click

Your server needs a VAPID key pair, which signs its pushes. Give the app the public key, and send the subscription back to your server:

```tsx
import {
  keepPushIcon,
  pushSupport,
  subscribeToPush,
} from "@powerhousedao/reactor-browser";

async function turnOn() {
  const subscription = await subscribeToPush(publicKey);
  await keepPushIcon(drive.header.id, drive.state.global.icon ?? "");
  await api.savePushSubscription(subscription);
}

<button disabled={pushSupport() !== "ready"} onClick={() => void turnOn()}>
  Turn on notifications
</button>;
```

- Call `subscribeToPush` first in the click handler. It asks for permission, and browsers only allow that during a click.
- `keepPushIcon` keeps the drive's icon on the device. Without it, notifications show Connect's icon.
- `currentPushSubscription(publicKey)` returns the subscription this browser has. Save it again whenever your app opens, because browsers renew them.
- `unsubscribeFromPush(publicKey)` ends it. Call it when the person signs out, and delete the subscription on your server.

Each public key gets its own subscription, so several apps and Switchboards can notify the same person.

## Send from the subgraph

Send JSON with a Web Push library such as `web-push`:

| Field    | Meaning                                                                                       |
| -------- | --------------------------------------------------------------------------------------------- |
| `title`  | The first line                                                                                |
| `body`   | The text                                                                                      |
| `tag`    | A new notification with the same tag replaces the earlier one                                 |
| `path`   | The page to open, with Connect's base path. Pages outside this Connect open its home page     |
| `icon`   | The drive's id, as given to `keepPushIcon`                                                    |
| `silent` | `true` for no sound                                                                           |

- Save a subscription only for a signed-in user, taken from the request's verified user and never from an argument. Otherwise anyone can receive someone else's notifications.
- Accept only the push services' own hosts as endpoints, or your server can be made to call any address.
- Check that the person may still read what you send, at the moment you send it.
- Every push shows a notification. Decide on the server whether to send; browsers end subscriptions that push without showing anything.
- Delete a subscription when the push service answers 404 or 410 twice.
