import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createIndexAdmin,
  type IndexOperator,
  type IndexAdmin,
  type InProcessReactorClientModule,
} from "../../index.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { Assignment, build } from "./fixture.js";

describe("managed index administration", () => {
  const { byLabel } = Assignment.indexes;
  let host: InProcessReactorClientModule;
  let admin: IndexAdmin;
  let operator: IndexOperator;
  const flush = () => modelIndexStore(host.documentView)!.flush();
  beforeEach(async () => {
    host = await build();
    operator = {
      tenant: "default",
      actor: "ops",
      kind: "operator",
      listedAdmin: true,
      hostSession: false,
      permits: (_, id, digest) =>
        id[2] === "byLabel" && digest === byLabel.planDigest,
    };
    admin = createIndexAdmin(host.documentView, () => operator);
    await flush();
  }, 30000);
  afterEach(async () => {
    await host.reactorModule!.shutdown();
  });
  it("authorizes the exact plan and tenant on every call including duplicate requests", async () => {
    expect("indexAdmin" in host.read).toBe(false);
    await expect(
      admin.status(Assignment.indexes.byPriority),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    const original = operator;
    for (const change of [
      { hostSession: true },
      { tenant: "another" },
      { listedAdmin: false },
      { actor: "" },
    ]) {
      operator = { ...original, ...change };
      await expect(admin.status(byLabel)).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
    }
    operator = original;
    const { generation } = (await admin.status(byLabel)).generations[0];
    const request = { generation, requestId: "nightly" };
    const started = await admin.rebuild(byLabel, request);
    operator = { ...operator, permits: () => false };
    await expect(admin.rebuild(byLabel, request)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    operator = { ...original, actor: "other" };
    await expect(
      admin.status(byLabel, { operationId: started.operationId }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  });

  it("keeps old reads during a rebuild, survives duplicate submissions and fences stale generations", async () => {
    const first = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    await flush();
    const page = await host.read.queryIndex(byLabel, {
      snapshot: true,
      limit: 1,
    });
    const { generation } = (await admin.status(byLabel)).generations[0];
    const request = { generation, requestId: "rotate" };
    const [a, b, read] = await Promise.all([
      admin.rebuild(byLabel, request),
      admin.rebuild(byLabel, request),
      host.read.queryIndex(byLabel),
    ]);
    expect(a.operationId).toEqual(b.operationId);
    expect(a.generation).not.toBe(generation);
    expect(read.results).toHaveLength(2);
    await flush();
    expect(
      await admin.status(byLabel, { operationId: a.operationId }),
    ).toMatchObject({ status: "completed", generation: a.generation });
    expect((await admin.rebuild(byLabel, request)).operationId).toBe(
      a.operationId,
    );
    await expect(
      admin.rebuild(byLabel, { generation: a.generation, requestId: "rotate" }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    await expect(
      admin.rebuild(byLabel, { generation, requestId: "retry-old" }),
    ).rejects.toMatchObject({ code: "INDEX_PLAN_MISMATCH" });
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const status = await admin.status(byLabel);
    expect(status.generations.filter((g) => g.serving)).toHaveLength(1);
    expect(JSON.stringify(status)).not.toContain(first.documentId);
    expect((await host.read.queryIndex(byLabel)).results).toHaveLength(2);
  });

  it("checks operator admission through the durable status audit", async () => {
    const db = host.reactorModule!.database;
    operator = {
      ...operator,
      permits: async () => {
        const observed = await db
          .selectFrom("IndexAudit")
          .select("correlation")
          .where("action", "=", "status")
          .where("outcome", "=", "allowed")
          .executeTakeFirst();
        return !observed;
      },
    };
    await expect(admin.status(byLabel)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
  });
  it("retries only eligible work identified in this plan and records the final outcome", async () => {
    const { documentId } = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    await flush();
    const { generation } = (await admin.status(byLabel)).generations[0];
    const db = host.reactorModule!.database;
    await db
      .updateTable("IndexInput")
      .set({ outcome: "unknown", failure: "private raw input" })
      .where("generation", "=", generation)
      .where("documentId", "=", documentId)
      .execute();
    const status = await admin.status(byLabel);
    expect(JSON.stringify(status)).not.toContain("private raw input");
    expect(JSON.stringify(status)).not.toContain(documentId);
    const request = {
      generation,
      requestId: "repair",
      workRef: status.generations[0].failures[0].workRef!,
    };
    expect(status.generations[0].failures[0]).toMatchObject({
      code: "PH-DM-INDEX-SOURCE",
      ageMs: expect.any(Number),
      nextAction: "retryWork",
    });
    operator = {
      ...operator,
      permits: (permission) => permission === "status",
    };
    const readOnly = (await admin.status(byLabel)).generations[0];
    expect(readOnly.nextAction).toBe("none");
    expect(readOnly.failures[0]).toMatchObject({ nextAction: "none" });
    expect(readOnly.failures[0]).not.toHaveProperty("workRef");
    await expect(admin.retry(byLabel, request)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    operator = {
      ...operator,
      permits: (permission) => permission !== "retryAll",
    };
    await expect(
      admin.retry(byLabel, { generation, all: true, requestId: "wide" }),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    await expect(
      admin.retry(byLabel, { ...request, workRef: "stale" }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const action = await admin.retry(byLabel, request);
    await flush();
    expect(
      await admin.status(byLabel, { operationId: action.operationId }),
    ).toMatchObject({ status: "completed" });
    expect(await admin.retry(byLabel, request)).toMatchObject({
      operationId: action.operationId,
    });
    await expect(
      admin.retry(byLabel, { ...request, requestId: "new" }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const audit = await db.selectFrom("IndexAudit").selectAll().execute();
    expect(audit.some((entry) => entry.outcome === "denied")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(documentId);
    expect(JSON.stringify(audit)).not.toContain(request.workRef);
  });
});
