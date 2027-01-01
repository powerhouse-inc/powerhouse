/**
 * Unit tests for createDriveFetchMiddleware.
 *
 * The middleware sits between auth and the GraphQL handler. It:
 *   - passes through requests without a Drive-Id header (LB round-robin path)
 *   - passes through when the cache claims the drive locally
 *   - passes through cache-miss requests for createDocument /
 *     createEmptyDocument operations (drive-creation case)
 *   - returns 421 wrong-shard for cache-miss requests on other operations
 *   - records the validated drive id on a per-request map for the
 *     context factory to read into context.driveId
 */

import { print } from "graphql";
import { beforeEach, describe, expect, it } from "vitest";
import { GetConsistencyTokenFieldsDocument } from "../src/graphql/reactor/gen/graphql.js";
import {
  createDriveFetchMiddleware,
  getRequestDriveId,
} from "../src/graphql/gateway/drive-middleware.js";
import { DriveOwnershipCache } from "../src/graphql/gateway/drive-ownership-cache.js";
import type { FetchHandler } from "../src/graphql/gateway/types.js";

// A reactor that holds no drive beyond the ones seeded into the cache.
function makeCache(
  initialDrives: string[] = [],
  find: () => Promise<unknown> = () =>
    Promise.resolve({ results: [], options: { cursor: "", limit: 100 } }),
): DriveOwnershipCache {
  const cache = new DriveOwnershipCache({
    find,
  } as unknown as ConstructorParameters<typeof DriveOwnershipCache>[0]);
  for (const id of initialDrives) {
    cache.add(id);
  }
  return cache;
}

