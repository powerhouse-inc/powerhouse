/**
 * Push notifications for drive apps. The app's own server sends them, signed
 * with its key; Connect's push worker shows them, also while Connect is
 * closed. One service worker registration holds one key, so each key gets a
 * registration of its own beside Connect's offline worker.
 */
import { resolveUrlPathname } from "../utils/url.js";

export type PushSupport =
  /** Can subscribe, asking for permission if need be. */
  | "ready"
  /** iPhone and iPad: only once Connect is on the Home Screen. */
  | "install-first"
  /** The person blocked notifications; only browser settings change that. */
  | "denied"
  /** The browser can't. */
  | "unsupported";

const ICON_CACHE = "ph-push-icons";
const ICON_SIZE = 192;
/** Marks a kept icon with the source it was drawn from. */
const ICON_SOURCE_HEADER = "x-ph-icon-source";

function isAppleMobile(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPads introduce themselves as Macs, which have no touch screen.
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/** Whether this browser can get push notifications, and if not, why. */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "unsupported";
  }
  if (isAppleMobile() && !isInstalled()) return "install-first";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  return "ready";
}

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest).slice(0, 8), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function scopeOf(publicKey: string): Promise<string> {
  return resolveUrlPathname(`push/${await shortHash(publicKey)}/`);
}

/** The key's registration, if it has one. */
async function registrationOf(
  publicKey: string,
): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return undefined;
  }
  const scope = await scopeOf(publicKey);
  const found = await navigator.serviceWorker.getRegistration(scope);
  // Without one of its own, the browser answers with Connect's main worker.
  return found && new URL(found.scope).pathname === scope ? found : undefined;
}

/** Subscribing needs a worker that has started. */
async function untilActive(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) throw new Error("The push worker didn't install.");
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (worker.state === "activated") resolve();
      if (worker.state === "redundant") {
        reject(new Error("The push worker didn't start."));
      }
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/**
 * Subscribes this browser to pushes signed with the key, and returns what the
 * app's server needs to send them. Call it straight from a click: it asks for
 * permission, which browsers only allow then. Rejects when that is refused,
 * and where Connect has no push worker: in development, or built without
 * offline support.
 */
export async function subscribeToPush(
  publicKey: string,
): Promise<PushSubscriptionJSON> {
  // First, before any other await: Safari forgets the click otherwise.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Permission to show notifications wasn't given.");
  }
  const scope = await scopeOf(publicKey);
  const registration = await navigator.serviceWorker
    .register(resolveUrlPathname("push-worker.js"), { scope })
    .catch((cause: unknown) => {
      throw new Error(
        "This Connect can't show push notifications: it runs without its push worker.",
        { cause },
      );
    });
  await untilActive(registration);
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  return subscription.toJSON();
}

/** This browser's subscription for the key, or null. Never asks anything. */
export async function currentPushSubscription(
  publicKey: string,
): Promise<PushSubscriptionJSON | null> {
  const registration = await registrationOf(publicKey);
  const subscription = await registration?.pushManager.getSubscription();
  return subscription?.toJSON() ?? null;
}

/** Ends this browser's subscription for the key; returns its endpoint. */
export async function unsubscribeFromPush(
  publicKey: string,
): Promise<string | null> {
  const registration = await registrationOf(publicKey);
  if (!registration) return null;
  const subscription = await registration.pushManager.getSubscription();
  await subscription?.unsubscribe();
  await registration.unregister();
  return subscription?.endpoint ?? null;
}

/**
 * Keeps a drive's icon on this device for its notifications, as a PNG:
 * Android shows no SVG there, and an icon is too big to send along. A push
 * then names the drive. Returns false when the icon can't be drawn, such as
 * another site's image without CORS; Connect's icon shows instead.
 */
export async function keepPushIcon(
  driveId: string,
  icon: string,
): Promise<boolean> {
  try {
    const cache = await caches.open(ICON_CACHE);
    const url = resolveUrlPathname(`push/icons/${encodeURIComponent(driveId)}`);
    const source = await shortHash(icon);
    const kept = await cache.match(url);
    if (kept?.headers.get(ICON_SOURCE_HEADER) === source) return true;

    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = icon;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = ICON_SIZE;
    const context = canvas.getContext("2d");
    if (!context) return false;
    context.drawImage(image, 0, 0, ICON_SIZE, ICON_SIZE);
    const png = canvas.toDataURL("image/png");
    await cache.put(
      url,
      new Response(png, { headers: { [ICON_SOURCE_HEADER]: source } }),
    );
    return true;
  } catch {
    return false;
  }
}
