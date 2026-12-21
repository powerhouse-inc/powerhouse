import {
  createDocument,
  navigateToVetraDrive,
  specificationName,
} from "./helpers/document.js";
import { expect, test } from "./helpers/fixtures.js";
import { DESCRIBE_TIMEOUT, LONG_VISIBLE_TIMEOUT } from "./helpers/timeouts.js";

// Run these tests serially to avoid conflicts with other tests
// that modify the shared Vetra drive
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

test("should create document of each supported type in Vetra drive", async ({
  page,
}) => {
  // Navigate to Vetra drive (cookies already handled via storageState)
  await navigateToVetraDrive(page);

  const documents = [
    [
      "powerhouse/document-model",
      "Test Document Model",
      page.getByPlaceholder("Document Type"),
    ],
    ["powerhouse/document-editor", "Test Editor", page.locator("#editor-name")],
    ["powerhouse/app", "Test App", page.locator("#app-name")],
    ["powerhouse/subgraph", "Test Subgraph", page.locator("#subgraph-name")],
    ["powerhouse/processor", "Test Processor", page.locator("#processor-name")],
    ["powerhouse/agent", "Test Agent", page.getByPlaceholder("Agent name")],
    [
      "powerhouse/problem-sheet",
      "Test Problem",
      page.getByText("Core Job", { exact: true }),
    ],
    [
      "powerhouse/audience-sheet",
      "Test Audience",
      page.getByRole("button", { name: "Add segment" }),
    ],
    [
      "powerhouse/brand-sheet",
      "Test Brand",
      page.getByPlaceholder("Product name"),
    ],
    [
      "powerhouse/feature",
      "Test Feature",
      page.getByPlaceholder("Feature name"),
    ],
    [
      "powerhouse/work-breakdown-structure",
      "Test Work",
      page.getByPlaceholder("Work breakdown structure name"),
    ],
  ] as const;

  for (const [type, name, editor] of documents) {
    await test.step(type, async () => {
      await createDocument(page, type, specificationName(name));
      await expect(editor).toBeVisible({ timeout: LONG_VISIBLE_TIMEOUT });
    });
  }
});
