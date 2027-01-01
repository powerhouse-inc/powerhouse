import {
  addFile,
  deleteNode,
  driveDocumentModelModule,
} from "@powerhousedao/shared/document-drive";
import { afterEach, describe, expect, it } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import {
  assertHistoryBindings,
  indexHistoryBinding,
  type HistoricalDisclosureRequest,
  type IndexHistoryPolicy,
  type RetrospectiveGrant,
} from "../../src/indexes/history/index.js";
import {
  activity,
  approval,
  audit,
  auditFields,
  count,
  create,
  currentDrive,
  cut,
  domainFields,
  eventDrive,
  fixture,
  permitted,
  policyFor,
  post,
} from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});
const retrospective: RetrospectiveGrant = {
  revision: "retrospective-1",
  history: "effective",
  fields: domainFields,
  audience: "staff",
  events: ["UPDATE_TASK"],
  from: "2026-01-01T00:00:00Z",
  until: "2026-02-01T00:00:00Z",
};
const unavailable = { code: "INDEX_UNAVAILABLE" };
const unsupported = { code: "INDEX_CAPABILITY_MISSING" };

describe("historical disclosure", () => {
  it("refuses missing policies, mismatched projections, missing purpose and cross-audience approval", () => {
    const base = policyFor([activity]);
    const approvalA = approval(activity);
    const valid = indexHistoryBinding(activity, base);
    expect(valid).toBeTruthy();
    expect(indexHistoryBinding(activity, { ...base, revision: "2" })).not.toBe(
      valid,
    );
    for (const policy of [
      undefined,
      { ...base, authorize: undefined },
      { ...base, revision: "" },
      { ...base, approvals: [] },
      { ...base, approvals: [approvalA, approvalA] },
      { ...base, approvals: [{ ...approvalA, purpose: "" }] },
      { ...base, approvals: [{ ...approvalA, audience: "other" }] },
      { ...base, approvals: [{ ...approvalA, fields: ["label"] }] },
    ])
      expect(() => assertHistoryBindings(activity, policy)).toThrow(
        expect.objectContaining(unsupported),
      );
    const wrong: IndexHistoryPolicy = policyFor([audit], {
      approvals: [{ ...approval(audit), mode: "recorded", retrospective }],
    });
    expect(() => assertHistoryBindings(audit, wrong)).toThrow(
      expect.objectContaining(unsupported),
    );
    const overlapping = policyFor([audit, activity], {
      approvals: [
        approval(audit),
        { ...approval(activity), audience: "audit" },
      ],
    });
    expect(() => assertHistoryBindings(audit, overlapping)).toThrow(
      expect.objectContaining(unsupported),
    );
    expect(() =>
      assertHistoryBindings(audit, policyFor([audit], { origin: "west" })),
    ).toThrow(expect.objectContaining(unsupported));
  });

  it("requires entitlement at each event before aggregation and rechecks pinned pages after revocation", async () => {
    let consent: ReadonlySet<number> = new Set([0, 2]);
    let gap = false;
    let active = true;
    const history = policyFor([activity, count], {
      authorize: (request) => ({
        ...permitted(request),
        current: active ? "allow" : "deny",
        entitlement: gap
          ? "unknown"
          : consent.has(request.position.index)
            ? "allow"
            : "deny",
      }),
    });
    host = await fixture([activity, count], history);
    const id = await create(host);
    for (const label of ["A", "B", "C"]) await post(host, id, label);
    const { read } = host;
    const first = await read.queryIndex(activity, {
      cut,
      snapshot: true,
      limit: 1,
    });
    expect(first.results.map((row) => row.key)).toEqual([["A"]]);
    expect((await read.queryIndex(count, { cut })).results[0].value.total).toBe(
      "2",
    );
    consent = new Set([1]);
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect(
      (await read.queryIndex(activity, { cut })).results.map((row) => row.key),
    ).toEqual([["B"]]);
    gap = true;
    await expect(read.queryIndex(count, { cut })).rejects.toMatchObject(
      unavailable,
    );
    active = false;
    expect((await read.queryIndex(activity, { cut })).results).toEqual([]);
  });

  it("keeps January history private on a March grant until an explicit, bounded retrospective approval", async () => {
    let current = true;
    let sensitive = false;
    const history = policyFor([activity, audit], {
      approvals: [
        { ...approval(activity), mode: "effective", retrospective },
        approval(audit),
      ],
      authorize: (request) => ({
        ...permitted(request),
        entitlement: "deny",
        current: current ? "allow" : "deny",
        content: sensitive ? "deny" : "allow",
        eventInstant:
          request.position.index === 0
            ? "2026-01-01T00:00:00Z"
            : "2026-02-01T00:00:00Z",
      }),
    });
    host = await fixture([activity, audit], history);
    const id = await create(host);
    await post(host, id, "January");
    await post(host, id, "February");
    const { read } = host;
    expect(
      (await read.queryIndex(activity, { cut })).results.map((row) => row.key),
    ).toEqual([["January"]]);
    expect((await read.queryIndex(audit, { cut })).results).toEqual([]);
    sensitive = true;
    expect((await read.queryIndex(activity, { cut })).results).toEqual([]);
    sensitive = false;
    current = false;
    expect((await read.queryIndex(activity, { cut })).results).toEqual([]);
  });

  it("allows the separately approved audit class only with present access and valid position evidence", async () => {
    const grant: RetrospectiveGrant = {
      ...retrospective,
      history: "recorded",
      audience: "audit",
      fields: auditFields,
    };
    let obsolete = false;
    const history = policyFor([audit, activity], {
      approvals: [
        { ...approval(audit), mode: "recorded", retrospective: grant },
        approval(activity),
      ],
      authorize: (request) => ({
        ...permitted(request),
        reference: obsolete ? "stale-position" : request.reference,
        entitlement: "deny",
      }),
    });
    host = await fixture([activity, audit], history);
    const id = await create(host);
    await post(host, id, "January");
    expect((await host.read.queryIndex(activity, { cut })).results).toEqual([]);
    expect(
      (await host.read.queryIndex(audit, { cut })).results[0].value.label,
    ).toBe("January");
    obsolete = true;
    await expect(host.read.queryIndex(audit, { cut })).rejects.toMatchObject(
      unavailable,
    );
  });

  it("binds current and event membership to different authorized drives with coordinated edge cuts", async () => {
    let originalDrive = "";
    let incomparable = false;
    const authorize = (request: HistoricalDisclosureRequest) => {
      const proof = permitted(request);
      return {
        ...proof,
        membership: {
          eventCut: proof.eventCut,
          revision: "edge-v1",
          ordering: incomparable
            ? ("incomparable" as const)
            : ("coordinated" as const),
          path:
            request.containers.driveId === originalDrive
              ? ("allow" as const)
              : ("deny" as const),
        },
      };
    };
    const history = policyFor([currentDrive, eventDrive], { authorize });
    const builder = new ReactorBuilder().withDocumentModelSources([
      driveDocumentModelModule,
    ]);
    host = await fixture([currentDrive, eventDrive], history, builder);
    const { read, write } = host;
    const a = await write.drives.create({ global: { name: "A" } });
    const b = await write.drives.create({ global: { name: "B" } });
    await a.readable;
    await b.readable;
    originalDrive = a.documentId;
    const id = await create(host);
    const file = () =>
      addFile({ id, name: "Assignment", documentType: "test/assignment" });
    await (
      await write.execute(a.documentId, "main", [file()])
    ).readable;
    await post(host, id, "A event");
    await (
      await write.execute(a.documentId, "main", [deleteNode({ id })])
    ).readable;
    await (
      await write.execute(b.documentId, "main", [file()])
    ).readable;
    const inA = { cut, driveId: a.documentId };
    const inB = { cut, driveId: b.documentId };
    expect((await read.queryIndex(currentDrive, inA)).results).toEqual([]);
    expect(
      (await read.queryIndex(currentDrive, inB)).results.map((row) => row.key),
    ).toEqual([["A event"]]);
    expect(
      (await read.queryIndex(eventDrive, inA)).results.map((row) => row.key),
    ).toEqual([["A event"]]);
    expect((await read.queryIndex(eventDrive, inB)).results).toEqual([]);
    incomparable = true;
    await expect(read.queryIndex(eventDrive, inA)).rejects.toMatchObject(
      unavailable,
    );
    await expect(
      read.queryIndex(eventDrive, { cut, driveId: "absent" }),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
  });
});
