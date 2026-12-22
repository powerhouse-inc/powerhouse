// Connect's push worker: shows the notifications a drive app's server sends,
// and opens the right page when one is clicked. It caches and intercepts
// nothing; the offline worker (service-worker.ts) is separate.
//
// One service worker registration holds one push key, and each server that
// sends has its own. So Connect registers this file once per key, each time
// under a scope of its own (`<base>push/<key>/`; see reactor-browser's push).
//
// Shipped as written, not bundled: plain JavaScript without imports.

// Where Connect is served. The registration's own scope lies below it.
const BASE = new URL("./", self.location.href);
const ICON_CACHE = "ph-push-icons";

self.addEventListener("install", () => {
  void self.skipWaiting();
});

/** The drive's icon, kept as a PNG by the page; Connect's own otherwise. */
async function iconOf(driveId) {
  const fallback = new URL("pwa-192x192.png", BASE).href;
  if (!driveId) return fallback;
  try {
    const cache = await caches.open(ICON_CACHE);
    const kept = await cache.match(
      `${BASE.pathname}push/icons/${encodeURIComponent(driveId)}`,
    );
    return kept ? await kept.text() : fallback;
  } catch {
    return fallback;
  }
}

/** A page of this Connect, or its home page for any other address. */
function pageUrl(path) {
  try {
    const url = new URL(String(path ?? ""), BASE);
    const ours =
      url.origin === BASE.origin && url.pathname.startsWith(BASE.pathname);
    return ours ? url.href : BASE.href;
  } catch {
    return BASE.href;
  }
}

/** What was sent, or nothing when it isn't JSON. */
function readPush(event) {
  try {
    return event.data?.json() ?? {};
  } catch {
    return {};
  }
}

async function show(push) {
  const silent = push.silent === true;
  // A dot: how much is unread is only known once Connect opens.
  void self.navigator.setAppBadge?.().catch(() => {});
  // Always shows something: browsers drop subscriptions that push unseen.
  await self.registration.showNotification(push.title || "New message", {
    body: push.body ?? "",
    tag: push.tag,
    silent,
    renotify: !!push.tag && !silent,
    icon: await iconOf(push.icon),
    badge: new URL("push-badge.png", BASE).href,
    data: { path: push.path },
  });
}

async function open(path) {
  const url = pageUrl(path);
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // The page this worker's scope doesn't control can't be navigated from
  // here, so Connect does it (utils/open-from-push.ts).
  const connect = windows.find((w) => !w.url || pageUrl(w.url) === w.url);
  if (!connect) return self.clients.openWindow(url);
  connect.postMessage({ type: "PH_OPEN_PATH", url });
  return connect.focus();
}

self.addEventListener("push", (event) => {
  event.waitUntil(show(readPush(event)));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data?.path));
});
