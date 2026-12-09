// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDiagnostic } from "../src/api.js";
import { REGISTRY } from "../src/registry.js";
import {
  projectServer,
  renderDevtools,
  ROOT,
  serveProject,
  snapshot,
  type ProjectServer,
} from "./project.fixture.js";
import { stackInfo } from "./stack.fixture.js";
import { clearStorage } from "./storage.fixture.js";

const HAND_WRITTEN: ProjectDiagnostic = {
  kind: "document-model",
  severity: "error",
  code: "PH-DM-DECLARATION-INVALID",
  message:
    "This module carries no structured definition, so it was not made by materialize.",
  file: "document-models/ledger/index.ts",
  repair: "Export the module materialize returned.",
};
const GEN_ONLY: ProjectDiagnostic = {
  kind: "document-model",
  severity: "warning",
  code: "PH-PKG-STORED-SPEC-MISSING",
  message:
    "This directory holds the generated code of a legacy document model but no payment.json, so the model it generated cannot be checked or regenerated.",
  file: "document-models/payment",
  repair:
    "Restore payment.json from version control or export it again from the document model editor.",
};
const COMPUTED_EDITOR: ProjectDiagnostic = {
  kind: "editor",
  severity: "warning",
  message:
    "editors/dashboard/module.ts does not declare its id, name and documentTypes as literals, so the editor is not listed.",
  file: "editors/dashboard/module.ts",
};
const DUPLICATE_SUBGRAPH: ProjectDiagnostic = {
  kind: "subgraph",
  severity: "error",
  message:
    "subgraphs/invoice-stats and subgraphs/invoice-stats-v2 both declare the subgraph name invoice-stats.",
  file: "subgraphs/invoice-stats-v2/index.ts",
  repair: "Give subgraphs/invoice-stats-v2 its own subgraph name.",
};

let server: ProjectServer;
let fetchMock: ReturnType<typeof serveProject>;

