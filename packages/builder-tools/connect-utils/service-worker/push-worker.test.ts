import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(
  new URL("./push-worker.js", import.meta.url),
  "utf-8",
);

type Handler = (event: unknown) => void;
type Shown = {
  body?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  silent?: boolean;
  renotify?: boolean;
  data?: { path?: string };
};

/** Runs the worker as the browser would, under Connect's base path. */
function startWorker(
  options: {
    base?: string;
    icons?: Record<string, string>;
    cacheFails?: boolean;
    windows?: { postMessage: unknown; focus: unknown }[];
  } = {},
) {
  const base = options.base ?? "/";
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn((_title: string, _options: Shown) =>
    Promise.resolve(),
  );
  const openWindow = vi.fn((_url: string) => Promise.resolve(null));
  const setAppBadge = vi.fn(() => Promise.resolve());
  const self = {
    location: new URL(`https://connect.example${base}push-worker.js`),
    registration: { showNotification },
    navigator: { setAppBadge },
    clients: {
      matchAll: vi.fn(() => Promise.resolve(options.windows ?? [])),
      openWindow,
    },
    skipWaiting: vi.fn(() => Promise.resolve()),
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
  };
  const caches = {
    open: (name: string) => {
      if (options.cacheFails) return Promise.reject(new Error("no storage"));
      expect(name).toBe("ph-push-icons");
      return Promise.resolve({
        match: (url: string) => {
          const png = options.icons?.[url];
          return Promise.resolve(png ? new Response(png) : undefined);
        },
      });
    },
  };
  runInNewContext(SOURCE, { self, caches, URL });
  const fire = async (type: string, event: object) => {
    const waits: Promise<unknown>[] = [];
    handlers[type]({
      ...event,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
  };
  return {
    showNotification,
    openWindow,
    setAppBadge,
    push: (data: unknown) =>
      fire("push", {
        data: {
          json: () => (typeof data === "string" ? JSON.parse(data) : data),
        },
      }),
    click: async (path: unknown) => {
      const close = vi.fn();
      await fire("notificationclick", {
        notification: { close, data: { path } },
      });
      expect(close).toHaveBeenCalled();
    },
  };
}

describe("a push", () => {
  it("shows its title, text and tag, and puts a dot on the app icon", async () => {
    const worker = startWorker();
    await worker.push({
      title: "Frank in #general",
      body: "Hi @you",
      tag: "c1",
      path: "/d/chat?channel=c1",
    });
    const [title, options] = worker.showNotification.mock.calls[0];
    expect(title).toBe("Frank in #general");
    expect(options).toMatchObject({
      body: "Hi @you",
      tag: "c1",
      silent: false,
    });
    expect(options.data?.path).toBe("/d/chat?channel=c1");
    expect(worker.setAppBadge).toHaveBeenCalledWith();
  });

  it("makes a sound again for a replaced notification, unless it is silent", async () => {
    const worker = startWorker();
    await worker.push({ title: "a", tag: "c1" });
    await worker.push({ title: "b", tag: "c1", silent: true });
    // Browsers refuse renotify without a tag.
    await worker.push({ title: "c" });
    const options = worker.showNotification.mock.calls.map((call) => call[1]);
    expect(options.map((o) => o.renotify)).toEqual([true, false, false]);
    expect(options[1].silent).toBe(true);
  });

  it("still shows a notification when it can't be read", async () => {
    const worker = startWorker();
    await worker.push("not json");
    expect(worker.showNotification.mock.calls[0][0]).toBe("New message");
    await worker.push(null);
    expect(worker.showNotification).toHaveBeenCalledTimes(2);
  });

  it("shows the drive's kept icon, else Connect's, and Connect's small mark", async () => {
    const worker = startWorker({
      base: "/connect/",
      icons: { "/connect/push/icons/a%2Fb": "data:image/png;base64,AA" },
    });
    await worker.push({ title: "a", icon: "a/b" });
    await worker.push({ title: "b", icon: "other" });
    await worker.push({ title: "c" });
    const options = worker.showNotification.mock.calls.map((call) => call[1]);
    const connects = "https://connect.example/connect/pwa-192x192.png";
    expect(options.map((o) => o.icon)).toEqual([
      "data:image/png;base64,AA",
      connects,
      connects,
    ]);
    expect(options[0].badge).toBe(
      "https://connect.example/connect/push-badge.png",
    );
  });

  it("shows Connect's icon when the kept ones can't be read", async () => {
    const worker = startWorker({ cacheFails: true });
    await worker.push({ title: "a", icon: "d1" });
    expect(worker.showNotification.mock.calls[0][1].icon).toBe(
      "https://connect.example/pwa-192x192.png",
    );
  });
});

describe("a click on the notification", () => {
  it("opens the page it is about, under Connect's base path", async () => {
    const worker = startWorker({ base: "/connect/" });
    await worker.click("/connect/d/chat?channel=c1");
    expect(worker.openWindow).toHaveBeenCalledWith(
      "https://connect.example/connect/d/chat?channel=c1",
    );
  });

  it("goes there in an open window instead of opening another", async () => {
    const open = {
      postMessage: vi.fn(),
      focus: vi.fn(() => Promise.resolve()),
    };
    const worker = startWorker({ windows: [open] });
    await worker.click("/d/chat");
    expect(open.postMessage).toHaveBeenCalledWith({
      type: "PH_OPEN_PATH",
      url: "https://connect.example/d/chat",
    });
    expect(open.focus).toHaveBeenCalled();
    expect(worker.openWindow).not.toHaveBeenCalled();
  });

  it.each([
    "https://evil.example/x",
    "//evil.example/x",
    "javascript:alert(1)",
    "/other",
    "/connect/../other",
    "http://[",
    undefined,
  ])("opens Connect's home page for %s", async (path) => {
    const worker = startWorker({ base: "/connect/" });
    await worker.click(path);
    expect(worker.openWindow).toHaveBeenCalledWith(
      "https://connect.example/connect/",
    );
  });
});