function makeRequest(opts: {
  driveId?: string;
  body?: unknown;
  method?: string;
}): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (opts.driveId !== undefined) {
    headers["drive-id"] = opts.driveId;
  }
  return new Request("http://localhost/graphql", {
    method: opts.method ?? "POST",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe("createDriveFetchMiddleware", () => {
  let nextCalls: Request[];
  let next: FetchHandler;

  beforeEach(() => {
    nextCalls = [];
    next = (req: Request) => {
      nextCalls.push(req);
      return Promise.resolve(new Response("ok", { status: 200 }));
    };
  });

  it("passes through when Drive-Id header is missing", async () => {
    const cache = makeCache(["drive-a"]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({ body: { query: "{ __typename }" } }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
    expect(getRequestDriveId(nextCalls[0])).toBeUndefined();
  });

  it("passes through and records the drive id when the cache has the drive", async () => {
    const cache = makeCache(["drive-a"]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const req = makeRequest({
      driveId: "drive-a",
      body: { operationName: "mutateDocument" },
    });
    const res = await handler(req);

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
    expect(getRequestDriveId(req)).toBe("drive-a");
  });

  it("passes through a createDocument cache-miss (operationName)", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "new-drive",
        body: { operationName: "createDocument" },
      }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it("passes through a createEmptyDocument cache-miss (operationName)", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "new-drive",
        body: { operationName: "createEmptyDocument" },
      }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it("passes through createDocument cache-miss extracted from query string", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "new-drive",
        body: { query: "mutation createDocument($x: Int) { x }" },
      }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  const CREATE_DOCUMENT =
    "mutation CreateDocument($d: JSONObject!, $p: String) { createDocument(document: $d, parentIdOrSlug: $p) { id } }";

  // The deprecated argument name, which the middleware keeps reading.
  const CREATE_DOCUMENT_DEPRECATED = CREATE_DOCUMENT.replace(
    "parentIdOrSlug",
    "parentIdentifier",
  );

  const createRequest = (
    driveId: string,
    header: { id: string; documentType: string },
    parent?: string,
    query = CREATE_DOCUMENT,
  ) =>
    makeRequest({
      driveId,
      body: {
        operationName: "CreateDocument",
        query,
        variables: { d: { header }, p: parent },
      },
    });

  it("can negotiate receipts on the selected shard before creating a drive", async () => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);
    const discovery = print(GetConsistencyTokenFieldsDocument);
    const probe = (query: string) =>
      makeRequest({
        driveId: "new-drive",
        body: { operationName: "GetConsistencyTokenFields", query },
      });

    expect((await handler(probe(discovery))).status).toBe(200);
    expect(
      (
        await handler(
          probe('query GetConsistencyTokenFields { document(id: "d") { id } }'),
        )
      ).status,
    ).toBe(421);
    expect(
      (await handler(probe(discovery.replace("{", '{ document(id: "d"){id} '))))
        .status,
    ).toBe(421);
    expect(nextCalls).toHaveLength(1);
    expect(getRequestDriveId(nextCalls[0])).toBeUndefined();
  });

  it("applies the same drive ownership rules to receipt-bearing creation", async () => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);
    const query = CREATE_DOCUMENT.replace(
      "createDocument(",
      "createDocumentWithBarrier(",
    ).replace("{ id }", "{ indexBarrier }");
    const drive = {
      id: "new-drive",
      documentType: "powerhouse/document-drive",
    };
    expect(
      (await handler(createRequest("new-drive", drive, undefined, query)))
        .status,
    ).toBe(200);
    expect(
      (await handler(createRequest("other-drive", drive, undefined, query)))
        .status,
    ).toBe(421);
    expect(
      (await handler(createRequest("new-drive", drive, "parent", query)))
        .status,
    ).toBe(421);
    expect(nextCalls).toHaveLength(1);
  });

  it("passes through a cache-miss create of the drive the Drive-Id names, whatever its name", async () => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);

    const res = await handler(
      createRequest("new-drive", {
        id: "new-drive",
        documentType: "powerhouse/document-drive",
      }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it.each([
    [
      "a different drive",
      { id: "other-drive", documentType: "powerhouse/document-drive" },
      undefined,
    ],
    [
      "a document that is not a drive",
      { id: "new-drive", documentType: "powerhouse/document-model" },
      undefined,
    ],
    [
      "a child under the named drive",
      { id: "child", documentType: "powerhouse/document-model" },
      "new-drive",
    ],
    [
      "the drive under a parent",
      { id: "new-drive", documentType: "powerhouse/document-drive" },
      "some-parent",
    ],
  ])("returns 421 for a cache-miss create of %s", async (_, header, parent) => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);

    const res = await handler(createRequest("new-drive", header, parent));

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  const EXECUTE_BATCH =
    "mutation ExecuteBatch($jobs: [ExecutionJobInput!]!) { executeBatch(jobs: $jobs) { jobs { key } } }";

  const batchRequest = (driveId: string, job: Record<string, unknown>) =>
    makeRequest({
      driveId,
      body: {
        operationName: "ExecuteBatch",
        query: EXECUTE_BATCH,
        variables: { jobs: [job] },
      },
    });

  const signedDriveCreate = (
    id: string,
    model = "powerhouse/document-drive",
    more: unknown[] = [],
  ) => ({
    key: "create",
    documentIdOrSlug: id,
    actions: [
      { type: "CREATE_DOCUMENT", input: { documentId: id, model } },
      { type: "UPGRADE_DOCUMENT", input: { documentId: id } },
      ...more,
    ],
  });

  it("passes through the signed creation of the drive the Drive-Id names", async () => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);

    const res = await handler(
      batchRequest("new-drive", signedDriveCreate("new-drive")),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it.each([
    ["a different drive", signedDriveCreate("other-drive")],
    [
      "a document that is not a drive",
      signedDriveCreate("new-drive", "powerhouse/document-model"),
    ],
    [
      "the drive under a parent",
      signedDriveCreate("new-drive", "powerhouse/document-drive", [
        { type: "ADD_RELATIONSHIP", input: { sourceId: "parent" } },
      ]),
    ],
  ])("returns 421 for a cache-miss signed creation of %s", async (_, job) => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);

    const res = await handler(batchRequest("new-drive", job));

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("returns 421 for a child create that names its parent by the deprecated argument", async () => {
    const handler = createDriveFetchMiddleware(makeCache([]))(next);

    const res = await handler(
      createRequest(
        "new-drive",
        { id: "child", documentType: "powerhouse/document-model" },
        "new-drive",
        CREATE_DOCUMENT_DEPRECATED,
      ),
    );

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("returns 421 for a cache-miss mutation that does more than create", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "drive-foreign",
        body: {
          operationName: "CreateAndMutate",
          query:
            'mutation CreateAndMutate { createDocument(document: {}) { id } mutateDocument(documentIdentifier: "x", actions: []) { id } }',
        },
      }),
    );

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("returns 421 wrong-shard for cache-miss on a non-bypass operation", async () => {
    const cache = makeCache(["drive-a"]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "drive-foreign",
        body: { operationName: "mutateDocument" },
      }),
    );

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);

    const body = (await res.json()) as { error: string; driveId: string };
    expect(body.error).toBe("wrong-shard");
    expect(body.driveId).toBe("drive-foreign");
  });

  it("returns 421 wrong-shard when the body is malformed JSON (fail closed)", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const req = new Request("http://localhost/graphql", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "drive-id": "drive-foreign",
      },
      body: "{ not valid json",
    });
    const res = await handler(req);

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("returns 421 wrong-shard when the body has neither operationName nor query", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({ driveId: "drive-foreign", body: {} }),
    );

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("returns 421 wrong-shard for non-POST methods on cache-miss", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const req = new Request("http://localhost/graphql?query={__typename}", {
      method: "GET",
      headers: { "drive-id": "drive-foreign" },
    });
    const res = await handler(req);

    expect(res.status).toBe(421);
    expect(nextCalls).toHaveLength(0);
  });

  it("passes through when the reactor cannot say whether it holds the drive", async () => {
    const cache = makeCache([], () =>
      Promise.reject(new Error("storage unavailable")),
    );
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({
        driveId: "drive-x",
        body: { operationName: "mutateDocument" },
      }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it("treats an empty Drive-Id header as missing (passes through)", async () => {
    const cache = makeCache([]);
    const handler = createDriveFetchMiddleware(cache)(next);

    const res = await handler(
      makeRequest({ driveId: "", body: { operationName: "mutateDocument" } }),
    );

    expect(res.status).toBe(200);
    expect(nextCalls).toHaveLength(1);
  });

  it("preserves the request body for downstream handlers (clone, not consume)", async () => {
    const cache = makeCache([]);
    const consumedBodies: string[] = [];
    const consumingNext: FetchHandler = async (req: Request) => {
      consumedBodies.push(await req.text());
      return new Response("ok", { status: 200 });
    };
    const handler = createDriveFetchMiddleware(cache)(consumingNext);

    await handler(
      makeRequest({
        driveId: "new-drive",
        body: { operationName: "createDocument", variables: { foo: 1 } },
      }),
    );

    expect(consumedBodies).toHaveLength(1);
    expect(JSON.parse(consumedBodies[0])).toEqual({
      operationName: "createDocument",
      variables: { foo: 1 },
    });
  });
});
