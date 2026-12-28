import {
  bindPHStoreToWindow,
  browserNavigation,
  createPHStore,
  DocumentCache,
  extractNodeIdFromSlug,
  findDriveBySlug,
  PHStoreProvider,
  targetPathname,
  type IDocumentCacheReader,
} from "@powerhousedao/reactor-browser";
import { driveCreateDocument } from "@powerhousedao/shared/document-drive";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  type AnyRoute,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import {
  documentModelDocumentModelModule,
  type PHDocument,
} from "document-model";
import { createElement } from "react";
import { expect } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";

function named<D extends PHDocument>(document: D, name: string): D {
  document.header.name = name;
  return document;
}

function drive(slug: string, files: PHDocument[]) {
  const nodes = files.map(({ header }) => ({
    kind: "file" as const,
    id: header.id,
    name: header.name,
    documentType: header.documentType,
    parentFolder: null,
  }));
  const drive = driveCreateDocument({
    global: { name: slug, icon: null, nodes },
  });
  drive.header.slug = slug;
  return drive;
}

export async function checkLinks(route: AnyRoute) {
  const spring = named(ReadingList.utils.createDocument(), "Spring picks");
  const autumn = named(ReadingList.utils.createDocument(), "Autumn club");
  const winter = named(ReadingList.utils.createDocument(), "Winter books");
  const other = named(
    documentModelDocumentModelModule.utils.createDocument(),
    "Meeting notes",
  );
  const drives = [
    drive("north", [other, spring]),
    drive("south", [autumn, winter]),
  ];
  const documents = [other, spring, autumn, winter];
  const reader = {
    get: (id: string) =>
      Promise.resolve(documents.find((doc) => doc.header.id === id)),
    find: ({ type }: { type?: string }) =>
      Promise.resolve({
        results: documents.filter(
          (doc) => !type || doc.header.documentType === type,
        ),
        options: {},
      }),
    subscribe: () => () => {},
  } as IDocumentCacheReader;
  const documentCache = new DocumentCache(reader);
  const root = createRootRoute();
  const app = createRoute({ getParentRoute: () => root, id: "_app" });
  const page = route.update({
    getParentRoute: () => app,
    path: "/reading-lists",
  });
  const detail = createRoute({
    getParentRoute: () => app,
    path: "/d/$driveSlug/{-$nodeSlug}",
    component: () => {
      const { driveSlug, nodeSlug } = detail.useParams();
      const owner = findDriveBySlug(drives, driveSlug);
      const id = extractNodeIdFromSlug(nodeSlug) ?? nodeSlug;
      const file = owner?.state.global.nodes.find((node) => node.id === id);
      return createElement("output", { "data-testid": "opened" }, file?.id);
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([app.addChildren([page, detail])]),
    history: createMemoryHistory({ initialEntries: ["/reading-lists"] }),
  });
  const store = createPHStore({
    documentCache,
    drives,
    driveNodes: new Map(
      drives.map((drive) => {
        const nodes = drive.state.global.nodes;
        return [
          drive.header.id,
          {
            loaded: "all",
            nodes,
            byId: new Map(nodes.map((node) => [node.id, node])),
          },
        ];
      }),
    ),
    navigation: {
      ...browserNavigation,
      open: (target) => void router.navigate({ to: targetPathname(target) }),
    },
  });
  bindPHStoreToWindow(store);

  // In a real browser a plain anchor navigates after bubbling. Route it
  // through the same in-memory history unless the page handled the click.
  function followAnchor(event: MouseEvent) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const anchor = event.target.closest("a");
    if (!anchor) return;
    event.preventDefault();
    if (anchor.origin === location.origin)
      void router.navigate({ to: anchor.pathname });
  }

  const user = userEvent.setup();
  document.addEventListener("click", followAnchor);
  const ui = render(
    createElement(PHStoreProvider, {
      store,
      children: createElement(RouterProvider, { router }),
    }),
  );
  try {
    for (const { header } of [spring, autumn, winter]) {
      const link = await screen.findByRole("link", {
        name: new RegExp(header.name, "i"),
      });
      expect(ui.container.textContent).not.toContain(other.header.name);
      await user.click(link);
      await waitFor(() =>
        expect(screen.getByTestId("opened").textContent).toBe(header.id),
      );
      await act(() => router.navigate({ to: "/reading-lists" }));
    }
  } finally {
    document.removeEventListener("click", followAnchor);
    ui.unmount();
    documentCache.dispose();
  }
}
