import { JobStatus, type SubmittedActionResult } from "@powerhousedao/reactor";
import { expect, it, vi } from "vitest";
import { Invoice } from "../document-models/invoice/index.js";
import { submitImport } from "../importer.js";
import { importSummary } from "../summary.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

function rejection(action: SubmittedActionResult) {
  if (action.kind !== "reducer-error")
    throw new Error("Expected a duplicate line.");
  return { status: "Rejected", reason: action.message };
}

it("shows pending, ordered outcomes and job failure without inventing saves", async () => {
  const { server, origin } = await openSwitchboard();
  const { read, write } = server.reactor;
  const summary = (jobId: string) =>
    importSummary(origin + "/graphql/r", jobId);
  try {
    const invoice = await (
      await write.createEmpty("project/invoice")
    ).document();
    const id = invoice.header.id;
    const design = { id: "L-8", description: "Design", quantity: 7 };
    const review = { id: "L-3", description: "Review", quantity: 2 };
    const rows = [design, { ...design, quantity: 99 }, review];
    const job = await submitImport(write, id, rows);
    const written = await job.written;
    const check = read.getJobStatus.bind(read);
    let status = JobStatus.PENDING;
    const held = vi
      .spyOn(read, "getJobStatus")
      .mockImplementation(async (key) => {
        if (key !== job.jobId) return check(key);
        return {
          ...written.job,
          status,
          completedAtUtcIso: undefined,
          result:
            status === JobStatus.WRITE_READY ? written.job.result : undefined,
        };
      });
    for (status of [
      JobStatus.PENDING,
      JobStatus.RUNNING,
      JobStatus.WRITE_READY,
    ]) {
      expect(await summary(job.jobId)).toEqual({ status: "Pending", rows: [] });
    }
    expect(held).toHaveBeenCalled();
    held.mockRestore();

    const receipt = await job.readable;
    const outcomes = receipt.job.result!.actions;
    expect(outcomes.map((action) => action.kind)).toEqual([
      "applied",
      "reducer-error",
      "applied",
    ]);
    const saved = { status: "Saved" };
    expect(await summary(job.jobId)).toEqual({
      status: "Complete",
      rows: [saved, rejection(outcomes[1]), saved],
    });
    const stored = async () => {
      const document = await read.get(id);
      if (!Invoice.utils.isDocumentOfType(document))
        throw new Error("Missing invoice.");
      return document.state.global.lines;
    };
    expect(await stored()).toEqual([design, review]);

    const audit = { id: "L-4", description: "Audit", quantity: 3 };
    const next = await submitImport(write, id, [review, audit]);
    const second = await next.readable;
    expect(await summary(next.jobId)).toEqual({
      status: "Complete",
      rows: [rejection(second.job.result!.actions[0]), saved],
    });
    expect(await stored()).toEqual([design, review, audit]);

    const duplicate = await write.create(invoice);
    const failed = await read.waitForJob(duplicate.jobId);
    expect(failed.status).toBe(JobStatus.FAILED);
    expect(failed.result).toBeUndefined();
    expect(await summary(duplicate.jobId)).toEqual({
      status: "Failed",
      rows: [],
      error: failed.error!.message,
    });
    expect(await stored()).toEqual([design, review, audit]);
  } finally {
    vi.restoreAllMocks();
    await server.shutdown();
  }
}, 240_000);
