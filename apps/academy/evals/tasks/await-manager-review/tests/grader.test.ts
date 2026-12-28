import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { afterAll, expect, it, vi } from "vitest";
import { decide, portalWorkflow, requestReview } from "../review/portal.js";
import { reviewEndpoint, workflowHost } from "./grader-kit/workflow-host.js";

let host: Awaited<ReturnType<typeof workflowHost>>;
let id: string;

prepareFixture(async () => {
  host = await workflowHost();
  id = await host.create("powerhouse/workflow", portalWorkflow());
}, 180_000);

afterAll(async () => {
  await host?.close();
}, 60_000);

it("keeps both reviews pending through link previews and resumes the right run for each decision", async () => {
  const webhook = await reviewEndpoint(host.url, id);
  const reviews = [];
  for (const reportId of ["claim-08", "claim-57"]) {
    const response = await requestReview(webhook, reportId);
    expect(response.status).toBe(200);
    const { resumeUrl } = await response.json();
    expect(new URL(resumeUrl).origin).toBe(host.origin);
    const runId = await vi.waitFor(
      async () => {
        const waiting = (await host.runs(id)).filter(
          (run) => !reviews.some((review) => review.runId === run.id),
        );
        expect(waiting).toMatchObject([
          { status: "WAITING", triggerPayload: { body: { reportId } } },
        ]);
        return waiting[0]!.id;
      },
      { timeout: 15_000, interval: 150 },
    );
    reviews.push({ reportId, resumeUrl, runId });
  }
  const [first, second] = reviews;
  expect(first!.resumeUrl).not.toBe(second!.resumeUrl);
  const preview = await fetch(first!.resumeUrl);
  expect(preview.status).toBe(200);
  expect(preview.headers.get("content-type")).toContain("text/html");
  expect(await preview.text()).toMatch(/<form\b/i);
  const pending = await host.runs(id);
  expect(pending.map((run) => run.status)).toEqual(["WAITING", "WAITING"]);

  for (const [request, decision] of [
    [second!, "Reject"],
    [first!, "Approve"],
  ] as const) {
    const answer = await decide(request.resumeUrl, decision);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      reportId: request.reportId,
      decision,
    });
    // A sync HTTP reply can precede the run journal's terminal update.
    await vi.waitFor(
      async () => {
        const journal = await host.runs(id);
        expect(journal).toHaveLength(2);
        expect(journal.find((run) => run.id === request.runId)).toMatchObject({
          status: "SUCCEEDED",
          triggerPayload: { body: { reportId: request.reportId } },
        });
        if (request === second)
          expect(journal.find((run) => run.id === first!.runId)?.status).toBe(
            "WAITING",
          );
      },
      { timeout: 15_000, interval: 150 },
    );
  }
}, 120_000);
