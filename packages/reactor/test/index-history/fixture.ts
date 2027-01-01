import {
  defineIndex,
  externalFacts,
  operations,
  ph,
  type IndexHandle,
} from "document-model";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { indexReaderOrigin } from "../../src/indexes/client.js";
import {
  readIndexHistory,
  type HistoricalDisclosureEvidence,
  type HistoricalDisclosureRequest,
  type IndexHistoryApproval,
  type IndexHistoryPolicy,
} from "../../src/indexes/history/index.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { captureRead, prepare } from "../../src/indexes/request.js";
import { Assignment, build } from "../indexes/fixture.js";

const declaration = {
  source: "operations",
  scope: "global",
  model: Assignment,
  events: { UPDATE_TASK: ["label", "priority"] },
  history: "effective",
  time: "timestampUtcMs",
  correction: "replay",
  membership: "current",
  purpose: "activity",
  audience: "staff",
} as const;
export const activity = defineIndex({
  name: "activity",
  sources: { e: operations(declaration) },
  query: ({ db }) => db.selectFrom("e").select(["e.label", "e.priority"]),
  key: ["label"],
});
export const audit = defineIndex({
  name: "audit",
  sources: {
    e: operations({
      ...declaration,
      history: "recorded",
      origin: "east",
      audience: "audit",
      events: { ...declaration.events, RETRACT: [], NOOP: [] },
    }),
  },
  query: ({ db }) =>
    db
      .selectFrom("e")
      .select([
        "e.label",
        "e.priority",
        "e.position",
        "e.logicalId",
        "e.disposition",
        "e.corrects",
        "e.correctedBy",
        "e.origin",
      ]),
  key: ["position"],
});
export const daily = defineIndex({
  name: "daily",
  sources: {
    e: operations({
      ...declaration,
      bucket: {
        calendar: "iso8601",
        timeZone: "Asia/Kathmandu",
        interval: "day",
        bounds: "[)",
        late: "replay",
      },
    }),
  },
  query: ({ db }) =>
    db
      .selectFrom("e")
      .select(["e.bucketStart", "e.bucketEnd", "e.eventTime", "e.label"]),
  key: ["bucketStart"],
});
export const count = defineIndex({
  name: "count",
  sources: { e: operations(declaration) },
  query: ({ db }) =>
    db.selectFrom("e").select((eb) => eb.fn.countAll().as("total")),
  key: [],
});
const drive = { scope: "drive", require: "read" } as const;
export const currentDrive = defineIndex({
  name: "currentDrive",
  sources: { e: operations(declaration) },
  access: drive,
  query: ({ db }) => db.selectFrom("e").select("e.label"),
  key: ["label"],
});
export const eventDrive = defineIndex({
  name: "eventDrive",
  sources: { e: operations({ ...declaration, membership: "atEvent" }) },
  access: drive,
  query: ({ db }) => db.selectFrom("e").select("e.label"),
  key: ["label"],
});
export const facts = defineIndex({
  name: "facts",
  sources: {
    f: externalFacts({
      source: "external",
      adapter: "hours",
      version: 1,
      model: Assignment,
      purpose: "payroll",
      audience: "billing",
      fields: {
        hours: ph.Int({ required: true }),
        category: ph.String({ required: true }),
      },
    }),
  },
  query: ({ db }) => db.selectFrom("f").select(["f.hours", "f.category"]),
  key: ["category"],
});

export const cut = { kind: "snapshot", snapshot: "certified" } as const;
export const domainFields = [
  "$id",
  "$itemId",
  "eventType",
  "eventTime",
  "label",
  "priority",
];
export const auditFields = [
  ...domainFields,
  "position",
  "logicalId",
  "disposition",
  "corrects",
  "correctedBy",
  "origin",
];
export function approval(handle: IndexHandle): IndexHistoryApproval {
  const common = {
    planDigest: handle.planDigest,
    revision: "policy-1",
    source: "e",
    purpose: "activity",
  };
  if (handle === facts)
    return {
      ...common,
      source: "f",
      purpose: "payroll",
      audience: "billing",
      mode: "external",
      fields: ["$id", "$itemId", "hours", "category"],
    };
  if (handle === audit)
    return {
      ...common,
      mode: "recorded",
      audience: "audit",
      fields: auditFields,
    };
  return {
    ...common,
    mode: "effective",
    audience: "staff",
    fields:
      handle === daily
        ? [...domainFields, "bucketStart", "bucketEnd"]
        : domainFields,
  };
}

export function permitted(
  request: HistoricalDisclosureRequest,
): HistoricalDisclosureEvidence {
  const eventCut = "ordered-cut-" + request.position.occurrence;
  return {
    reference: request.reference,
    policyCut: request.policyCut,
    eventCut,
    current: "allow",
    content: "allow",
    entitlement: "allow",
    eventInstant: "2026-01-01T00:00:00Z",
    membership: {
      eventCut,
      path: "allow",
      ordering: "coordinated",
      revision: "edge-1",
    },
  };
}
export function policyFor(
  handles: readonly IndexHandle[],
  extra: Partial<IndexHistoryPolicy> = {},
): IndexHistoryPolicy {
  return {
    revision: "1",
    origin: "east",
    approvals: handles.map(approval),
    resolveCut: (request) => {
      if (
        request.cut.kind === "snapshot"
          ? request.cut.snapshot !== "certified"
          : request.cut.streams.some((row) => row.evidence !== "certified")
      )
        return;
      return {
        id: "snapshot-1",
        policyCut: "authorization-1",
        origin: request.origin,
        through: request.settledThrough,
        revalidate: (signal) => !signal.aborted,
      };
    },
    authorize: permitted,
    ...extra,
  };
}

export async function fixture(
  handles: readonly IndexHandle[],
  history = policyFor(handles),
  builder = new ReactorBuilder(),
) {
  const policy = {
    tenant: "tenant",
    revision: "1",
    history,
    audience: () => true,
  };
  const indexes = Object.fromEntries(
    handles.map((handle) => [handle.name, handle]),
  );
  const host = await build(
    builder
      .withIndexPolicy(policy)
      .withModelIndexes({ packageName: "history-tests", indexes }),
  );
  const store = modelIndexStore(host.documentView)!;
  await store.flush();
  return host;
}

export async function create(host: InProcessReactorClientModule) {
  const write = await host.write.create(Assignment.utils.createDocument());
  await write.readable;
  return write.documentId;
}

export async function post(
  host: InProcessReactorClientModule,
  documentId: string,
  label: string,
  priority = 1,
) {
  const write = await host.write.execute(documentId, "main", [
    Assignment.actions.updateTask({ label, priority }),
  ]);
  return write.readable;
}

export async function readDirect(
  host: InProcessReactorClientModule,
  handle: IndexHandle,
  options: object = { cut },
  signal = new AbortController().signal,
) {
  const context = indexReaderOrigin(host.read);
  const visibility = await prepare(
    context,
    handle,
    captureRead(options),
    signal,
  );
  const { generation } = await context.store.serving(visibility.plan);
  return readIndexHistory(visibility, generation);
}

export async function purge(
  host: InProcessReactorClientModule,
  documentId: string,
) {
  await host
    .reactorModule!.database.insertInto("document_purges")
    .values({
      documentId,
      ordinal: 9999,
      removedRows: "{}",
      purgedAtUtc: new Date(),
      requestId: crypto.randomUUID(),
    })
    .execute();
}
