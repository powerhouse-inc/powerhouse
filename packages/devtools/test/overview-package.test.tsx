// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectPackageManifest } from "../src/api.js";
import { REGISTRY } from "../src/registry.js";
import {
  INVOICE_EDITOR,
  MANIFEST,
  projectServer,
  renderDevtools,
  serveProject,
  snapshot,
  type ProjectServer,
} from "./project.fixture.js";
import { stackInfo } from "./stack.fixture.js";
import { clearStorage } from "./storage.fixture.js";

let server: ProjectServer;

beforeEach(() => {
  clearStorage();
  server = projectServer({ info: stackInfo() });
  serveProject(server);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const withManifest = (manifest: ProjectPackageManifest) => {
  server.snapshot = snapshot({ manifest });
};

const value = (field: string) => screen.getByTestId(`ph-info-${field}`);
/** The value as it reads, without its warning marks. */
const shown = (field: string) => {
  const copy = value(field).cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll("[data-testid=ph-info-warning]")
    .forEach((mark) => mark.remove());
  return copy.textContent;
};
const warnings = (field: string) =>
  within(value(field))
    .queryAllByTestId("ph-info-warning")
    .map((mark) => mark.title);
const projectSection = () =>
  screen.getByText("Project", { selector: "h3" }).closest("section")!;

async function renderOverview() {
  renderDevtools("overview", undefined, undefined, REGISTRY);
  await waitFor(() =>
    expect(screen.getByTestId("ph-info-description").textContent).not.toBe(""),
  );
}

describe("Overview › Project", () => {
  it("shows the package's manifest fields and license", async () => {
    await renderOverview();

    expect(value("project").textContent).toBe("test-package");
    expect(value("description").textContent).toBe("Invoices and customers.");
    expect(value("category").textContent).toBe("Finance");
    expect(value("publisher").textContent).toBe("Acme · acme.dev");
    expect(value("publisher").querySelector("a")?.getAttribute("href")).toBe(
      "https://acme.dev",
    );
    expect(value("license").textContent).toBe("MIT");
    expect(screen.queryAllByTestId("ph-info-warning")).toEqual([]);
    expect(screen.queryByTestId("ph-project-manifest")).toBeNull();
    expect(within(projectSection()).queryByTestId("ph-open-file")).toBeNull();
  });

  it("warns about each field Connect shows without", async () => {
    withManifest({
      ...MANIFEST,
      description: null,
      category: null,
      publisher: { name: null, url: null },
    });
    await renderOverview();

    expect(shown("description")).toBe("—");
    expect(warnings("description")).toEqual([
      "No description. Connect shows the package without one.",
    ]);
    expect(warnings("category")).toEqual([
      "No category. Connect shows the package without one.",
    ]);
    expect(warnings("publisher")).toEqual([
      "No publisher. Connect's drive app picker credits the apps to the package name instead.",
    ]);
    expect(projectSection().querySelector("header")?.textContent).toContain(
      "3 warnings",
    );
  });

  it("warns when the manifest names another package than package.json", async () => {
    withManifest({ ...MANIFEST, name: "old-name" });
    await renderOverview();

    expect(warnings("project")).toEqual([
      "powerhouse.manifest.json names the package old-name. ph build refuses to build until it matches package.json.",
    ]);
  });

  it("warns when the manifest has no name", async () => {
    withManifest({ ...MANIFEST, name: null });
    await renderOverview();

    expect(warnings("project")).toEqual([
      "powerhouse.manifest.json has no name. ph build refuses to build until it matches package.json.",
    ]);
  });

  it("shows a publisher that has only an address", async () => {
    withManifest({
      ...MANIFEST,
      publisher: { name: null, url: "https://acme.dev" },
    });
    await renderOverview();

    expect(shown("publisher")).toBe("acme.dev");
    expect(warnings("publisher")).toHaveLength(1);
  });

  it("does not link an address without a host", async () => {
    withManifest({
      ...MANIFEST,
      publisher: { name: "Acme", url: "https://" },
    });
    await renderOverview();

    expect(value("publisher").querySelector("a")).toBeNull();
    expect(value("publisher").textContent).toBe("Acme · https://");
  });

  it("cuts a long description until asked for all of it", async () => {
    const description = `${"word ".repeat(100)}end`;
    withManifest({ ...MANIFEST, description });
    await renderOverview();

    const more = within(value("description")).getByTestId("ph-info-more");
    expect(more.textContent).toBe("Show all");
    expect(value("description").textContent).not.toContain("end");
    expect(value("description").textContent).toContain("…");

    fireEvent.click(more);

    expect(value("description").textContent).toContain(description);
    expect(more.textContent).toBe("Show less");
  });

  it("says unknown, not unset, when the project cannot be read", async () => {
    server.routeFailures = {
      project: { code: "internal", message: "EACCES" },
    };
    renderDevtools("overview", undefined, undefined, REGISTRY);

    await waitFor(() =>
      expect(screen.getByTestId("ph-info-project").textContent).toBe(
        "test-package",
      ),
    );
    await waitFor(() =>
      expect(projectSection().textContent).toContain("Descriptionunknown"),
    );
    expect(screen.queryByTestId("ph-info-description")).toBeNull();
  });

  it("links only an http(s) publisher address", async () => {
    withManifest({
      ...MANIFEST,
      publisher: { name: "Acme", url: "javascript:alert(1)" },
    });
    await renderOverview();

    expect(value("publisher").querySelector("a")).toBeNull();
    expect(value("publisher").textContent).toBe("Acme · javascript:alert(1)");
  });

  it.each([
    ["missing", "No powerhouse.manifest.json"],
    ["invalid", "powerhouse.manifest.json is not a JSON object"],
  ] as const)("says so when the manifest is %s", async (state, title) => {
    withManifest({ state });
    renderDevtools("overview", undefined, undefined, REGISTRY);

    const callout = await screen.findByTestId("ph-project-manifest");
    expect(callout.textContent).toContain(title);
    expect(shown("description")).toBe("—");
    expect(screen.queryAllByTestId("ph-info-warning")).toEqual([]);
  });
});

describe("Overview › Modules", () => {
  const tile = (kind: string) =>
    screen
      .getAllByTestId("ph-overview-module")
      .find((candidate) => candidate.dataset.kind === kind)!;
  const health = (kind: string) =>
    within(tile(kind)).getByTestId("ph-overview-module-health");

  it("names at most five of the entries with no code", async () => {
    withManifest({
      ...MANIFEST,
      withoutCode: Array.from({ length: 7 }, (_, i) => ({
        kind: "processor" as const,
        id: `p${i + 1}`,
        name: `p${i + 1}`,
      })),
    });
    renderDevtools("overview", undefined, undefined, REGISTRY);

    await waitFor(() =>
      expect(health("processor").textContent).toBe("Manifest lists 7 more"),
    );
    expect(health("processor").title).toBe(
      "powerhouse.manifest.json lists p1, p2, p3, p4, p5 and 2 more, with no code in the project",
    );
  });

  it("names the entries with no code on a tile that also fails", async () => {
    server.snapshot = snapshot({
      editors: {
        ok: true,
        items: [
          {
            ...INVOICE_EDITOR,
            checks: [
              { id: "registered", state: "fail", label: "Not registered" },
            ],
          },
        ],
      },
      manifest: {
        ...MANIFEST,
        withoutCode: [{ kind: "editor", id: "draft-editor", name: "Draft" }],
      },
    });
    renderDevtools("overview", undefined, undefined, REGISTRY);

    await waitFor(() => expect(health("editor").textContent).toBe("1 failing"));
    expect(health("editor").title).toBe(
      "powerhouse.manifest.json lists draft-editor, with no code in the project",
    );
  });

  it("says the manifest lists a module with no code", async () => {
    withManifest({
      ...MANIFEST,
      withoutCode: [{ kind: "editor", id: "draft-editor", name: "Draft" }],
    });
    renderDevtools("overview", undefined, undefined, REGISTRY);

    await waitFor(() =>
      expect(health("editor").textContent).toBe("Manifest lists 1 more"),
    );
    expect(health("editor").title).toBe(
      "powerhouse.manifest.json lists draft-editor, with no code in the project",
    );
    expect(health("document-model").textContent).toBe("All checks pass");
    expect(
      screen.getByTestId("ph-overview-modules").querySelector("header")
        ?.textContent,
    ).toContain("1 warning");
  });
});
