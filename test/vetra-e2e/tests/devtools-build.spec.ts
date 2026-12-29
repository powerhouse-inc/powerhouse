// DevTools › Build on the vetra host. The pages are read-only: they show the
// modules the project's code contains. So the spec writes that code the way a
// developer does, with `ph-cli generate`, and removes it when it ends.
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import {
  build,
  devtools,
  expectFocus,
  gotoBuildPage,
  modelFocus,
  moduleFocus,
  navBadge,
  resetDevtoolsStorage,
} from "./helpers/devtools.js";
import { expect, test } from "./helpers/fixtures.js";
import { MANIFEST, rememberProjectCode } from "./helpers/project-code.js";

// `ph-cli generate` takes 10 to 20 seconds here, and a page shows what it
// wrote within seconds. The suite's hour-long ceilings would hide a hang.
const TEST_TIMEOUT = 5 * 60_000;
const SHOWN_TIMEOUT = 60_000;

test.describe.configure({ mode: "serial", timeout: TEST_TIMEOUT });

const PROJECT = process.cwd();

const MODEL = {
  type: "dt-build/note",
  name: "Dt Build Note",
};
// Generating the model scaffolds an editor of its own, "Dt Build Note Editor".
const EDITOR = { id: "dt-build-note-summary", name: "Dt Build Note Summary" };
const APP = { id: "dt-build-app", name: "Dt Build App" };
const EDITORS_BARREL = "editors/editors.ts";

const at = (file: string) => path.join(PROJECT, file);
const read = (file: string) => fs.readFileSync(at(file), "utf8");

const run = promisify(execFile);

// The project's ph-cli, run with node: Windows spawns no `pnpm` without a shell.
const PH_CLI = path.join(
  path.dirname(
    createRequire(at("package.json")).resolve(
      "@powerhousedao/ph-cli/package.json",
    ),
  ),
  "dist/cli.mjs",
);

/** Runs `ph-cli generate` in this project. */
async function generate(...args: string[]): Promise<void> {
  await run(process.execPath, [PH_CLI, "generate", ...args], {
    cwd: PROJECT,
    timeout: 3 * 60_000,
  });
}

let restoreProjectCode: (() => void) | undefined;

test.beforeAll(() => {
  restoreProjectCode = rememberProjectCode(PROJECT);
});

test.afterAll(() => {
  restoreProjectCode?.();
});

test.beforeEach(async ({ page }) => {
  await resetDevtoolsStorage(page);
});

test("a kind the project has no code for says how to generate one", async ({
  page,
}) => {
  for (const [panel, kind, title, command] of [
    [
      "subgraphs",
      "subgraph",
      "No subgraphs in this project",
      "ph generate subgraph --name <name>",
    ],
    [
      "build-processors",
      "processor",
      "No processors in this project",
      "ph generate processor --name <name>",
    ],
  ] as const) {
    await gotoBuildPage(page, panel);
    const empty = build(page).emptyKind(kind);
    await expect(empty).toContainText(title, { timeout: SHOWN_TIMEOUT });
    await expect(empty.getByTestId("ph-command")).toContainText(command);
  }
});

test("a generated document model shows with its state and operations", async ({
  page,
}) => {
  const { emptyKind, model, modelModule, operation, operationLink } =
    build(page);
  // The URL names the model before its code exists.
  await gotoBuildPage(page, "models", { focus: modelFocus(MODEL.type) });
  await expect(
    emptyKind("document-model").or(page.getByTestId("ph-model")),
  ).toBeVisible({ timeout: SHOWN_TIMEOUT });
  await expect(model(MODEL.type)).toHaveCount(0);

  // The model's folder is new, so the spec's end restores the project without it.
  await generate(
    "document-model",
    "--name",
    MODEL.name,
    "--id",
    MODEL.type,
    "--extension",
    ".dtb",
  );

  await expect(model(MODEL.type)).toBeVisible({ timeout: SHOWN_TIMEOUT });
  await expect(page.getByTestId("ph-model-name")).toHaveText(MODEL.name);
  await expect(page.getByTestId("ph-model-type")).toHaveText(MODEL.type);
  await expect(page.getByTestId("ph-model-extension")).toHaveText(".dtb");
  await expect(page.getByTestId("ph-checks-summary")).toHaveAttribute(
    "data-state",
    "pass",
  );
  const state = page.getByTestId("ph-model-state");
  await expect(state).toHaveAttribute("data-scope", "global");
  await expect(state.getByTestId("ph-state-schema")).toContainText(
    "type DtBuildNoteState",
  );
  await expect(state.getByTestId("ph-state-schema")).toContainText(
    "items: [DtBuildNoteItem!]!",
  );
  await expect(state.getByTestId("ph-state-initial")).toContainText(
    '"items": []',
  );
  await state
    .locator('[data-testid="ph-state-tab"][data-scope="local"]')
    .click();
  await expect(state.getByTestId("ph-state-none")).toContainText(
    "No local state",
  );

  // One section per module, below the state.
  await expect(page.getByTestId("ph-model-module")).toHaveCount(1);
  const items = modelModule("items");
  await expect(items.getByTestId("ph-operation-link")).toHaveCount(2);
  await expect(operationLink("ADD_ITEM")).toBeVisible();

  await operationLink("SET_ITEM_DONE").click();
  await expectFocus(page, modelFocus(MODEL.type, { item: "op:SET_ITEM_DONE" }));
  const setItemDone = operation("SET_ITEM_DONE");
  await expect(setItemDone.getByTestId("ph-operation-scope")).toHaveText(
    "global",
  );
  await expect(setItemDone.getByTestId("ph-operation-input")).toContainText(
    "input SetItemDoneInput",
  );
});

