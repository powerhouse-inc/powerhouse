import type { Page } from "@playwright/test";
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
const specificationTypes = {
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
