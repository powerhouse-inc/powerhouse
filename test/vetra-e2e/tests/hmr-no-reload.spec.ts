import { expect, test } from "./helpers/fixtures.js";
import { DESCRIBE_TIMEOUT, LONG_VISIBLE_TIMEOUT } from "./helpers/timeouts.js";
import { navigateToVetraDrive, specifications } from "./helpers/document.js";
import { readFileSync, writeFileSync } from "node:fs";

test.describe.configure({ mode: "serial", timeout: DESCRIBE_TIMEOUT });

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

test("should not trigger a page reload when editing the manifest", async ({
  page,
}) => {
  await navigateToVetraDrive(page);
  await specifications(page)
    .getByRole("button", { name: "Add the package document" })
    .click();
  const category = page.locator("select#package-category");
  await expect(category).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
  await category.selectOption("Governance");

  // Editing a specification no longer writes to the project. Exercise the
  // manifest watcher with the same change a generator would make.
  const path = "powerhouse.manifest.json";
  const original = readFileSync(path, "utf8");
  try {
    const manifest = {
      ...(JSON.parse(original) as Record<string, unknown>),
      category: "Governance",
    };
    writeFileSync(path, JSON.stringify(manifest, null, 2));
    const reloaded = await page.waitForEvent("load", { timeout: 5000 }).then(
      () => true,
      () => false,
    );
    expect(reloaded).toBe(false);
    await expect(category).toHaveValue("Governance");
  } finally {
    writeFileSync(path, original);
  }
});
