// @vitest-environment happy-dom

import type * as RouteTreeModule from "@powerhousedao/connect/route-tree";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import type { PHStore } from "@powerhousedao/reactor-browser";
import { DEFAULT_CONNECT_CONFIG } from "@powerhousedao/shared/connect";
import type { AnyRoute } from "@tanstack/react-router";
import { setRouteComponents } from "../../../test/route-components.js";
import {
  addPHEventHandlers,
  bindPHStoreToWindow,
  createPHStore,
  PHStoreProvider,
  useLinkProps,
} from "@powerhousedao/reactor-browser";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  createMemoryHistory,
  createRoute,
  HeadContent,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  addConnectRoutes,
  bindConnectRouter,
  connectRoutes,
  createConnectRouter,
  useForgetSettingsOpenedFrom,
} from "@powerhousedao/connect-core/router";
import {
  applyConnectPluginUi,
  mergeConnectPluginUi,
} from "@powerhousedao/connect-core/plugins";
import type { ComponentType } from "react";
import type * as GenericUiModule from "../ui.js";
import { SettingsPage } from "./settings-page.js";

/**
 * A wait for a settings tab to render. Each tab's route loads lazily, which
 * on a busy Windows runner takes longer than vi.waitFor's and findBy's
 * default second (the Access Tokens test timed out there on 9 December).
 */
const ROUTE_LOAD = { timeout: 5_000 };
function waitForRoute<T>(check: () => T) {
  return vi.waitFor(check, ROUTE_LOAD);
}

let store: PHStore;
let unbind: (() => void) | undefined;
let routeTree: typeof RouteTreeModule.routeTree;

// Each mount picks the views of the generic plugin's tab routes; a tab without one is hidden.
let tabViews: Record<string, ComponentType> = {};
const CONNECT_TABS = [
  "account",
  "diagnostics",
  "ai-assistant",
  "package-manager",
  // Core's route, which the generic plugin fills with its own view.
  "appearance",
  "drives",
  "storage",
  "about",
];

function stubConnectTabs(genericUi: typeof GenericUiModule.default) {
  // The generic plugin's tabs, with core's hidden, as the app applies them.
  applyConnectPluginUi(routeTree, mergeConnectPluginUi([genericUi]));
  const { settingsRoute } = connectRoutes(routeTree);
  for (const route of settingsRoute.children as unknown as AnyRoute[]) {
    const path = ((route.options as { path?: string }).path ?? "").replace(
      /^\//,
      "",
    );
    if (!CONNECT_TABS.includes(path)) continue;
    const options = route.options as unknown as {
      component?: unknown;
      staticData: { settings: { enabled?: () => boolean } };
    };
    options.staticData.settings.enabled = () => path in tabViews;
    options.component = () => {
      const View = tabViews[path];
      return View ? <View /> : null;
    };
  }
  addConnectRoutes([
    // A project's tab, added under the settings layout as its route folder would.
    createRoute({
      getParentRoute: () => settingsRoute,
      path: "reports",
      staticData: { settings: { label: "Reports", order: 50 } },
      component: () => <p data-testid="tab">reports</p>,
    }),
  ]);
}

beforeAll(async () => {
  primeRuntimeConfig({ connect: DEFAULT_CONNECT_CONFIG } as never);
  // Connect's route views read the config, and a build-time define, as they evaluate.
  vi.stubGlobal("PH_CONNECT_SENTRY_RELEASE", "test");
  ({ routeTree } = await import("@powerhousedao/connect/route-tree"));
  stubConnectTabs((await import("../ui.js")).default);
  store = createPHStore();
  bindPHStoreToWindow(store);
  addPHEventHandlers();
});

beforeEach(() => {
  store.drives = [];
  store.selectedDriveId = undefined;
  store.selectedNodeId = undefined;
});

afterEach(() => {
  cleanup();
  unbind?.();
  unbind = undefined;
  restore?.();
  restore = undefined;
});

let restore: (() => void) | undefined;

const tab = (name: string) => () => <p data-testid="tab">{name}</p>;

function SettingsLink() {
  const link = useLinkProps({ settings: true });
  return (
    <a data-testid="settings-link" {...link}>
      Settings
    </a>
  );
}

function Root() {
  return (
    <>
      <HeadContent />
      <SettingsLink />
      <Outlet />
    </>
  );
}

