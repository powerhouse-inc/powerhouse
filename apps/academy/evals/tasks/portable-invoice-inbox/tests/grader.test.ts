// @vitest-environment happy-dom
import {
  connectRoutes,
  disposeConnectAppRouter,
  getConnectAppRouter,
  registerPackageRoutes,
} from "@powerhousedao/connect-core/router";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import {
  bindPHStoreToWindow,
  createPHStore,
  PHStoreProvider,
} from "@powerhousedao/reactor-browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { createElement as h } from "react";
import { expect, it } from "vitest";
import { installInPartner } from "./grader-kit/client-package.js";

// Exercise the local archive path, including the same manifest gate and
// register/unregister API as Connect's package manager, without a registry.
it("installs and removes the inbox and settings while preserving the partner's own home", async () => {
  const partner = installInPartner();
  primeRuntimeConfig({ connect: { app: { basePath: "/" } } });
  const tree = new URL(
    "node_modules/@powerhousedao/connect-core/dist/route-tree.js",
    "file://" + partner.root + "/",
  );
  const { routeTree } = await import(tree.href);
  connectRoutes(routeTree).homeRoute.update({
    component: () => h("h1", {}, "Partner orders"),
  });
  const store = createPHStore({ drives: [] });
  bindPHStoreToWindow(store);
  const history = createMemoryHistory({ initialEntries: ["/"] });
  const { router } = getConnectAppRouter(store, () => ({ history, routeTree }));
  const ui = await act(() =>
    Promise.resolve(
      render(h(PHStoreProvider, { store }, h(RouterProvider, { router }))),
    ),
  );
  const user = userEvent.setup();
  const go = (to: string) =>
    act(async () => {
      await router.navigate({ to });
    });
  const home = () => screen.findByRole("heading", { name: "Partner orders" });
  const inbox = () => screen.findByRole("heading", { name: "Invoice Inbox" });
  const link = () => screen.queryByRole("link", { name: "Inbox" });
  const notificationTab = async () =>
    within(
      await screen.findByRole("navigation", { name: "Settings" }),
    ).queryByRole("link", { name: "Invoice notifications" });
  let remove: (() => void) | undefined;
  try {
    await home();
    expect(link()).toBeNull();
    await go("/invoices");
    await screen.findByRole("heading", { name: "Page not found" });
    await go("/");

    expect(
      partner.manifest.connectRoutes,
      "the published manifest offers no routes",
    ).toBe(true);
    const { connectRoutes: offered } = await import(
      partner.exported("/connect-routes")
    );
    remove = await act(() => Promise.resolve(registerPackageRoutes(offered)));
    await home();
    await user.click(await screen.findByRole("link", { name: "Inbox" }));
    await inbox();
    expect(history.location.pathname).toBe("/invoices");
    await user.click(screen.getByRole("button", { name: "INV-244" }));
    expect(screen.getByLabelText("Amount due").textContent).toBe("$460.00");
    await go("/");
    await home();
    await go("/invoices");
    await inbox();

    await user.click(screen.getByRole("link", { name: "Settings" }));
    await user.click((await notificationTab())!);
    const email = await screen.findByRole("checkbox", {
      name: "Email me when an invoice arrives",
    });
    expect(history.location.pathname).toBe("/settings/invoices");
    await user.click(email);
    expect(email).toHaveProperty("checked", true);

    await act(() => Promise.resolve(remove!()));
    remove = undefined;
    await home();
    await waitFor(() => expect(link()).toBeNull());
    await go("/settings/appearance");
    expect(await notificationTab()).toBeNull();
    for (const url of ["/invoices", "/settings/invoices"]) {
      await go(url);
      await screen.findByRole("heading", { name: "Page not found" });
      expect(history.location.pathname).toBe(url);
      expect(
        screen.queryByRole("checkbox", {
          name: "Email me when an invoice arrives",
        }),
      ).toBeNull();
    }
    await go("/");
    await home();
  } finally {
    ui.unmount();
    remove?.();
    disposeConnectAppRouter();
    history.destroy();
  }
}, 300_000);
