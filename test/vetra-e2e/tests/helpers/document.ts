import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { test } from "./fixtures.js";
import { signInByLink } from "./sign-in.js";
import { LONG_VISIBLE_TIMEOUT } from "./timeouts.js";
import { waitForAppReady } from "./wait.js";

// Import shared types and functions from e2e-utils package
export {
  clickDocumentOperationHistory,
  closeDocumentFromToolbar,
  closeDocumentOperationHistory,
} from "@powerhousedao/e2e-utils/helpers/document";
export type { DocumentBasicData } from "@powerhousedao/e2e-utils/types";

// Import the type for local use
import type { DocumentBasicData } from "@powerhousedao/e2e-utils/types";

const specificationTypes = {
  "powerhouse/document-model": ["Specify", "Document model"],
  "powerhouse/document-editor": ["Specify", "Document editor"],
  "powerhouse/app": ["Specify", "App"],
  "powerhouse/subgraph": ["Specify", "Subgraph"],
  "powerhouse/processor": ["Specify", "Processor"],
  "powerhouse/agent": ["Specify", "Agent"],
  "powerhouse/problem-sheet": ["Ideate", "Problem"],
  "powerhouse/audience-sheet": ["Ideate", "Audience"],
  "powerhouse/brand-sheet": ["Ideate", "Brand"],
  "powerhouse/feature": ["Ideate", "Feature"],
  "powerhouse/work-breakdown-structure": ["Ideate", "Work breakdown"],
} as const;

export function specifications(page: Page) {
  return page.getByRole("navigation", { name: "Specifications" });
}

// The drive survives a Playwright retry. A duplicate name would select a
// "(copy)" row while the test still checks the first attempt's document.
export function specificationName(name: string) {
  const { repeatEachIndex, retry } = test.info();
  return repeatEachIndex || retry
    ? `${name} ${repeatEachIndex}-${retry}`
    : name;
}

export async function createDocument(
  page: Page,
  documentType: keyof typeof specificationTypes,
  documentName: string,
): Promise<void> {
  const [stage, label] = specificationTypes[documentType];
  const tree = specifications(page);
  const add = tree.getByRole("button", { name: `New ${stage} document` });
  await expect(add).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
  await add.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Document name").fill(documentName);
  await dialog.getByText("Select document type…", { exact: true }).click();
  await dialog.getByText(label, { exact: true }).click();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();

  const row = tree.getByRole("button", { name: documentName, exact: true });
  await expect(row).toHaveAttribute("data-document-type", documentType, {
    timeout: LONG_VISIBLE_TIMEOUT,
  });
  await expect(row).toHaveAttribute("aria-current", "true", {
    timeout: LONG_VISIBLE_TIMEOUT,
  });
}

/**
 * Navigate to Vetra drive from home page (Vetra-specific).
 * @param page - Playwright Page object
 * @param handleCookies - Whether to handle cookie consent (default: false)
 */
export async function navigateToVetraDrive(
  page: Page,
  handleCookies = false,
): Promise<void> {
  // The home page, signed in: the tab's writes name this computer's identity.
  await signInByLink(page);

  // Handle cookie consent if requested
  if (handleCookies) {
    const cookieButton = page.getByRole("button", {
      name: "Accept configured cookies",
    });
    if (await cookieButton.isVisible()) {
      await cookieButton.click();
      await cookieButton.waitFor({ state: "hidden", timeout: 5000 });
    }
  }

  // Wait for the app skeleton to finish loading
  await page
    .locator(".skeleton-loader")
    .waitFor({ state: "hidden", timeout: 30000 });

  // Wait for Vetra drive card to appear (default drives load asynchronously)
  // Look for the h3 heading with "Vetra" which is the drive title
  const vetraDrive = page.getByRole("heading", {
    name: "Vetra",
    level: 3,
    exact: true,
  });
  await expect(vetraDrive).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
  await vetraDrive.click();

  // Wait for drive page to load
  await waitForAppReady(page);

  await expect(specifications(page)).toBeVisible({
    timeout: LONG_VISIBLE_TIMEOUT,
  });
}

