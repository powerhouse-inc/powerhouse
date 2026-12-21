import { closeContext } from "@powerhousedao/coverage-baseline/playwright";
import { GraphQLReactorClient } from "@powerhousedao/reactor-browser/graphql-client";
import type { BrowserContext, Page } from "@playwright/test";
import type { ChildProcess } from "child_process";
import { execFileSync, execSync, spawn } from "child_process";
import fs from "fs";
import { once } from "node:events";
import path from "path";
import type { DocumentBasicData } from "@powerhousedao/e2e-utils/types";
import { REACTOR_URL } from "../playwright.config.js";
import {
  createDocument,
  createDocumentAndFillBasicData,
  navigateToVetraDrive,
  specificationName,
} from "./helpers/document.js";
import {
  expect,
  reactorWorkerModeRequested,
  test,
} from "./helpers/fixtures.js";
import { MANIFEST, rememberProjectCode } from "./helpers/project-code.js";
import { DESCRIBE_TIMEOUT } from "./helpers/timeouts.js";
import { waitForAppReady } from "./helpers/wait.js";
import {
  CONSUMER_CONNECT_URL,
  buildConsumerConnect,
  cleanupConsumerBuildArtifacts,
  getConsumerProjectPath,
  installConsumerDeps,
  startConsumerPreview,
  stopConsumerPreview,
} from "./helpers/consumer-project.js";
import {
  REGISTRY_URL,
  createTestUser,
  startRegistry,
  stopRegistry,
  verifyPublish,
  writeNpmrc,
} from "@powerhousedao/e2e-utils";

// Run serially to avoid conflicts with other tests that modify the shared Vetra drive
test.describe.configure({ mode: "serial", timeout: DESCRIBE_TIMEOUT });
const DOCUMENT_NAME = "ToDoDocument";

// Publish and the consumer Connect never touch the Vetra page's reactor, so
// they would only repeat the default-mode run.
const SKIP_IN_WORKER_MODE =
  "Covered by the default-mode run: independent of the reactor worker flag";

const TEST_DOCUMENT_DATA: DocumentBasicData = {
  documentType: "powerhouse/todo",
  authorName: "Powerhouse",
  description: "ToDo Document Model",
  authorWebsite: "https://www.powerhouse.inc",
  extension: ".phdm",
  global: {
    schema:
      "type ToDoDocumentState {\n  items: [ToDoItem!]!\n  stats: ToDoListStats!\n}\n\ntype ToDoItem {\n  id: ID!\n  text: String!\n  checked: Boolean!\n}\n\ntype ToDoListStats {\n  total: Int!\n  checked: Int!\n  unchecked: Int!\n}",
    initialState:
      '{\n  "items": [],\n  "stats": {\n    "total": 0,\n    "checked": 0,\n    "unchecked": 0\n  }\n}',
  },
  modules: [
    {
      name: "base_operations",
      operations: [
        {
          name: "add todo item input",
          schema:
            "input AddTodoItemInputInput {\n  id: ID!\n  text: String!\n}",
        },
        {
          name: "update todo item input",
          schema:
            "input UpdateTodoItemInputInput {\n  id: ID!\n  text: String\n  checked: Boolean\n}",
        },
        {
          name: "delete todo item input",
          schema: "input DeleteTodoItemInputInput {\n  id: ID!\n}",
        },
      ],
    },
  ],
};

// Use clean storage state for each test to ensure no documents persist from previous runs
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: "http://localhost:3001",
        localStorage: [
          { name: "/:display-cookie-banner", value: "false" },
          {
            name: "/:acceptedCookies",
            value: '{"analytics":true,"marketing":false,"functional":false}',
          },
        ],
      },
    ],
  },
});

// Module-level state shared across serial tests
let registryProcess: ChildProcess | undefined;
let consumerPreviewProcess: ChildProcess | undefined;
// The "Install Package in Consumer Project" test hands its browser context off
// to the next test ("Change registry URL at runtime ...") so the second test
// can continue inside the same Connect session (installed package, drive, etc.).
// Closed by afterAll, not by the test that creates it.
let consumerContext: BrowserContext | undefined;
let consumerPage: Page | undefined;
let restoreProjectCode: (() => void) | undefined;