function mount(
  path: string,
  views: Record<string, ComponentType> = {
    "package-manager": tab("packages"),
    account: tab("account"),
    appearance: tab("appearance"),
    drives: tab("drives"),
    about: tab("about"),
  },
) {
  tabViews = views;
  const home = () => <p data-testid="home">home</p>;
  restore = setRouteComponents(routeTree, {
    root: Root,
    layout: Outlet,
    home,
    drive: home,
    node: () => null,
    settings: SettingsPage,
  });
  const history = createMemoryHistory({ initialEntries: [path] });
  const connectRouter = createConnectRouter({
    routeTree,
    store,
    history,
  });
  unbind = bindConnectRouter(connectRouter, store);
  render(
    <PHStoreProvider store={store}>
      <RouterProvider router={connectRouter.router} />
    </PHStoreProvider>,
  );
  return { ...connectRouter, history };
}

function click(element: Element, init?: MouseEventInit) {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...init,
      }),
    );
  });
}

const shownTab = () => screen.getByTestId("tab").textContent;
const tabLink = (name: string) => screen.getByRole("link", { name });

describe("Connect settings page", () => {
  it("redirects bare /settings to the first tab, in place", async () => {
    const { history } = mount("/settings");
    await waitForRoute(() => expect(shownTab()).toBe("account"));
    expect(history.location.pathname).toBe("/settings/account");
    expect(history.length).toBe(1);
  });

  it("lists the tabs by order, a project's among them, and hides a missing one", async () => {
    mount("/settings/about");
    await waitForRoute(() => expect(shownTab()).toBe("about"));
    const nav = screen.getByRole("navigation", { name: "Settings" });
    const labels = Array.from(nav.querySelectorAll("a")).map(
      (a) => a.textContent,
    );
    // No ai-assistant component from the shell, so no AI tab.
    expect(labels).toEqual([
      "Account",
      "Appearance",
      "Drives",
      "Packages",
      "Reports",
      "About",
    ]);
    expect(tabLink("Reports").getAttribute("href")).toBe("/settings/reports");
  });

  it("lists a tab under its group, and a project's own under Workspace", async () => {
    mount("/settings/about");
    await waitForRoute(() => expect(shownTab()).toBe("about"));
    const groups = screen
      .getAllByRole("group")
      .map((group) => [
        group.getAttribute("aria-label"),
        Array.from(group.querySelectorAll("a")).map((a) => a.textContent),
      ]);
    expect(groups).toEqual([
      ["You", ["Account", "Appearance"]],
      ["Workspace", ["Drives", "Packages", "Reports"]],
      ["Developer", ["About"]],
    ]);
  });

  it("lists the ai assistant when the shell provides it, and redirects from it when not", async () => {
    const { history } = mount("/settings/ai-assistant");
    await waitForRoute(() => expect(shownTab()).toBe("account"));
    expect(history.location.pathname).toBe("/settings/account");
    cleanup();
    unbind?.();

    mount("/settings/ai-assistant", {
      "ai-assistant": tab("ai"),
      about: tab("about"),
    });
    await waitForRoute(() => expect(shownTab()).toBe("ai"));
    expect(tabLink("AI Assistant").getAttribute("aria-current")).toBe("page");
  });

  it("sends old Danger Zone links to Drives", async () => {
    const { history } = mount("/settings/danger-zone");
    await waitForRoute(() => expect(shownTab()).toBe("drives"));
    expect(history.location.pathname).toBe("/settings/drives");
  });

  it("opens on a phone as the list of tabs, with a way back to it", async () => {
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(max-width: 767px)",
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    try {
      const { history } = mount("/");
      await waitForRoute(() => expect(screen.getByTestId("home")).toBeTruthy());
      click(screen.getByTestId("settings-link"));
      await waitForRoute(() => expect(tabLink("Drives")).toBeTruthy());
      expect(history.location.pathname).toBe("/settings");
      expect(screen.queryByTestId("tab")).toBeNull();

      click(tabLink("Drives"));
      await waitForRoute(() => expect(shownTab()).toBe("drives"));
      click(tabLink("All settings"));
      await waitForRoute(() =>
        expect(history.location.pathname).toBe("/settings"),
      );
    } finally {
      matchMedia.mockRestore();
    }
  });

  it("switches tabs through links that mark the current one", async () => {
    const { history } = mount("/settings/package-manager");
    await waitForRoute(() => expect(shownTab()).toBe("packages"));
    expect(tabLink("Packages").getAttribute("aria-current")).toBe("page");
    expect(tabLink("About").getAttribute("aria-current")).toBeNull();

    click(tabLink("About"));
    await waitForRoute(() => expect(shownTab()).toBe("about"));
    expect(history.location.pathname).toBe("/settings/about");
    expect(tabLink("About").getAttribute("aria-current")).toBe("page");
    expect(tabLink("Packages").getAttribute("aria-current")).toBeNull();

    click(tabLink("Reports"));
    await waitForRoute(() => expect(shownTab()).toBe("reports"));
  });

  it("titles each tab", async () => {
    mount("/settings/package-manager");
    await waitForRoute(() =>
      expect(document.title).toBe("Settings · Packages · Connect"),
    );
    click(tabLink("Drives"));
    await waitForRoute(() =>
      expect(document.title).toBe("Settings · Drives · Connect"),
    );
    click(tabLink("Reports"));
    await waitForRoute(() =>
      expect(document.title).toBe("Settings · Reports · Connect"),
    );
  });

  it("closes back to where it was opened, past its tab switches", async () => {
    const { history } = mount("/?theme=dark");
    await waitForRoute(() => expect(screen.getByTestId("home")).toBeTruthy());
    const link = screen.getByTestId("settings-link");
    expect(link.getAttribute("href")).toBe("/settings/account?theme=dark");
    expect(link.getAttribute("aria-current")).toBeNull();

    click(link);
    await waitForRoute(() => expect(shownTab()).toBe("account"));
    expect(
      screen.getByTestId("settings-link").getAttribute("aria-current"),
    ).toBe("page");
    click(tabLink("About"));
    click(tabLink("Drives"));
    await waitForRoute(() => expect(shownTab()).toBe("drives"));
    // Already on settings: the sidebar link keeps the open tab.
    click(screen.getByTestId("settings-link"));
    expect(history.location.pathname).toBe("/settings/drives");

    click(screen.getByRole("button", { name: "Close" }));
    await waitForRoute(() => expect(screen.getByTestId("home")).toBeTruthy());
    expect(history.location.pathname).toBe("/");
    expect(history.location.search).toBe("?theme=dark");
    expect(history.location.state.__TSR_index).toBe(0);
  });

  it("closes to home, not to a drive removed in settings", async () => {
    const drive = driveDocumentModelModule.utils.createDocument();
    drive.header.slug = "doomed";
    drive.header.name = "Doomed";
    store.drives = [drive];
    function DeletingTab() {
      const forgetOpenedFrom = useForgetSettingsOpenedFrom();
      const onDelete = () => {
        store.drives = [];
        void forgetOpenedFrom();
      };
      return (
        <button type="button" onClick={onDelete}>
          Delete
        </button>
      );
    }
    const { history } = mount("/d/doomed", {
      "package-manager": tab("packages"),
      drives: DeletingTab,
    });
    await waitForRoute(() => expect(screen.getByTestId("home")).toBeTruthy());
    click(screen.getByTestId("settings-link"));
    click(await screen.findByRole("link", { name: "Drives" }, ROUTE_LOAD));
    click(await screen.findByRole("button", { name: "Delete" }, ROUTE_LOAD));
    await waitForRoute(() =>
      expect(
        Reflect.get(history.location.state, "phOpenedFrom"),
      ).toBeUndefined(),
    );

    click(screen.getByRole("button", { name: "Close" }));
    await waitForRoute(() => expect(history.location.pathname).toBe("/"));
  });

  it("closes a deep-linked settings page to home", async () => {
    const { history } = mount("/settings/about");
    await waitForRoute(() => expect(shownTab()).toBe("about"));
    click(screen.getByRole("button", { name: "Close" }));
    await waitForRoute(() => expect(screen.getByTestId("home")).toBeTruthy());
    expect(history.location.pathname).toBe("/");
  });

  it("lists Access Tokens once a switchboard is found to issue them, without a reload", async () => {
    mount("/settings/about");
    await waitForRoute(() => expect(shownTab()).toBe("about"));
    expect(screen.queryByRole("link", { name: "Access Tokens" })).toBeNull();
    const service = {
      hosts: [
        {
          base: "http://sb.test",
          issuer: "http://sb.test",
          graphqlUrl: "http://sb.test/graphql",
        },
      ],
      approval: () => "browser" as const,
      signer: () => "Anonymous 0x1a2b…9f3c, this browser's pseudonym",
      list: vi.fn(() => Promise.resolve([])),
      withdraw: vi.fn(),
      start: vi.fn(),
      approve: vi.fn(),
      collect: vi.fn(),
      cancel: vi.fn(),
    };
    try {
      act(() => {
        store.accessTokens = service;
      });
      const nav = screen.getByRole("navigation", { name: "Settings" });
      await waitForRoute(() =>
        expect(
          Array.from(nav.querySelectorAll("a")).map((a) => a.textContent),
        ).toEqual([
          "Account",
          "Appearance",
          "Drives",
          "Packages",
          "Access Tokens",
          "Reports",
          "About",
        ]),
      );
      click(tabLink("Access Tokens"));
      await waitForRoute(() =>
        expect(
          screen.getByText(/No access tokens on this switchboard yet/),
        ).toBeTruthy(),
      );
      expect(service.list).toHaveBeenCalledWith(service.hosts[0]);
    } finally {
      act(() => {
        store.accessTokens = undefined;
      });
    }
  });
});
