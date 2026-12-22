import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  currentPushSubscription,
  keepPushIcon,
  pushSupport,
  subscribeToPush,
  unsubscribeFromPush,
} from "../src/push/index.js";

const KEY_A = "BAAB";
const KEY_B = "BBBC";
const ORIGIN = "https://connect.example";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140";

type FakeSubscription = {
  endpoint: string;
  toJSON: () => { endpoint: string };
  unsubscribe: () => Promise<boolean>;
};

/** A browser's service workers: registrations by scope, one push key each. */
function fakeWorkers(controlled: boolean) {
  const registrations = new Map<string, ReturnType<typeof registration>>();
  let count = 0;
  function registration(scope: string) {
    let subscription: FakeSubscription | null = null;
    return {
      scope,
      active: {},
      unregister: vi.fn(() => Promise.resolve(registrations.delete(scope))),
      pushManager: {
        getSubscription: () => Promise.resolve(subscription),
        subscribe: vi.fn((_options: { applicationServerKey: Uint8Array }) => {
          const endpoint = `https://push.example/${++count}`;
          subscription = {
            endpoint,
            toJSON: () => ({ endpoint }),
            unsubscribe: () => {
              subscription = null;
              return Promise.resolve(true);
            },
          };
          return Promise.resolve(subscription);
        }),
      },
    };
  }
  const main = registration(`${ORIGIN}/`);
  if (controlled) registrations.set(main.scope, main);
  return {
    registrations,
    container: {
      controller: controlled ? {} : null,
      register: vi.fn((_script: string, options: { scope: string }) => {
        const scope = new URL(options.scope, ORIGIN).href;
        const known = registrations.get(scope) ?? registration(scope);
        registrations.set(scope, known);
        return Promise.resolve(known);
      }),
      // As browsers do, falls back to the registration whose scope covers it.
      getRegistration: (url: string) => {
        const href = new URL(url, ORIGIN).href;
        const covering = [...registrations.values()]
          .filter((r) => href.startsWith(r.scope))
          .sort((a, b) => b.scope.length - a.scope.length);
        return Promise.resolve(covering[0]);
      },
    },
  };
}

function browser(
  options: {
    permission?: NotificationPermission;
    answer?: NotificationPermission;
    controlled?: boolean;
    userAgent?: string;
    standalone?: boolean;
    notifications?: boolean;
    basePath?: string;
  } = {},
) {
  const workers = fakeWorkers(options.controlled ?? true);
  const requestPermission = vi.fn(() =>
    Promise.resolve(options.answer ?? "granted"),
  );
  const standalone = options.standalone ?? false;
  const window = {
    location: { origin: ORIGIN },
    matchMedia: () => ({ matches: standalone }),
    ph: { basePath: options.basePath ?? "/" },
  } as Record<string, unknown>;
  if (options.notifications ?? true) {
    const Notification = {
      permission: options.permission ?? "default",
      requestPermission,
    };
    window.Notification = Notification;
    window.PushManager = function PushManager() {};
    vi.stubGlobal("Notification", Notification);
  }
  vi.stubGlobal("window", window);
  vi.stubGlobal("navigator", {
    userAgent: options.userAgent ?? DESKTOP,
    platform: "",
    maxTouchPoints: 0,
    serviceWorker: workers.container,
  });
  return { ...workers, requestPermission };
}

afterEach(() => vi.unstubAllGlobals());

describe("pushSupport", () => {
  it("is ready, also before Connect's offline worker has started", () => {
    browser();
    expect(pushSupport()).toBe("ready");
    vi.unstubAllGlobals();
    // The first visit, or after a forced reload.
    browser({ controlled: false });
    expect(pushSupport()).toBe("ready");
  });

  it("asks iPhones and iPads to install Connect first", () => {
    browser({ userAgent: IPHONE, notifications: false });
    expect(pushSupport()).toBe("install-first");
    vi.unstubAllGlobals();
    browser({ userAgent: IPHONE, standalone: true });
    expect(pushSupport()).toBe("ready");
  });

  it("says when the person blocked notifications", () => {
    browser({ permission: "denied" });
    expect(pushSupport()).toBe("denied");
  });

  it("is unsupported without push", () => {
    browser({ notifications: false });
    expect(pushSupport()).toBe("unsupported");
  });

  it("is unsupported outside a browser", () => {
    vi.stubGlobal("window", undefined);
    expect(pushSupport()).toBe("unsupported");
  });
});