// Constants for the second registry started by the runtime-config-change test.
// We can't reuse the e2e-utils REGISTRY_PORT (8080) because the whole point of
// the test is to prove a port change is picked up at runtime; we also need a
// dedicated storage + cdn cache directory to keep the two registries isolated.
const NEW_REGISTRY_PORT = 8081;
const NEW_REGISTRY_URL = `http://localhost:${NEW_REGISTRY_PORT}`;

// The registry still accepts requests while draining. A retry can mistake
// that process for the new server if it starts before the old one closes.
async function stopRegistryAndWait(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, "close");
  stopRegistry(child);
  await closed;
}

test.afterAll(async () => {
  if (consumerContext) {
    try {
      await closeContext(consumerContext);
    } catch {
      // already closed
    }
    consumerContext = undefined;
    consumerPage = undefined;
  }
  if (consumerPreviewProcess) {
    stopConsumerPreview(consumerPreviewProcess);
    consumerPreviewProcess = undefined;
  }
  if (registryProcess) {
    await stopRegistryAndWait(registryProcess);
    registryProcess = undefined;
  }
  cleanupConsumerBuildArtifacts();
});

// Serial retries reuse the project. Leave no scaffold from a prior attempt.
test.afterAll(() => {
  restoreProjectCode?.();
});

// ----------------------------------------------------------------------
// Restart the registry on a different port while keeping the original
// storage + cdn cache directories. The previously-published
// test-package-vetra stays available on the new port without a republish
// — exactly the "operator changes the registry URL at runtime" scenario
// the runtime-config test exercises.
// ----------------------------------------------------------------------

async function restartRegistryOnPort(
  port: number,
  storagePath: string,
  cdnCachePath: string,
): Promise<ChildProcess> {
  // Deliberately do NOT wipe the storage / cdn cache directories — we want
  // the previous publish to remain visible after the port switch.
  const child = spawn(
    "pnpm",
    [
      "exec",
      "ph-registry",
      "--port",
      String(port),
      "--storage-dir",
      storagePath,
      "--cdn-cache-dir",
      cdnCachePath,
    ],
    { stdio: "pipe", detached: true },
  );

  child.stdout?.on("data", (d: Buffer) =>
    console.log(`[registry:${port}] ${d.toString().trim()}`),
  );
  child.stderr?.on("data", (d: Buffer) =>
    console.error(`[registry:${port}:err] ${d.toString().trim()}`),
  );

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Registry on :${port} exited with code ${child.exitCode}`,
      );
    }
    try {
      const res = await fetch(`http://localhost:${port}/-/ping`);
      if (res.ok) {
        console.log(`[registry] ready on :${port}`);
        return child;
      }
    } catch {
      // not ready
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  await stopRegistryAndWait(child);
  throw new Error(`Registry on :${port} did not start within 30s`);
}

test("Create ToDoDocument Model", async ({ page }) => {
  test.setTimeout(120_000);
  await setupDocument(page, TEST_DOCUMENT_DATA);
});

