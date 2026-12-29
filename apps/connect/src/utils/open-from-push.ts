/**
 * Opens the page a clicked notification is about. The push worker's scope
 * doesn't cover Connect's pages, so it can't navigate them and asks instead
 * (see builder-tools' push-worker.js). `navigate` gets a path with its base.
 */
export function initOpenFromPush(navigate: (href: string) => void): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const workers = navigator.serviceWorker;
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; url?: unknown } | null;
    if (data?.type !== "PH_OPEN_PATH" || typeof data.url !== "string") return;
    if (!URL.canParse(data.url)) return;
    const url = new URL(data.url);
    if (url.origin !== window.location.origin) return;
    navigate(url.pathname + url.search + url.hash);
  };
  workers.addEventListener("message", onMessage);
  return () => workers.removeEventListener("message", onMessage);
}
