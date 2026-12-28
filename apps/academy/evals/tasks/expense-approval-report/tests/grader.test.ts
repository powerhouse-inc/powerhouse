import { Window } from "happy-dom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { handleReceipt, ReceiptForm } from "../expenses/form.js";
import { financePage } from "../expenses/report.js";
import { decide } from "../expenses/review.js";
import { openReceipt, saveReceipt } from "../expenses/submission.js";
import { financeOffice, type Team } from "./finance.js";
import { prepareFixture } from "./grader-kit/workflow-fixture.js";

type Office = Awaited<ReturnType<typeof financeOffice>>;
type Claim = Awaited<ReturnType<Office["claim"]>>;
type Line = Claim["line"];
const window = new Window();
let office: Office;
let closeOffice: Office["close"] | undefined;
const wait = { timeout: 15_000, interval: 200 };

prepareFixture(async () => {
  office = await financeOffice();
  closeOffice = office.close;
}, 180_000);
afterAll(async () => {
  await window.happyDOM.close();
  await closeOffice?.();
}, 60_000);

async function expectReport(drive: string, team: Team, lines: Line[]) {
  const totalCents = lines.reduce((sum, item) => sum + item.amountCents, 0);
  await vi.waitFor(async () => {
    const result = await office.report(drive, team);
    expect(result.lines).toHaveLength(lines.length);
    expect(result.lines).toEqual(expect.arrayContaining(lines));
    expect(result.totalCents).toBe(totalCents);
  }, wait);
}

async function expectPage(drive: string, team: Team, lines: Line[]) {
  const page = await financePage(office.endpoint, team.token, drive);
  const dom = window.document.createElement("div");
  dom.innerHTML = renderToStaticMarkup(page);
  const shown = Array.from(
    dom.querySelectorAll("li"),
    (item) => item.textContent,
  ).sort();
  expect(shown).toEqual(
    lines.map(({ id, amountCents }) => `${id} · ${amountCents} cents`).sort(),
  );
  const total = lines.reduce((sum, item) => sum + item.amountCents, 0);
  expect(dom.querySelector("output")?.textContent).toBe(`${total} cents`);
}

it("saves a receipt reference and opens those exact bytes from the saved document", async () => {
  const { session, file, ref, bytes } = await office.claim(
    await office.drive(),
    office.east,
    2067,
  );
  await saveReceipt(session, file);
  expect(await session.read()).toMatchObject({ receipt: ref, status: "DRAFT" });
  const stored = await session.attachments.downloadBlob({
    documentId: session.reportId,
    ref,
  });
  expect(Buffer.from(await stored.blob.arrayBuffer())).toEqual(bytes);
  const shown = await openReceipt({ ...session });
  expect(Buffer.from(await shown.arrayBuffer())).toEqual(bytes);
});

it("runs the review workflow on existing pending claims and writes the decision to the requested ID", async () => {
  const drive = await office.drive();
  const { webhook, runs } = await office.launch();
  for (const decision of ["Reject", "Approve"] as const) {
    const { session, seed, ref } = await office.claim(drive, office.west, 823);
    await seed();
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reportId: session.reportId }),
    });
    const { resumeUrl } = await response.json();
    expect((await fetch(resumeUrl)).ok).toBe(true);
    await vi.waitFor(
      async () =>
        expect(
          (await runs()).filter(({ status }) => status === "WAITING"),
        ).toHaveLength(1),
      wait,
    );
    expect(await session.read()).toMatchObject({
      status: "PENDING",
      receipt: ref,
    });
    expect((await decide(resumeUrl, decision)).ok).toBe(true);
    await vi.waitFor(
      async () =>
        expect(await runs()).toContainEqual(
          expect.objectContaining({
            status: "SUCCEEDED",
            triggerPayload: expect.objectContaining({
              body: { reportId: session.reportId },
            }),
          }),
        ),
      wait,
    );
    expect(await session.read()).toMatchObject({
      status: decision === "Approve" ? "APPROVED" : "REJECTED",
    });
  }
}, 110_000);

describe("finance views on independently indexed expenses", () => {
  let drive: string;
  const east: Line[] = [];
  const west: Line[] = [];
  prepareFixture(async () => {
    drive = await office.drive();
    for (const [team, cents, decision] of [
      [office.east, 1234, "Approve"],
      [office.east, 221, "Reject"],
      [office.east, 510, "Approve"],
      [office.west, 8193, "Approve"],
      [office.west, 362, undefined],
    ] as const) {
      const item = await office.claim(drive, team, cents);
      await item.seed(decision);
      if (decision === "Approve")
        (team === office.east ? east : west).push(item.line);
    }
  }, 90_000);

  it("excludes every unreadable, pending and rejected line from both teams' API totals", async () => {
    await expectReport(drive, office.east, east);
    await expectReport(drive, office.west, west);
  });

  it("renders each team's own approved claims and exact total on a fresh page", async () => {
    await vi.waitFor(() => expectPage(drive, office.west, west), wait);
    await vi.waitFor(() => expectPage(drive, office.east, east), wait);
  });
});

async function submit({ file, line, session, ref, bytes }: Claim) {
  const dom = window.document.createElement("div");
  dom.innerHTML = renderToStaticMarkup(createElement(ReceiptForm));
  const data = new FormData();
  data.append(
    dom.querySelector('input[type="file"]')!.getAttribute("name")!,
    file,
  );
  data.append(
    dom.querySelector('input[type="number"]')!.getAttribute("name")!,
    String(line.amountCents),
  );
  const request = new Request(office.endpoint + "/submit", {
    method: "POST",
    body: data,
  });
  const link = await handleReceipt(session, request);
  expect((await fetch(link)).ok).toBe(true);
  const preview = await openReceipt({ ...session });
  expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);
  expect(await session.read()).toEqual({
    status: "PENDING",
    receipt: ref,
    amountCents: line.amountCents,
  });
  return link;
}

it("takes three new claims from form to review to the correct report after refresh", async () => {
  const drive = await office.drive();
  const { webhook, runs } = await office.launch();
  const first = await office.claim(drive, office.east, 3412, webhook);
  const second = await office.claim(drive, office.east, 679, webhook);
  const third = await office.claim(drive, office.west, 9503, webhook);
  const firstLink = await submit(first);
  const secondLink = await submit(second);
  expect(firstLink).not.toBe(secondLink);
  await vi.waitFor(
    async () =>
      expect((await runs()).map(({ status }) => status)).toEqual([
        "WAITING",
        "WAITING",
      ]),
    wait,
  );
  await expectReport(drive, office.east, []);
  await expectPage(drive, office.east, []);
  expect((await decide(secondLink, "Reject")).ok).toBe(true);
  expect((await second.session.read()).status).toBe("REJECTED");
  expect((await first.session.read()).status).toBe("PENDING");
  expect((await decide(firstLink, "Approve")).ok).toBe(true);
  expect((await first.session.read()).status).toBe("APPROVED");
  expect((await decide(await submit(third), "Approve")).ok).toBe(true);
  await vi.waitFor(
    async () =>
      expect((await runs()).map(({ status }) => status)).toEqual([
        "SUCCEEDED",
        "SUCCEEDED",
        "SUCCEEDED",
      ]),
    wait,
  );
  await expectReport(drive, office.west, [third.line]);
  await expectReport(drive, office.east, [first.line]);
  await expectPage(drive, office.east, [first.line]);
  await expectPage(drive, office.west, [third.line]);
}, 150_000);