test("Create ToDoDocument Editor", async ({ page }) => {
  test.setTimeout(120_000);

  await navigateToVetraDrive(page);

  // Create a document-editor document
  await createDocument(
    page,
    "powerhouse/document-editor",
    specificationName("ToDoEditor"),
  );

  // Wait for the editor form to load
  await waitForAppReady(page);

  // Fill in the editor name
  const editorNameInput = page.locator("input#editor-name");
  await expect(editorNameInput).toBeVisible({ timeout: 30_000 });
  await editorNameInput.fill("ToDoEditor");

  // Select the document type from the dropdown
  const documentTypesSelect = page.getByLabel("Supported Document Types", {
    exact: true,
  });
  await expect(documentTypesSelect).toBeVisible({ timeout: 30_000 });

  // Wait for the dropdown to contain the powerhouse/todo option
  // (populated asynchronously from the drive's document models)
  const maxWaitMs = 60_000;
  const startTime = Date.now();
  let optionFound = false;
  while (Date.now() - startTime < maxWaitMs) {
    const options = await documentTypesSelect
      .locator("option")
      .allTextContents();
    if (options.some((opt) => opt.includes("powerhouse/todo"))) {
      optionFound = true;
      break;
    }
    await page.waitForTimeout(500);
  }
  expect(optionFound).toBe(true);

  await documentTypesSelect.selectOption({ label: "powerhouse/todo" });

  // Confirm the saved editor specification.
  const confirmButton = page.getByRole("button", { name: "Confirm" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click();

  const confirmed = page.getByText("Confirmed", { exact: true });
  await expect(confirmed).toBeVisible({ timeout: 30_000 });
  await expectSavedSpecification(page, {
    name: "ToDoEditor",
    status: "CONFIRMED",
    documentTypes: [{ documentType: TEST_DOCUMENT_DATA.documentType }],
  });

  await page.reload();
  await expect(confirmed).toBeVisible({ timeout: 30_000 });
  await expect(editorNameInput).toHaveValue("ToDoEditor");
  await expect(editorNameInput).toBeDisabled();
  await expect(
    page.getByText(TEST_DOCUMENT_DATA.documentType, { exact: true }),
  ).toBeVisible();
});

test("Build and Publish to Registry", async () => {
  test.skip(reactorWorkerModeRequested(), SKIP_IN_WORKER_MODE);
  test.setTimeout(180_000);

  const testDir = process.cwd();
  const registryStoragePath = path.join(testDir, ".registry-storage");
  const registryCdnCachePath = path.join(testDir, ".registry-cdn-cache");

  // Start the registry (kept running for the next test)
  registryProcess = await startRegistry(
    registryStoragePath,
    registryCdnCachePath,
  );

  // Create test user and write .npmrc for auth
  const token = await createTestUser();
  writeNpmrc(testDir, token);

  restoreProjectCode = rememberProjectCode(testDir);

  // Explorer stores specifications. Generate the package and its editor
  // explicitly through the same public command a project author uses.
  execFileSync(
    "pnpm",
    [
      "exec",
      "ph-cli",
      "generate",
      "document-model",
      "--name",
      DOCUMENT_NAME,
      "--id",
      TEST_DOCUMENT_DATA.documentType,
      "--extension",
      TEST_DOCUMENT_DATA.extension,
    ],
    { cwd: testDir, stdio: "pipe", timeout: 120_000 },
  );

  // Ensure the manifest has the package name set (codegen populates
  // documentModels/editors but not the name field)
  const manifestPath = path.join(testDir, MANIFEST);
  const currentManifest = JSON.parse(
    fs.readFileSync(manifestPath, "utf-8"),
  ) as {
    name: string;
  };
  currentManifest.name = "test-package-vetra";
  fs.writeFileSync(manifestPath, JSON.stringify(currentManifest, null, 4));

  // Build the package with ph-cli build
  console.log("Building package with ph-cli build...");
  execSync("pnpm build", {
    cwd: testDir,
    stdio: "pipe",
    timeout: 120_000,
  });

  // Verify dist/ was created
  const distDir = path.join(testDir, "dist");
  expect(fs.existsSync(distDir)).toBe(true);

  const distManifest = path.join(distDir, "powerhouse.manifest.json");
  expect(fs.existsSync(distManifest)).toBe(true);

  const manifest = JSON.parse(fs.readFileSync(distManifest, "utf-8")) as {
    documentModels: { id: string }[];
    editors: { documentTypes: string[] }[];
  };
  expect(manifest.documentModels).toContainEqual(
    expect.objectContaining({ id: TEST_DOCUMENT_DATA.documentType }),
  );
  expect(manifest.editors).toContainEqual(
    expect.objectContaining({
      documentTypes: [TEST_DOCUMENT_DATA.documentType],
    }),
  );

  // Publish to the local registry
  console.log("Publishing package to local registry...");
  execFileSync(
    "pnpm",
    ["exec", "ph-cli", "publish", "--registry", REGISTRY_URL],
    {
      cwd: testDir,
      stdio: "pipe",
      timeout: 60_000,
    },
  );

  // Verify the package was published
  const maxWaitMs = 30_000;
  const startTime = Date.now();
  let published = false;
  while (Date.now() - startTime < maxWaitMs) {
    try {
      await verifyPublish("test-package-vetra");
      published = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  expect(published).toBe(true);

  // Verify package is served via CDN (extraction is async, so poll)
  let cdnVerified = false;
  const cdnPollStart = Date.now();
  while (Date.now() - cdnPollStart < maxWaitMs) {
    try {
      const cdnRes = await fetch(
        `${REGISTRY_URL}/-/cdn/test-package-vetra/powerhouse.manifest.json`,
      );
      if (cdnRes.ok) {
        const cdnManifest = (await cdnRes.json()) as {
          documentModels: unknown[];
          editors: unknown[];
        };
        if (
          cdnManifest.documentModels?.length > 0 &&
          cdnManifest.editors?.length > 0
        ) {
          cdnVerified = true;
          break;
        }
      }
    } catch {
      // CDN not ready yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  expect(cdnVerified).toBe(true);
});

test("Install Package in Consumer Project", async ({ browser }) => {
  test.skip(reactorWorkerModeRequested(), SKIP_IN_WORKER_MODE);
  test.setTimeout(10 * 60 * 1000); // 10 minutes for build + preview + UI

  // Step 1: Install dependencies for the consumer project
  installConsumerDeps();

  // Step 2: Build Connect
  buildConsumerConnect();

  // Step 3: Start Connect preview
  consumerPreviewProcess = await startConsumerPreview();

  // Step 5: Open a new browser context pointing to the consumer Connect
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: CONSUMER_CONNECT_URL,
          localStorage: [
            { name: "/:display-cookie-banner", value: "false" },
            {
              name: "/:acceptedCookies",
              value: '{"analytics":true,"marketing":false,"functional":false}',
            },
          ],
        },
      ],
    },
  });
  const page = await context.newPage();

  try {
    // Navigate to the consumer Connect
    // The consumer host runs its reactor in a worker, which keeps the network
    // busy, so this and the waits below rest on elements, not on networkidle.
    await page.goto(CONSUMER_CONNECT_URL);
    await page.waitForLoadState("domcontentloaded");

    // Wait for the app to fully load (skeleton loader disappears)
    await page
      .locator(".skeleton-loader")
      .waitFor({ state: "hidden", timeout: 60_000 });

    // Step 6: Open the settings page
    const settingsLink = page.getByRole("link", {
      name: "Settings",
      exact: true,
    });
    await expect(settingsLink).toBeVisible({ timeout: 30_000 });
    await settingsLink.click();

    // It opens on its first tab, the package manager.
    await expect(page).toHaveURL(/\/settings\/package-manager/, {
      timeout: 10_000,
    });
    const settingsPage = page.getByRole("main");
    await expect(settingsPage).toBeVisible({ timeout: 10_000 });

    // Package Manager tab is selected by default — the "Installed" tab of
    // the two-tab layout is showing.
    await expect(
      settingsPage.getByRole("tab", { name: /^Installed/ }),
    ).toBeVisible({ timeout: 10_000 });

    // Step 7: Switch to the Available tab — triggers the lazy GET /packages
    // fetch against the registry.
    await settingsPage.getByRole("tab", { name: /^Available/ }).click();

    // Filter the list down to the published package. Match the placeholder
    // by prefix so the test keeps passing when the hint text is extended.
    const searchInput = page.locator(
      'input[placeholder^="Search available packages"]',
    );
    await expect(searchInput).toBeVisible({ timeout: 10_000 });
    await searchInput.click();
    await searchInput.fill("test-package");

    // The row appears once the registry fetch resolves. Install via the row's
    // 3-dot dropdown (more reliable than button-in-card selectors).
    const availablePackageRow = settingsPage
      .locator("li")
      .filter({ has: page.locator('h3:has-text("test-package-vetra")') });
    await expect(availablePackageRow).toBeVisible({ timeout: 30_000 });

    // The row has two buttons: a version picker (first) and the 3-dot menu
    // (last, top-right). We need the latter.
    const availableRowDotsButton = availablePackageRow.locator("button").last();
    await availableRowDotsButton.click();
    const installMenuItem = page.getByText("Install", { exact: true });
    await expect(installMenuItem).toBeVisible({ timeout: 10_000 });
    await installMenuItem.click();

    // Wait for installation to complete
    await page.waitForTimeout(5000);

    // Step 8: Close the settings page, back to where it was opened
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).not.toHaveURL(/\/settings/, { timeout: 10_000 });

    // Step 9: Create a new local drive
    const createDriveButton = page.getByText("Create New Drive");
    await expect(createDriveButton).toBeVisible({ timeout: 10_000 });
    await createDriveButton.click();

    // Wait for the add drive dialog
    const addDriveDialog = page.getByRole("dialog");
    await expect(addDriveDialog).toBeVisible({ timeout: 10_000 });

    // Consumer preview is a production build (studioMode off), so vetra isn't
    // loaded and "Drive Explorer App" is the only bundled app / default.
    await expect(addDriveDialog.getByText("Drive Explorer App")).toBeVisible({
      timeout: 5_000,
    });

    // Fill in drive name
    const driveNameInput = page.locator('input[placeholder="Drive name"]');
    await expect(driveNameInput).toBeVisible({ timeout: 5_000 });
    await driveNameInput.fill("Test Drive");

    // Click Create
    const createDriveSubmit = page.getByRole("button", {
      name: "Create new drive",
    });
    await expect(createDriveSubmit).toBeEnabled({ timeout: 5_000 });
    await createDriveSubmit.click();

    // Wait for drive to be created
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(2000);

    // Step 10: creating a drive navigates straight into it (the URL segment
    // is the drive's slug, which for a fresh local drive is its id)
    await expect(page).toHaveURL(/\/d\/[^/?]+/, { timeout: 10_000 });
    await page.waitForLoadState("domcontentloaded");

    // Step 11: Create a document of the installed package type via the
    // "Create New Document" modal.
    const createDocumentButton = page.getByRole("button", {
      name: "Create New Document",
    });
    await expect(createDocumentButton).toBeVisible({ timeout: 30_000 });
    await createDocumentButton.click();

    const dialog = page.getByRole("dialog");

    // Fill in document name in the create document dialog
    const docNameInput = dialog.locator('input[placeholder="Document name"]');
    await expect(docNameInput).toBeVisible({ timeout: 10_000 });
    await docNameInput.fill("TestTodoDoc");

    // Pick the ToDoDocument type from the select
    await dialog.getByText("Select document type…", { exact: true }).click();
    await dialog
      .getByText(/To\s*Do\s*Document/i)
      .first()
      .click();

    const createDocButton = dialog.getByRole("button", {
      name: "Create",
      exact: true,
    });
    await expect(createDocButton).toBeEnabled({ timeout: 5_000 });
    await createDocButton.click();

    // Wait for document to be created and editor to load
    await page.waitForLoadState("domcontentloaded");

    // Step 12: Verify the document was created and the editor loaded
    // The URL should contain a document path
    expect(page.url()).toContain("/d/");

    // Verify the page has meaningful content (editor rendered)
    const docHeading = page.getByRole("heading", { name: "TestTodoDoc" });
    await expect(docHeading).toBeVisible({ timeout: 30_000 });

    // Hand the context off to the next serial test so it can continue inside
    // the same Connect session (installed package, drive, etc.). afterAll
    // closes both.
    consumerContext = context;
    consumerPage = page;
  } catch (err) {
    // Only close on failure so the next test still has a working session.
    await closeContext(context);
    throw err;
  }
});