beforeEach(() => {
  clearStorage();
  server = projectServer({ info: stackInfo() });
  fetchMock = serveProject(server);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const found = (...diagnostics: ProjectDiagnostic[]) => {
  server.snapshot = snapshot({ diagnostics });
};
const click = (element: Element) => {
  act(() => {
    fireEvent.click(element);
  });
};
/** Each problem's line as it reads while closed: its message and folder. */
const rows = (box: HTMLElement) =>
  within(box)
    .queryAllByTestId("ph-problem")
    .map(
      (row) =>
        `${row.dataset.severity}:${row.querySelector("button")!.textContent}`,
    );
const toggle = (box: HTMLElement) =>
  box.querySelector<HTMLButtonElement>(":scope > button")!;
const problem = (box: HTMLElement, message: string) =>
  within(box)
    .getAllByTestId("ph-problem")
    .find((row) => row.textContent!.includes(message))!;
const openProblem = (box: HTMLElement, message: string) => {
  click(problem(box, message).querySelector("button")!);
  return problem(box, message);
};
/** The wide nav's item, the one with a label, and its count. */
const nav = (panel: string) =>
  document.querySelectorAll(`button[data-panel="${panel}"]`)[1];

async function renderOverview() {
  renderDevtools("overview", undefined, undefined, REGISTRY);
  await waitFor(() =>
    expect(
      screen.getAllByTestId("ph-overview-module-count")[0].textContent,
    ).toBe("2"),
  );
}

describe("Overview › project problems", () => {
  it("renders nothing when the project has none", async () => {
    await renderOverview();

    expect(screen.queryByTestId("ph-overview-diagnostics")).toBeNull();
    expect(screen.queryByText("Project problems")).toBeNull();
  });

  it("starts closed, says how many there are, and opens to one line each by kind", async () => {
    found(GEN_ONLY, COMPUTED_EDITOR, HAND_WRITTEN, DUPLICATE_SUBGRAPH);
    await renderOverview();
    const box = screen.getByTestId("ph-overview-diagnostics");

    expect(toggle(box).getAttribute("aria-expanded")).toBe("false");
    expect(toggle(box).textContent).toBe("Project problems2 errors2 warnings");
    expect(rows(box)).toEqual([]);

    click(toggle(box));

    expect(
      within(box)
        .getAllByTestId("ph-overview-diagnostics-kind")
        .map((group) => group.dataset.kind),
    ).toEqual(["document-model", "editor", "subgraph"]);
    // Errors first, then warnings; each line names its module's folder.
    expect(rows(box)).toEqual([
      `error:${HAND_WRITTEN.message}ledger`,
      `warning:${GEN_ONLY.message}payment`,
      `warning:${COMPUTED_EDITOR.message}dashboard`,
      `error:${DUPLICATE_SUBGRAPH.message}invoice-stats-v2`,
    ]);
    expect(
      within(box)
        .getAllByTestId("ph-problem-folder")
        .map((tag) => tag.title),
    ).toEqual([
      HAND_WRITTEN.file,
      GEN_ONLY.file,
      COMPUTED_EDITOR.file,
      DUPLICATE_SUBGRAPH.file,
    ]);
  });

  it("opens one problem at a time to its fix, file and code", async () => {
    found(HAND_WRITTEN, COMPUTED_EDITOR);
    await renderOverview();
    const box = screen.getByTestId("ph-overview-diagnostics");
    click(toggle(box));

    const row = openProblem(box, HAND_WRITTEN.message);

    expect(row.dataset.open).toBe("true");
    expect(within(row).queryByTestId("ph-problem-folder")).toBeNull();
    expect(
      [...row.querySelectorAll("dt")].map(
        (term) => `${term.textContent}:${term.nextElementSibling!.textContent}`,
      ),
    ).toEqual([
      `Fix:${HAND_WRITTEN.repair}`,
      `File:${HAND_WRITTEN.file}`,
      `Code:${HAND_WRITTEN.code}`,
    ]);

    // Another group's problem closes it.
    const other = openProblem(box, COMPUTED_EDITOR.message);
    expect(problem(box, HAND_WRITTEN.message).dataset.open).toBe("false");
    expect(
      [...other.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual(["File"]);

    click(other.querySelector("button")!);
    expect(problem(box, COMPUTED_EDITOR.message).dataset.open).toBe("false");
  });

  it("opens a problem's file in the editor, and its kind's page from the group", async () => {
    found(HAND_WRITTEN);
    await renderOverview();
    const box = screen.getByTestId("ph-overview-diagnostics");
    click(toggle(box));
    const row = openProblem(box, HAND_WRITTEN.message);

    click(within(row).getByTestId("ph-open-file"));
    expect(fetchMock).toHaveBeenCalledWith(
      `/__open-in-editor?file=${encodeURIComponent(`${ROOT}/${HAND_WRITTEN.file}`)}`,
    );

    click(within(box).getByTestId("ph-overview-diagnostics-open"));
    await waitFor(() =>
      expect(screen.getByTestId("ph-panel").dataset.panel).toBe("models"),
    );
  });

  it("copies a prompt that asks an agent to fix one problem", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    found(GEN_ONLY, HAND_WRITTEN);
    await renderOverview();
    const box = screen.getByTestId("ph-overview-diagnostics");
    click(toggle(box));
    const copy = within(openProblem(box, HAND_WRITTEN.message)).getByTestId(
      "ph-copy-prompt",
    );

    click(copy);

    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining(
        `the Powerhouse project at ${ROOT}.\n\nError ${HAND_WRITTEN.code} in ${HAND_WRITTEN.file}:\n${HAND_WRITTEN.message}`,
      ),
    );
    await waitFor(() => expect(copy.textContent).toBe("Copied"));
  });

  it("starts closed again when Overview is shown anew", async () => {
    found(HAND_WRITTEN);
    await renderOverview();
    click(toggle(screen.getByTestId("ph-overview-diagnostics")));
    cleanup();

    await renderOverview();

    expect(
      toggle(screen.getByTestId("ph-overview-diagnostics")).getAttribute(
        "aria-expanded",
      ),
    ).toBe("false");
  });

  it("tags its kind's tile and badge, and leaves it out of the Modules counts", async () => {
    found(HAND_WRITTEN, GEN_ONLY, COMPUTED_EDITOR);
    await renderOverview();
    const tile = (kind: string) =>
      screen
        .getAllByTestId("ph-overview-module")
        .find((candidate) => candidate.dataset.kind === kind)!;
    const tag = (kind: string) =>
      within(tile(kind)).queryByTestId("ph-overview-module-problems");

    expect(tag("document-model")?.textContent).toBe("2 problems");
    expect(tag("document-model")?.className).toContain("text-destructive");
    expect(tag("editor")?.textContent).toBe("1 problem");
    expect(tag("editor")?.className).toContain("text-warning");
    expect(tag("subgraph")).toBeNull();
    // Modules counts the modules' own checks, which all pass.
    expect(
      within(tile("document-model")).getByTestId("ph-overview-module-health")
        .textContent,
    ).toBe("All checks pass");
    expect(
      within(screen.getByTestId("ph-overview-modules")).queryByText(/error/),
    ).toBeNull();
    expect(nav("models").textContent).toBe("Document models2");
    expect(nav("models").querySelector(".text-destructive")).not.toBeNull();
    expect(nav("overview").textContent).toBe("Overview");
  });
});

describe("Build › a kind's problems", () => {
  it("shows a kind's errors open above its page", async () => {
    found(HAND_WRITTEN, COMPUTED_EDITOR);
    renderDevtools("models", undefined, undefined, REGISTRY);
    const box = await screen.findByTestId("ph-kind-diagnostics");

    expect(box.dataset.kind).toBe("document-model");
    expect(toggle(box).getAttribute("aria-expanded")).toBe("true");
    expect(toggle(box).textContent).toBe("Document model problems1 error");
    expect(rows(box)).toEqual([`error:${HAND_WRITTEN.message}ledger`]);
  });

  it("shows them over the empty page when the kind lists no module", async () => {
    server.snapshot = snapshot({
      documentModels: { ok: true, items: [] },
      diagnostics: [HAND_WRITTEN],
    });
    renderDevtools("models", undefined, undefined, REGISTRY);

    await screen.findByTestId("ph-kind-diagnostics");
    expect(screen.getByTestId("ph-kind-empty")).toBeDefined();
  });

  it("keeps warnings closed until opened", async () => {
    found(COMPUTED_EDITOR);
    renderDevtools("editors", undefined, undefined, REGISTRY);
    const box = await screen.findByTestId("ph-kind-diagnostics");

    expect(toggle(box).getAttribute("aria-expanded")).toBe("false");
    expect(toggle(box).textContent).toBe("Editor problems1 warning");
    expect(rows(box)).toEqual([]);
    click(toggle(box));
    expect(rows(box)).toEqual([`warning:${COMPUTED_EDITOR.message}dashboard`]);
    expect(nav("editors").textContent).toBe("Editors1");
  });

  it("shows no notice on a kind without problems", async () => {
    found(HAND_WRITTEN);
    renderDevtools("editors", undefined, undefined, REGISTRY);
    await screen.findByTestId("ph-module-detail");

    expect(screen.queryByTestId("ph-kind-diagnostics")).toBeNull();
  });
});
