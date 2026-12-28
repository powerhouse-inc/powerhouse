import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  bindConnectRouter,
  createConnectRouter,
  type ConnectRouterOptions,
} from "@powerhousedao/connect-core/router";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import {
  bindPHStoreToWindow,
  createDriveArrivals,
  PHStoreProvider,
} from "@powerhousedao/reactor-browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { createElement as h } from "react";

export async function openConnect(
  path: string,
  options: Omit<ConnectRouterOptions, "routeTree"> &
    Partial<Pick<ConnectRouterOptions, "routeTree">>,
) {
  const { store } = options;
  primeRuntimeConfig({
    connect: { app: { basePath: options.basepath ?? "/" } },
  } as Parameters<typeof primeRuntimeConfig>[0]);
  bindPHStoreToWindow(store);
  // An installed partner or a named host supplies its own route tree. A
  // literal import makes Vite resolve the default host even in those apps.
  const routeTree =
    options.routeTree ??
    (await import(pathToFileURL(resolve(".ph/connect-routes.gen.ts")).href))
      .routeTree;
  const history = createMemoryHistory({ initialEntries: [path] });
  const bundle = createConnectRouter({
    arrivals: createDriveArrivals(store),
    routeTree,
    history,
    ...options,
  });
  const unbind = bindConnectRouter(bundle, store);
  const { router } = bundle;
  const ui = await act(() =>
    Promise.resolve(
      render(
        h(PHStoreProvider, { store, children: h(RouterProvider, { router }) }),
      ),
    ),
  );
  return {
    router,
    history,
    user: userEvent.setup(),
    close() {
      ui.unmount();
      unbind();
      history.destroy();
    },
  };
}