test("Change registry URL at runtime and install from new registry", async () => {
  test.skip(reactorWorkerModeRequested(), SKIP_IN_WORKER_MODE);
  test.setTimeout(10 * 60 * 1000); // 10 minutes for republish + UI flow

  // Continuation of the previous test — reuse its browser context so the
  // already-installed test-package-vetra (from the previous test) is present
  // in localStorage. We uninstall it via the UI first, then point the runtime
  // config at a fresh registry on a different port and install again.
  if (!consumerPage || !consumerContext) {
    throw new Error(
      "Consumer browser session not initialised — previous test must have failed",
    );
  }
  const page = consumerPage;

  // -------------------------------------------------------------------
  // Step 1: Uninstall test-package-vetra via the Package Manager UI
  // -------------------------------------------------------------------
  console.log("Uninstalling test-package-vetra via the Package Manager UI...");

  const settingsLink = page.getByRole("link", {
    name: "Settings",
    exact: true,
  });
  await expect(settingsLink).toBeVisible({ timeout: 30_000 });
  await settingsLink.click();

  await expect(page).toHaveURL(/\/settings\/package-manager/, {
    timeout: 10_000,
  });
  const settingsPage = page.getByRole("main");
  await expect(settingsPage).toBeVisible({ timeout: 10_000 });

  // The Package Manager opens on the "Installed" tab by default and its rows
  // are always in the DOM. Click the tab to make the precondition explicit.
  const installedTab = settingsPage.getByRole("tab", { name: /^Installed/ });
  await expect(installedTab).toBeVisible({ timeout: 10_000 });
  await installedTab.click();

  // Find the installed package row by its <h3>name and open its dropdown.
  const installedRow = settingsPage
    .locator("li")
    .filter({ has: page.locator('h3:has-text("test-package-vetra")') });
  await expect(installedRow).toBeVisible({ timeout: 30_000 });

  // The row's 3-dot menu button opens the dropdown that carries the
  // "Uninstall" menu item. Target it by accessible name: the row also
  // carries a version-picker button once its registry metadata has loaded,
  // so "first button" is no longer unambiguous.
  const rowDotsButton = installedRow.getByRole("button", {
    name: "Package actions",
  });
  await rowDotsButton.click();
  const uninstallMenuItem = page.getByText("Uninstall", { exact: true });
  await expect(uninstallMenuItem).toBeVisible({ timeout: 10_000 });
  await uninstallMenuItem.click();

  // Toast confirms the BrowserPackageManager.removePackage() cleared the
  // localStorage entry — without this clean state, a subsequent boot under a
  // different registry URL would attempt to re-hydrate the old install and
  // 404 against the dead URL.
  await expect(page.getByText(/uninstalled successfully/i)).toBeVisible({
    timeout: 10_000,
  });

  // Close the settings page, back to where it was opened.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page).not.toHaveURL(/\/settings/, { timeout: 10_000 });

  // -------------------------------------------------------------------
  // Step 2: Stop the registry on :8080 and restart it on :8081 using the
  //         SAME storage + cdn cache directories so the package published
  //         in the previous test is still available on the new port. No
  //         republish needed — this is just an operator-facing URL change.
  // -------------------------------------------------------------------
  console.log("Stopping registry on :8080...");
  const testDir = process.cwd();
  const registryStoragePath = path.join(testDir, ".registry-storage");
  const registryCdnCachePath = path.join(testDir, ".registry-cdn-cache");
  if (registryProcess) {
    await stopRegistryAndWait(registryProcess);
    registryProcess = undefined;
  }

  console.log(`Restarting registry on :${NEW_REGISTRY_PORT} (same storage)...`);
  registryProcess = await restartRegistryOnPort(
    NEW_REGISTRY_PORT,
    registryStoragePath,
    registryCdnCachePath,
  );

  // -------------------------------------------------------------------
  // Step 4a: Edit consumer's dist powerhouse.config.json at runtime
  // -------------------------------------------------------------------
  // The preview server is static (vite preview); a browser refresh re-reads
  // the file from disk, so changing it here is enough — no server restart.
  console.log(
    `Editing consumer dist powerhouse.config.json → packageRegistryUrl=${NEW_REGISTRY_URL}`,
  );
  const consumerDistDir = path.join(
    getConsumerProjectPath(),
    ".ph",
    "connect-build",
    "dist",
  );
  const consumerDistConfig = path.join(
    consumerDistDir,
    "powerhouse.config.json",
  );
  const distConfigOriginal = fs.readFileSync(consumerDistConfig, "utf-8");
  const distConfigParsed = JSON.parse(distConfigOriginal) as Record<
    string,
    unknown
  >;
  distConfigParsed.packageRegistryUrl = NEW_REGISTRY_URL;
  fs.writeFileSync(
    consumerDistConfig,
    JSON.stringify(distConfigParsed, null, 2),
  );

  // -------------------------------------------------------------------
  // Step 4b: Allow the new origin in the dist HTML's Content-Security-Policy
  // -------------------------------------------------------------------
  // CRITICAL: the meta CSP in dist/index.html is stamped at BUILD time with
  // the build-time `packageRegistryUrl` baked into its `script-src` list.
  // Changing `packageRegistryUrl` in the JSON config at runtime tells the
  // SPA's package manager to fetch from the new origin, but the browser
  // blocks the dynamic `import()` of `${cdnUrl}/<pkg>/browser/index.js`
  // with: "Refused to load the script ... violates Content Security Policy
  // directive script-src 'self' ... http://localhost:8080".
  // For the runtime URL change to actually work, the new origin has to be
  // allowlisted in the CSP too. Test this end-to-end by appending it here.
  console.log(`Allowlisting ${NEW_REGISTRY_URL} in dist/index.html CSP...`);
  const consumerDistIndex = path.join(consumerDistDir, "index.html");
  const distIndexOriginal = fs.readFileSync(consumerDistIndex, "utf-8");
  const distIndexPatched = distIndexOriginal.replace(
    "http://localhost:8080",
    `http://localhost:8080 ${NEW_REGISTRY_URL}`,
  );
  if (distIndexPatched === distIndexOriginal) {
    throw new Error(
      "Could not find http://localhost:8080 in dist/index.html CSP — " +
        "the CSP-stamping logic in builder-tools/connect-utils may have changed.",
    );
  }
  fs.writeFileSync(consumerDistIndex, distIndexPatched);

  // -------------------------------------------------------------------
  // Step 5: Refresh — same preview server, new packageRegistryUrl
  // -------------------------------------------------------------------
  console.log("Refreshing browser to pick up new registry URL...");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .locator(".skeleton-loader")
    .waitFor({ state: "hidden", timeout: 60_000 });

  // -------------------------------------------------------------------
  // Diagnostics: capture console errors + 8081 network responses so a
  // failure in step 6 surfaces the actual cause (CORS, 404, JS eval
  // error, etc.) instead of just "count didn't increment".
  // -------------------------------------------------------------------
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      console.log(`[browser:${msg.type()}] ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => {
    console.log(`[browser:pageerror] ${err.message}`);
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.includes(`:${NEW_REGISTRY_PORT}`)) {
      console.log(`[browser:net] ${res.status()} ${url}`);
    }
  });

  // -------------------------------------------------------------------
  // Step 5c: Drop the service worker + its precache so the patched
  //          index.html (with the new CSP) is actually served.
  // -------------------------------------------------------------------
  // The consumer build ships Connect's offline/PWA service worker (Workbox
  // generateSW — see builder-tools connect-utils/vite-plugins/pwa.ts), which
  // precached index.html on the first load. The reload above is therefore
  // served from that precache — including the old build-time CSP that only
  // allowlists :8080 — so the dynamic import() of the package module from
  // the new registry would be CSP-blocked. A real registry-URL change ships
  // as a rebuild: `ph connect build` regenerates service-worker.js with a
  // fresh precache revision for index.html, and clients pick it up through
  // the update prompt. Hand-editing dist files as this test does is
  // invisible to the installed worker — service-worker.js's bytes (and its
  // build-time index.html revision) are unchanged, so no update is ever
  // detected and the stale precache is served forever. Simulate the
  // fresh-client-after-redeploy instead: unregister the worker, clear its
  // caches, and reload straight from the (patched) server.
  console.log("Resetting service worker to pick up patched dist files...");
  await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .locator(".skeleton-loader")
    .waitFor({ state: "hidden", timeout: 60_000 });

  // -------------------------------------------------------------------
  // Step 6: Install test-package-vetra from the new registry via the
  //          "Available" tab row dropdown menu (same pattern as uninstall).
  // -------------------------------------------------------------------
  console.log(
    "Installing test-package-vetra from new registry via the Available tab dropdown...",
  );
  await expect(settingsLink).toBeVisible({ timeout: 30_000 });
  await settingsLink.click();
  await expect(settingsPage).toBeVisible({ timeout: 10_000 });

  // Switch to the Available tab — triggers the lazy GET /packages fetch
  // against the NEW registry; the republished package shows up (not installed).
  const availableTab = settingsPage.getByRole("tab", { name: /^Available/ });
  await expect(availableTab).toBeVisible({ timeout: 30_000 });
  await availableTab.click();

  const availableRow = settingsPage
    .locator("li")
    .filter({ has: page.locator('h3:has-text("test-package-vetra")') });
  await expect(availableRow).toBeVisible({ timeout: 30_000 });

  // The row has TWO buttons: a "latest" version picker (first) and the
  // 3-dot dropdown menu (last, top-right). We need the latter — first()
  // would open the version picker instead of the menu.
  const availableDotsButton = availableRow.locator("button").last();
  await availableDotsButton.click();
  const installMenuItem = page.getByText("Install", { exact: true });
  await expect(installMenuItem).toBeVisible({ timeout: 10_000 });
  await installMenuItem.click();

  // -------------------------------------------------------------------
  // Step 7: Verify the install succeeded against the new registry
  // -------------------------------------------------------------------
  // Installed count rose: before install it's 2 (Common, Local) — Vetra isn't
  // loaded in a production build (studioMode off) — so after install it's 3.
  await expect(
    settingsPage.getByRole("tab", { name: /^Installed \(3\)/ }),
  ).toBeVisible({ timeout: 60_000 });
});

// Helper Functions

// A worker can show edits before Switchboard receives them. Read the selected
// document on the server before reloading the page or closing its context.
async function expectSavedSpecification(
  page: Page,
  expected: Record<string, unknown>,
) {
  const id = await page.evaluate(() => window.ph?.selectedNodeId);
  if (!id) throw new Error("No selected specification");
  const switchboard = new GraphQLReactorClient({
    url: `${REACTOR_URL}/graphql`,
    realtime: false,
  });
  try {
    await expect(async () => {
      const saved = await switchboard.get(id);
      expect(saved).toMatchObject({ state: { global: expected } });
    }).toPass({ timeout: 30_000 });
  } finally {
    switchboard.dispose();
  }
}

async function setupDocument(
  page: Page,
  data: DocumentBasicData,
): Promise<void> {
  await navigateToVetraDrive(page);
  await createDocumentAndFillBasicData(
    page,
    specificationName(DOCUMENT_NAME),
    data,
  );

  await expectSavedSpecification(page, {
    id: data.documentType,
    description: data.description,
  });

  // Reopen the saved specification to check persistence independently of generation.
  await waitForAppReady(page);
  await page.reload();
  await waitForAppReady(page);
  await expect(page.getByPlaceholder("Document Type")).toHaveValue(
    data.documentType,
    { timeout: 30000 },
  );
  await expect(
    page.getByPlaceholder("Describe your document to others"),
  ).toHaveValue(data.description);
  await expect(page.locator(".cm-content").first()).toContainText(
    "ToDoDocumentState",
  );
  await expect(page.locator(".cm-content").last()).toContainText(
    "DeleteTodoItemInputInput",
  );
}