test("a generated editor passes its checks, and a lost registration warns", async ({
  page,
}) => {
  const { emptyKind, moduleRow, moduleDetail, moduleTab, check, problem } =
    build(page);
  await gotoBuildPage(page, "editors", { focus: moduleFocus(EDITOR.id) });
  await expect(
    emptyKind("editor").or(page.getByTestId("ph-module-detail")),
  ).toBeVisible({ timeout: SHOWN_TIMEOUT });
  const problems = await navBadge(page, "editors");
  const unregistered = read(EDITORS_BARREL);

  await generate(
    "editor",
    "--name",
    EDITOR.name,
    "--document-type",
    MODEL.type,
  );

  const row = moduleRow(EDITOR.id);
  const detail = moduleDetail(EDITOR.id);
  await expect(row).toHaveAttribute("data-state", "pass", {
    timeout: SHOWN_TIMEOUT,
  });
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(detail.getByTestId("ph-checks-pass")).toBeVisible();
  const documentType = detail.getByTestId("ph-document-type-link");
  await expect(documentType).toContainText(MODEL.type);
  await expect(documentType).toContainText(MODEL.name);

  await moduleTab("checks").click();
  await expect(check("registered")).toHaveText(
    `Registered in ${EDITORS_BARREL}`,
  );
  await expect(check("manifest")).toHaveText(`Listed in ${MANIFEST}`);
  await expect(check("document-types")).toHaveAttribute("data-tone", "ok");
  await expect(check("loaded")).toHaveText("Loaded in this tab", {
    timeout: SHOWN_TIMEOUT,
  });

  // The dev server reloads the page while `generate` writes files. It takes a
  // changed registration without a reload, so from here on what the page shows
  // comes from DevTools reading the project again.
  let reloads = 0;
  page.on("load", () => reloads++);
  const registered = read(EDITORS_BARREL);
  fs.writeFileSync(at(EDITORS_BARREL), unregistered);
  await expect(row).toHaveAttribute("data-state", "warn", {
    timeout: SHOWN_TIMEOUT,
  });
  await expect(check("registered")).toHaveAttribute("data-tone", "warn");
  await expect(check("registered")).toContainText(
    `Not registered in ${EDITORS_BARREL}`,
  );
  await expect(check("registered")).toContainText("ph generate editor --dir");
  await moduleTab("overview").click();
  await expect(problem("registered")).toContainText(
    `Not registered in ${EDITORS_BARREL}`,
  );
  await expect.poll(() => navBadge(page, "editors")).toBe(problems + 1);

  fs.writeFileSync(at(EDITORS_BARREL), registered);
  await expect(row).toHaveAttribute("data-state", "pass", {
    timeout: SHOWN_TIMEOUT,
  });
  await expect(problem("registered")).toHaveCount(0);
  await moduleTab("checks").click();
  await expect(check("registered")).toHaveAttribute("data-tone", "ok");
  await expect.poll(() => navBadge(page, "editors")).toBe(problems);
  expect(reloads).toBe(0);
});

test("the editor links to the model whose documents it edits", async ({
  page,
}) => {
  const { model, moduleDetail } = build(page);
  await gotoBuildPage(page, "editors", { focus: moduleFocus(EDITOR.id) });
  await moduleDetail(EDITOR.id).getByTestId("ph-document-type-link").click();
  await expectFocus(page, modelFocus(MODEL.type));
  await expect(model(MODEL.type)).toBeVisible();
});

test("Drive Apps is empty until an app's code exists", async ({ page }) => {
  const { emptyKind, moduleRow, moduleDetail, moduleTab, check } = build(page);
  await gotoBuildPage(page, "apps");
  const empty = emptyKind("app");
  await expect(empty).toContainText("No drive apps in this project", {
    timeout: SHOWN_TIMEOUT,
  });
  await expect(empty.getByTestId("ph-command")).toContainText(
    "ph generate app --name <name>",
  );

  await generate("app", "--name", APP.name, "--document-types", MODEL.type);

  await expect(moduleRow(APP.id)).toHaveAttribute("data-state", "pass", {
    timeout: SHOWN_TIMEOUT,
  });
  await expect(empty).toHaveCount(0);
  const facts = moduleDetail(APP.id).getByTestId("ph-module-facts");
  await expect(facts).toContainText("powerhouse/document-drive");
  await expect(facts.getByTestId("ph-document-type-link")).toContainText(
    MODEL.type,
  );
  await moduleTab("checks").click();
  await expect(check("loaded")).toHaveText("Loaded in this tab", {
    timeout: SHOWN_TIMEOUT,
  });
});

test("the pages have no field but the list's filter and a legacy notice's dry-run box, and no control that creates, renames or deletes", async ({
  page,
}) => {
  const { panel } = devtools(page);
  for (const [name, focus] of [
    ["models", modelFocus(MODEL.type)],
    ["editors", moduleFocus(EDITOR.id)],
    ["apps", moduleFocus(APP.id)],
  ]) {
    await gotoBuildPage(page, name, { focus });
    await expect(
      panel.getByTestId("ph-model").or(panel.getByTestId("ph-module-detail")),
    ).toBeVisible({ timeout: SHOWN_TIMEOUT });
    // The filter narrows the list, "New" copies the command to run, and the
    // dry-run box of a legacy module's notice changes only the command shown.
    await expect(
      panel.locator(
        'input:not([data-testid="ph-module-filter"]):not([data-testid="ph-legacy-dry-run"] input), textarea, select, [contenteditable]',
      ),
    ).toHaveCount(0);
    await expect(
      panel
        .getByRole("button", {
          name: /\b(new|add|create|rename|delete|remove|confirm|save)\b/i,
        })
        .and(panel.locator(':not([data-testid="ph-module-new"])')),
    ).toHaveCount(0);
  }
});