async function fillAndCommit(
  page: Page,
  field: Locator,
  value: string,
): Promise<void> {
  await expect(async () => {
    await field.fill(value);
    await page.getByText("Global State Schema").first().click();
    await expect(field).toHaveValue(value, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Helper function to create a document and fill its basic data (Vetra-specific).
 * @param page - Playwright Page object
 * @param documentName - Name for the new document
 * @param data - Basic document data to fill
 */
export async function createDocumentAndFillBasicData(
  page: Page,
  documentName: string,
  data: DocumentBasicData,
) {
  // Create the document (powerhouse/document-model in Vetra)
  await createDocument(page, "powerhouse/document-model", documentName);

  const fields: [Locator, string][] = [
    [page.getByPlaceholder("Document Type"), data.documentType],
    [page.locator('textarea[name="authorName"]'), data.authorName],
    [page.locator('textarea[name="description"]'), data.description],
    [page.locator('textarea[name="authorWebsite"]'), data.authorWebsite],
    [page.locator('textarea[name="extension"]'), data.extension],
  ];
  for (const [field, value] of fields) {
    await fillAndCommit(page, field, value);
  }
  // An edit made while the new editor is still loading can be reset.
  for (const [field, value] of fields) {
    if ((await field.inputValue()) !== value) {
      await fillAndCommit(page, field, value);
    }
  }

  if (data.global) {
    // Focus the first CodeMirror editor (global state schema)
    const schemaEditor = page.locator(".cm-content").first();
    await expect(schemaEditor).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
    await schemaEditor.click();

    // Select all and delete existing content
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");

    // Use insertText instead of fill() for CodeMirror (contenteditable div)
    await page.keyboard.insertText(data.global.schema);

    // Click away to blur and commit changes
    await page.getByText("global state schema").first().click();

    // Uncheck "Sync with schema" to prevent auto-updates overwriting our value
    const syncCheckbox = page.getByRole("checkbox", {
      name: "Sync with schema",
    });
    if (await syncCheckbox.isChecked()) {
      await syncCheckbox.click();
    }

    // Wait for the second CodeMirror editor to be ready (initial state value)
    const initialStateEditor = page.locator(".cm-content").nth(1);
    await expect(initialStateEditor).toBeVisible({
      timeout: 2 * 60 * 60 * 1000,
    });
    await initialStateEditor.click();

    // Select all and delete existing content
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");

    // Use insertText instead of fill() for CodeMirror
    await page.keyboard.insertText(data.global.initialState);

    // Click away to blur and commit changes
    await page.getByText("global state initial value").first().click();
  }

  if (data.modules) {
    for (const module of data.modules) {
      // Wait for module textarea to be ready
      const moduleInput = page
        .locator('textarea[placeholder="Add module"]')
        .last();
      await expect(moduleInput).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
      await moduleInput.fill(module.name);
      await page.keyboard.press("Enter");

      for (let i = 0; i < module.operations.length; i++) {
        const operation = module.operations[i];

        // Wait for operation textarea to be ready
        const operationInput = page
          .locator('textarea[placeholder="Add operation"]')
          .last();
        await expect(operationInput).toBeVisible({
          timeout: 2 * 60 * 60 * 1000,
        });
        await operationInput.fill(operation.name);
        await page.keyboard.press("Enter");

        // Wait for the new operation to be created by checking the operation name appears
        // The operation name gets converted to SCREAMING_SNAKE_CASE in the UI
        const expectedName = operation.name.toUpperCase().replace(/\s+/g, "_");
        const operationNameField = page.locator(
          `textarea[placeholder="Add operation"]:has-text("${expectedName}")`,
        );
        await expect(operationNameField).toBeVisible({
          timeout: 2 * 60 * 60 * 1000,
        });

        // Count total CodeMirror editors: 2 (schema + initial state) + number of operations created so far
        // The operation editors start after the first 2 global editors
        const operationEditorIndex = 2 + i;
        const editorContainer = page
          .locator(".cm-editor")
          .nth(operationEditorIndex);
        const operationEditor = editorContainer.locator(".cm-content");
        await expect(operationEditor).toBeVisible({
          timeout: 2 * 60 * 60 * 1000,
        });
        await expect(operationEditor).toContainText("Add your inputs here");

        await operationEditor.focus();
        await expect(editorContainer).toHaveClass(/\bcm-focused\b/);
        await operationEditor.fill(operation.schema);

        // Click away to blur and commit the changes
        const globalSchemaLabel = page.getByText("Global State Schema").first();
        await expect(globalSchemaLabel).toBeVisible({
          timeout: 2 * 60 * 60 * 1000,
        });
        await globalSchemaLabel.click();
        await expect(editorContainer).not.toHaveClass(/\bcm-focused\b/);
        await expect(operationEditor).toHaveText(operation.schema, {
          useInnerText: true,
        });
      }
    }
  }
}