describe("subscribing", () => {
  it("gives each key a registration of its own, under Connect's base path", async () => {
    const { container, registrations } = browser({ basePath: "/connect/" });
    const a = await subscribeToPush(KEY_A);
    const b = await subscribeToPush(KEY_B);
    expect(a.endpoint).not.toBe(b.endpoint);
    const scopes = [...registrations.keys()].filter((s) =>
      s.includes("/push/"),
    );
    expect(scopes).toHaveLength(2);
    for (const scope of scopes)
      expect(scope).toMatch(
        /^https:\/\/connect\.example\/connect\/push\/[0-9a-f]{16}\/$/,
      );
    expect(container.register.mock.calls[0][0]).toBe("/connect/push-worker.js");
  });

  it("passes the key as bytes, and keeps the subscription it has", async () => {
    const { registrations } = browser();
    const first = await subscribeToPush(KEY_A);
    const again = await subscribeToPush(KEY_A);
    expect(again.endpoint).toBe(first.endpoint);
    const own = [...registrations.values()].find((r) =>
      r.scope.includes("/push/"),
    );
    expect(own?.pushManager.subscribe).toHaveBeenCalledTimes(1);
    const options = own?.pushManager.subscribe.mock.calls[0][0];
    expect([...(options?.applicationServerKey ?? [])]).toEqual([4, 0, 1]);
  });

  it("registers nothing when the person says no", async () => {
    const { container } = browser({ answer: "denied" });
    await expect(subscribeToPush(KEY_A)).rejects.toThrow(/permission/i);
    expect(container.register).not.toHaveBeenCalled();
  });

  it("says so when this Connect has no push worker", async () => {
    // Development, or a deployment with offline support off.
    const { container } = browser();
    container.register.mockRejectedValueOnce(new TypeError("bad MIME type"));
    await expect(subscribeToPush(KEY_A)).rejects.toThrow(
      /This Connect can't show push notifications/,
    );
  });

  it("asks for permission before anything else, while the click still counts", async () => {
    const { requestPermission } = browser();
    const done = subscribeToPush(KEY_A);
    expect(requestPermission).toHaveBeenCalled();
    await done;
  });
});

describe("the current subscription", () => {
  it("is none before subscribing, not the main worker's", async () => {
    browser();
    expect(await currentPushSubscription(KEY_A)).toBeNull();
    const { endpoint } = await subscribeToPush(KEY_A);
    expect((await currentPushSubscription(KEY_A))?.endpoint).toBe(endpoint);
    expect(await currentPushSubscription(KEY_B)).toBeNull();
  });

  it("ends for one key and stays for the other", async () => {
    const { registrations } = browser();
    const { endpoint } = await subscribeToPush(KEY_A);
    await subscribeToPush(KEY_B);
    expect(await unsubscribeFromPush(KEY_A)).toBe(endpoint);
    expect(await unsubscribeFromPush(KEY_A)).toBeNull();
    expect(await currentPushSubscription(KEY_B)).not.toBeNull();
    expect(registrations.has(`${ORIGIN}/`)).toBe(true);
  });
});

describe("keepPushIcon", () => {
  const store = new Map<string, Response>();
  let drawn: number;
  let broken: boolean;
  beforeEach(() => {
    store.clear();
    drawn = 0;
    broken = false;
    browser({ basePath: "/connect/" });
    vi.stubGlobal("caches", {
      open: (name: string) => {
        expect(name).toBe("ph-push-icons");
        return Promise.resolve({
          match: (url: string) => Promise.resolve(store.get(url)?.clone()),
          put: (url: string, response: Response) => {
            store.set(url, response);
            return Promise.resolve();
          },
        });
      },
    });
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        crossOrigin = "";
        decode = () =>
          broken ? Promise.reject(new Error("bad image")) : Promise.resolve();
      },
    );
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ({ drawImage: () => drawn++ }),
        toDataURL: () => "data:image/png;base64,AA",
      }),
    });
  });

  it("keeps the icon as a PNG where the push worker looks", async () => {
    expect(await keepPushIcon("a/b", "data:image/svg+xml,x")).toBe(true);
    const kept = store.get("/connect/push/icons/a%2Fb");
    expect(await kept?.text()).toBe("data:image/png;base64,AA");
  });

  it("draws again only when the icon changed", async () => {
    await keepPushIcon("d1", "one");
    await keepPushIcon("d1", "one");
    expect(drawn).toBe(1);
    await keepPushIcon("d1", "two");
    expect(drawn).toBe(2);
  });

  it("reports an icon it can't draw instead of failing", async () => {
    broken = true;
    expect(await keepPushIcon("d1", "x")).toBe(false);
    expect(store.size).toBe(0);
  });
});
