import { REACTOR_URL } from "../playwright.config.js";
import { expect, test } from "./helpers/fixtures.js";
import { signInByLink } from "./helpers/sign-in.js";
import { DESCRIBE_TIMEOUT } from "./helpers/timeouts.js";

test.describe.configure({ timeout: DESCRIBE_TIMEOUT });

/*
 * Access tokens (F3e part 2): a page signed in by link makes a token in
 * Settings, Access Tokens. Connect asks the switchboard for it (its device
 * grant), the server that serves the page approves it as this computer's
 * identity (`__ph/approve`), and the token is shown once. A tool that signs
 * nothing writes with it, as the person; withdrawn in the same tab, its
 * next request is refused.
 */

/** The token's label: the one asked for, then the switchboard's authority. */
const LABEL = `e2e script · ${new URL(REACTOR_URL).host}`;

const CREATE = JSON.stringify({
  query: "mutation { DocumentModel { createEmptyDocument { id } } }",
});

/** What a tool sends with the token: curl's request, by fetch. */
function writeWith(token: string) {
  return fetch(`${REACTOR_URL}/graphql`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: CREATE,
  });
}

test("a token made in Settings writes as the person until it is withdrawn there", async ({
  page,
}) => {
  await signInByLink(page);
  await page.goto("/settings");
  // The tab shows once the switchboard is found to issue tokens.
  const settings = page.getByRole("navigation", { name: "Settings" });
  await settings.getByRole("link", { name: "Access Tokens" }).click();
  await expect(
    page.getByRole("heading", { name: "Access Tokens", level: 2 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "New token" }).click();
  await page.getByLabel("Label").fill("e2e script");
  await page.getByLabel("Days").fill("1");
  await page.getByRole("button", { name: "Continue" }).click();

  // What the person allows, as the switchboard describes it (design 3.2).
  const consent = page.getByRole("region", { name: "Approve this token?" });
  await expect(consent).toContainText(
    "sign document changes as you; no administration",
  );
  // The label asked, then the switchboard's own name: it names its host.
  await expect(consent).toContainText(`"${LABEL}"`);
  await expect(consent).toContainText("this computer's pseudonym");
  await expect(consent).toContainText(
    "Approve only a code you started yourself in the last 10 minutes.",
  );
  await consent.getByRole("button", { name: "Approve" }).click();

  const shown = page.getByTestId("access-token-value");
  await expect(shown).toHaveText(/^phs_[0-9a-f]{32}_/, { timeout: 30_000 });
  const token = (await shown.textContent())!.trim();
  await expect(page.getByText(/curl -X POST/)).toContainText(
    `${REACTOR_URL}/graphql`,
  );

  const written = await writeWith(token);
  const body = (await written.json()) as {
    data?: { DocumentModel?: { createEmptyDocument?: { id?: string } } };
    errors?: unknown[];
  };
  expect(written.status).toBe(200);
  expect(body.errors, JSON.stringify(body.errors)).toBeUndefined();
  expect(body.data?.DocumentModel?.createEmptyDocument?.id).toBeTruthy();

  await page.getByRole("button", { name: "Done" }).click();
  await expect(shown).toHaveCount(0);
  const row = page.getByRole("button", { name: `Withdraw ${LABEL}` });
  await expect(row).toBeVisible();
  await row.click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(row).toHaveCount(0);

  const refused = await writeWith(token);
  expect(refused.status).toBe(401);
});
