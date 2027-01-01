import http from "node:http";
import type { AddressInfo } from "node:net";
import { logger } from "document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  actions,
  withSignaturePolicy,
  type DocumentModelModule,
  type Reducer,
} from "@powerhousedao/shared/document-model";
import { documentModelDocumentModelModule } from "document-model";
import {
  GraphQLOperationNotSupportedError,
  GraphQLWrongBackendError,
} from "../../src/graphql-client/errors.js";
import {
  GraphQLReactorClient,
  type DriveIdCall,
} from "../../src/graphql-client/graphql-reactor-client.js";

const DOCUMENT_MODEL = "powerhouse/document-model";

// Reply bodies are what reactor-api's Apollo gateway and drive middleware send.

type Reply = { status: number; contentType?: string; body: string };

type Received = {
  headers: http.IncomingHttpHeaders;
  body: { operationName?: string; query: string; variables?: unknown };
};

type Server = {
  url: string;
  received: Received[];
  close(): Promise<void>;
};

let server: Server | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function serve(reply: (received: Received) => Reply): Promise<Server> {
  const received: Received[] = [];
  const instance = http.createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    request.on("end", () => {
      const entry: Received = {
        headers: request.headers,
        body: JSON.parse(raw) as Received["body"],
      };
      received.push(entry);
      const answer = reply(entry);
      response.writeHead(answer.status, {
        "content-type": answer.contentType ?? "application/json; charset=utf-8",
      });
      response.end(answer.body);
    });
  });
  await new Promise<void>((resolve) =>
    instance.listen(0, "127.0.0.1", resolve),
  );
  const { port } = instance.address() as AddressInfo;
  server = {
    url: `http://127.0.0.1:${port}/graphql/r`,
    received,
    close: () =>
      new Promise<void>((resolve) => instance.close(() => resolve())),
  };
  return server;
}

function clientFor(
  url: string,
  driveIdFor?: (call: DriveIdCall) => string | undefined,
): GraphQLReactorClient {
  return new GraphQLReactorClient({ url, realtime: false, driveIdFor });
}

/** Apollo's answer to a query passing an argument its schema lacks. */
function unknownArgument(argument: string, field: string): Reply {
  return {
    status: 400,
    body: JSON.stringify({
      errors: [
        {
          message: `Unknown argument "${argument}" on field "${field}".`,
          extensions: { code: "GRAPHQL_VALIDATION_FAILED" },
        },
      ],
    }),
  };
}

/** Apollo's answer to a query naming a root field its schema lacks. */
function unknownField(field: string): Reply {
  return {
    status: 400,
    body: JSON.stringify({
      errors: [
        {
          message: `Cannot query field "${field}" on type "Query".`,
          locations: [{ line: 2, column: 3 }],
          extensions: { code: "GRAPHQL_VALIDATION_FAILED" },
        },
      ],
    }),
  };
}

describe("GraphQLReactorClient create defaults over the wire", () => {
  it("reads the signature policy from createDefaults", async () => {
    const { url, received } = await serve(() => ({
      status: 200,
      body: JSON.stringify({
        data: {
          createDefaults: {
            signaturePolicy: "legacy",
            protocolVersions: { "base-reducer": 2 },
          },
        },
      }),
    }));

    expect(await clientFor(url).getCreateSignaturePolicy()).toBe("legacy");
    expect(received.map((entry) => entry.body.variables)).toEqual([{}]);
  });

  it("refuses with a typed error against a Switchboard without createDefaults", async () => {
    const { url } = await serve(() => unknownField("createDefaults"));

    await expect(
      clientFor(url).getCreateSignaturePolicy(),
    ).rejects.toBeInstanceOf(GraphQLOperationNotSupportedError);
  });
});

describe("GraphQLReactorClient create protocol versions", () => {
  const tagged =
    documentModelDocumentModelModule as unknown as DocumentModelModule;
  const untagged: DocumentModelModule = {
    ...tagged,
    reducer: ((...args) => (tagged.reducer as Reducer)(...args)) as Reducer,
  };

  /**
   * A Switchboard whose createDefaults selects `hostVersions` for a type, or
   * reactor-wide; `"before-document-type"` is one that predates the argument.
   */
  async function clientKnowing(
    documentModels: DocumentModelModule[],
    hostVersions:
      | Record<string, unknown>
      | ((documentType: string | undefined) => Record<string, unknown>)
      | "unknown-field",
    host: "per-type" | "before-document-type" = "per-type",
  ) {
    const { url, received } = await serve(({ body }) => {
      if (hostVersions === "unknown-field")
        return unknownField("createDefaults");
      const variables = body.variables as { documentType?: string } | undefined;
      if (
        host === "before-document-type" &&
        body.operationName === "GetCreateProtocolVersions"
      ) {
        return unknownArgument("documentType", "Query.createDefaults");
      }
      const versions =
        typeof hostVersions === "function"
          ? hostVersions(variables?.documentType)
          : hostVersions;
      return {
        status: 200,
        body: JSON.stringify({
          data: {
            createDefaults: {
              signaturePolicy: "v2-required",
              protocolVersions: versions,
            },
          },
        }),
      };
    });
    const client = new GraphQLReactorClient({
      url,
      realtime: false,
      documentModels,
    });
    return { client, received };
  }

  const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      return await run();
    } finally {
      warn.mockRestore();
    }
  };

  it("asks the host to select for the type and parent", async () => {
    const { client, received } = await clientKnowing([tagged], {
      "base-reducer": 3,
    });

    expect(
      await client.getCreateProtocolVersions({
        documentType: DOCUMENT_MODEL,
        parentIdentifier: "parent-1",
      }),
    ).toEqual({ "base-reducer": 3 });
    expect(received.map((entry) => entry.body.operationName)).toEqual([
      "GetCreateProtocolVersions",
    ]);
    expect(received[0].body.variables).toEqual({
      documentType: DOCUMENT_MODEL,
      parentIdOrSlug: "parent-1",
    });
  });

  it("takes the host's per-type answer, which caps a type the host cannot run at 3", async () => {
    const { client } = await clientKnowing([tagged], (documentType) =>
      documentType === DOCUMENT_MODEL
        ? { "base-reducer": 2 }
        : { "base-reducer": 3 },
    );

    expect(
      await client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).toEqual({ "base-reducer": 2 });
  });

  it("fits down a model whose reducer createReducer did not build on this client", async () => {
    const { client } = await clientKnowing([untagged], { "base-reducer": 3 });

    expect(
      await quietly(() =>
        client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
      ),
    ).toEqual({ "base-reducer": 2 });
  });

  it.each([1, 2])(
    "keeps a host's base-reducer %i selection for any model",
    async (baseReducer) => {
      for (const model of [tagged, untagged]) {
        const { client } = await clientKnowing([model], {
          "base-reducer": baseReducer,
        });
        for (const documentType of [DOCUMENT_MODEL, "powerhouse/test"]) {
          expect(
            await client.getCreateProtocolVersions({ documentType }),
          ).toEqual({ "base-reducer": baseReducer });
        }
      }
    },
  );

  it("gives a type the client does not know base-reducer 2", async () => {
    const { client } = await clientKnowing([tagged], { "base-reducer": 3 });

    expect(
      await client.getCreateProtocolVersions({
        documentType: "powerhouse/test",
      }),
    ).toEqual({ "base-reducer": 2 });
    expect(
      await client.getCreateProtocolVersions({ documentType: undefined }),
    ).toEqual({ "base-reducer": 3 });
  });

  it("falls back to the reactor-wide answer on a host that predates per-type selection", async () => {
    const { client, received } = await clientKnowing(
      [tagged],
      { "base-reducer": 2 },
      "before-document-type",
    );

    expect(
      await client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).toEqual({ "base-reducer": 2 });
    expect(received.map((entry) => entry.body.operationName)).toEqual([
      "GetCreateProtocolVersions",
      "GetCreateDefaults",
    ]);
  });

  it("caps a newer host's base-reducer at what this build runs", async () => {
    const { client } = await clientKnowing([tagged], { "base-reducer": 4 });

    expect(
      await client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).toEqual({ "base-reducer": 3 });
  });

  it("refuses a malformed host answer, or a version of a known protocol it does not run", async () => {
    const malformed = await clientKnowing([tagged], { "base-reducer": "3" });
    await expect(
      malformed.client.getCreateProtocolVersions({
        documentType: DOCUMENT_MODEL,
      }),
    ).rejects.toThrow("malformed version for protocol base-reducer");

    const newerSignature = await clientKnowing([tagged], {
      "base-reducer": 3,
      signature: 3,
    });
    await expect(
      newerSignature.client.getCreateProtocolVersions({
        documentType: DOCUMENT_MODEL,
      }),
    ).rejects.toThrow("Cannot create at signature 3");
  });

  it("caps at the baseline when the host selects no base-reducer", async () => {
    const { client } = await clientKnowing([tagged], {});

    expect(
      await client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).toEqual({ "base-reducer": 2 });
  });

  it("caps at the baseline on a host without createDefaults", async () => {
    const { client, received } = await clientKnowing([tagged], "unknown-field");

    expect(
      await client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).toEqual({ "base-reducer": 2 });
    expect(received).toHaveLength(1);
  });

  it("heads a new document with the host's selection and its signature policy", async () => {
    const { client } = await clientKnowing([tagged], { "base-reducer": 3 });

    const document = await client.newDocument(DOCUMENT_MODEL, {
      name: "New",
    });

    expect(document.header.documentType).toBe(DOCUMENT_MODEL);
    expect(document.header.name).toBe("New");
    expect(document.header.protocolVersions).toEqual({
      "base-reducer": 3,
      signature: 2,
    });
  });

  it("passes on any other createDefaults failure", async () => {
    const { url } = await serve(() => ({
      status: 500,
      body: JSON.stringify({ errors: [{ message: "boom" }] }),
    }));
    const client = new GraphQLReactorClient({
      url,
      realtime: false,
      documentModels: [tagged],
    });

    await expect(
      client.getCreateProtocolVersions({ documentType: DOCUMENT_MODEL }),
    ).rejects.toThrow();
  });
});

describe("GraphQLReactorClient.isServed over the wire", () => {
  it("sends one documentServed query carrying the view", async () => {
    const { url, received } = await serve(() => ({
      status: 200,
      body: JSON.stringify({ data: { documentServed: false } }),
    }));

    expect(await clientFor(url).isServed("doc-1", { branch: "draft" })).toBe(
      false,
    );
    expect(received).toHaveLength(1);
    expect(received[0].body.operationName).toBe("GetDocumentServed");
    expect(received[0].body.variables).toEqual({
      idOrSlug: "doc-1",
      view: { branch: "draft" },
    });
  });

  it("refuses with a typed error against a Switchboard without documentServed", async () => {
    const { url } = await serve(() => unknownField("documentServed"));

    await expect(clientFor(url).isServed("doc-1")).rejects.toBeInstanceOf(
      GraphQLOperationNotSupportedError,
    );
  });
});

const DRIVE_TYPE = "powerhouse/document-drive";
const MODEL_TYPE = "powerhouse/document-model";

function wireDocument(id: string, documentType: string) {
  return {
    id,
    slug: id,
    name: id,
    documentType,
    state: { global: {}, local: {} },
    revisionsList: [{ scope: "global", revision: 1 }],
    createdAtUtcIso: "2026-01-01T00:00:00.000Z",
    lastModifiedAtUtcIso: "2026-01-02T00:00:00.000Z",
  };
}

const documentTypes: Record<string, string> = {
  "drive-1": DRIVE_TYPE,
  "doc-1": MODEL_TYPE,
};

function settledJob(documentId: string) {
  return {
    id: `job-${documentId}`,
    documentId,
    status: "READ_READY",
    result: null,
    error: null,
    errorName: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:01.000Z",
    consistencyToken: {
      version: 1,
      createdAtUtcIso: "2026-01-01T00:00:01.000Z",
      coordinates: [],
    },
    meta: { batchId: "batch-1", batchJobIds: [`job-${documentId}`] },
  };
}

/** A Switchboard that owns every document above. */
function switchboard({ body }: Received): Reply {
  const variables = (body.variables ?? {}) as Record<string, unknown>;
  const data = (() => {
    switch (body.operationName) {
      case "GetConsistencyTokenFields":
        return { __type: { fields: [{ name: "coordinates" }] } };
      case "GetDocument": {
        const id = variables.idOrSlug as string;
        return {
          document: {
            document: wireDocument(id, documentTypes[id]),
            childIds: [],
          },
        };
      }
      case "CreateDocument": {
        const header = (variables.document as { header: { id: string } })
          .header;
        return {
          createDocument: wireDocument(
            header.id,
            (variables.document as { header: { documentType: string } }).header
              .documentType,
          ),
        };
      }
      case "MutateDocumentWithOperations": {
        const id = variables.documentIdOrSlug as string;
        return {
          mutateDocument: {
            ...wireDocument(id, documentTypes[id]),
            operations: { items: [] },
          },
        };
      }
      case "GetDocumentServed":
        return { documentServed: true };
      case "DeleteDocument":
        return { deleteDocument: true };
      case "ExecuteBatch":
        return {
          executeBatch: {
            jobs: (
              variables.jobs as { key: string; documentIdOrSlug: string }[]
            ).map((job) => ({
              key: job.key,
              job: settledJob(job.documentIdOrSlug),
            })),
          },
        };
      case "FindDocuments":
        return {
          findDocuments: {
            items: [],
            hasNextPage: false,
            hasPreviousPage: false,
            cursor: null,
          },
        };
      default:
        throw new Error(`unexpected operation ${body.operationName}`);
    }
  })();
  return { status: 200, body: JSON.stringify({ data }) };
}

function driveIdOf(
  received: Received[],
  operationName: string,
): string | undefined {
  const entry = received.find((r) => r.body.operationName === operationName);
  if (!entry) {
    throw new Error(`${operationName} was not sent`);
  }
  return entry.headers["drive-id"] as string | undefined;
}

describe("GraphQLReactorClient Drive-Id", () => {
  it("names a new drive as its own Drive-Id", async () => {
    const { url, received } = await serve(switchboard);
    const drive = withSignaturePolicy(
      driveDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: "drive-new" },
    );

    await clientFor(url).create(drive);

    expect(driveIdOf(received, "CreateDocument")).toBe("drive-new");
  });

  it("sends none when creating a document that is not a drive, even under a parent", async () => {
    const { url, received } = await serve(switchboard);
    const document = withSignaturePolicy(
      documentModelDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: "doc-new" },
    );

    await clientFor(url).create(document, "drive-1");

    expect(driveIdOf(received, "CreateDocument")).toBeUndefined();
  });

  it("names the drive on a write to the drive, not on the read before it", async () => {
    const { url, received } = await serve(switchboard);

    await clientFor(url).execute("drive-1", "main", [
      actions.setName("renamed"),
    ]);

    expect(driveIdOf(received, "GetDocument")).toBeUndefined();
    expect(driveIdOf(received, "MutateDocumentWithOperations")).toBe("drive-1");
  });

  it("sends none on a write to a document that is not a drive", async () => {
    const { url, received } = await serve(switchboard);

    await clientFor(url).execute("doc-1", "main", [actions.setName("renamed")]);

    expect(driveIdOf(received, "MutateDocumentWithOperations")).toBeUndefined();
  });

  it("sends none on reads", async () => {
    const { url, received } = await serve(switchboard);
    const client = clientFor(url);

    await client.get("drive-1");
    await client.isServed("drive-1");
    await client.find({ parentId: "drive-1" });

    expect(received).toHaveLength(3);
    for (const entry of received) {
      expect(entry.headers["drive-id"], entry.body.operationName).toBe(
        undefined,
      );
    }
  });
});

describe("GraphQLReactorClient on a 421", () => {
  // drive-middleware.ts's wrong-shard answer, byte for byte.
  const wrongShard = (driveId: string): Reply => ({
    status: 421,
    contentType: "application/json",
    body: JSON.stringify({ error: "wrong-shard", driveId }),
  });

  it("throws GraphQLWrongBackendError carrying the server's payload", async () => {
    const { url } = await serve(({ body }) =>
      body.operationName === "GetDocument"
        ? switchboard({ headers: {}, body })
        : wrongShard("drive-1"),
    );

    const failure: unknown = await clientFor(url)
      .execute("drive-1", "main", [actions.setName("renamed")])
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(GraphQLWrongBackendError);
    expect(GraphQLWrongBackendError.isError(failure)).toBe(true);
    expect(failure).toMatchObject({
      status: 421,
      driveId: "drive-1",
      payload: { error: "wrong-shard", driveId: "drive-1" },
    });
  });

  it("maps a 421 on any request, not only drive writes", async () => {
    const { url } = await serve(() => wrongShard("drive-9"));

    await expect(clientFor(url).get("doc-1")).rejects.toMatchObject({
      name: "GraphQLWrongBackendError",
      driveId: "drive-9",
    });
  });

  it("keeps a body that is not JSON as text", async () => {
    const { url } = await serve(() => ({
      status: 421,
      contentType: "text/plain",
      body: "misdirected",
    }));

    await expect(clientFor(url).get("doc-1")).rejects.toMatchObject({
      name: "GraphQLWrongBackendError",
      driveId: "",
      payload: "misdirected",
    });
  });

  it("leaves other HTTP failures alone", async () => {
    const { url } = await serve(() => ({ status: 503, body: "{}" }));

    const failure: unknown = await clientFor(url)
      .get("doc-1")
      .catch((error: unknown) => error);

    expect(GraphQLWrongBackendError.isError(failure)).toBe(false);
  });
});

describe("GraphQLReactorClient driveIdFor", () => {
  const modelDocument = () =>
    withSignaturePolicy(
      documentModelDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: "doc-new" },
    );

  async function everyHintedCall(
    driveIdFor: (call: DriveIdCall) => string | undefined,
  ) {
    const { url, received } = await serve(switchboard);
    const client = clientFor(url, driveIdFor);

    await client.create(modelDocument(), "drive-1");
    await client.executeBatch({
      jobs: [
        {
          key: "a",
          documentId: "doc-1",
          scope: "global",
          branch: "main",
          actions: [actions.setName("renamed")],
          dependsOn: [],
        },
      ],
    });
    await client.deleteDocument("doc-1");
    await client.find({ parentId: "drive-1" });

    return received;
  }

  it("sends the drive the hook names on calls the client cannot prove", async () => {
    const calls: DriveIdCall[] = [];
    const received = await everyHintedCall((call) => {
      calls.push(call);
      return "drive-1";
    });

    for (const operation of [
      "CreateDocument",
      "ExecuteBatch",
      "DeleteDocument",
      "FindDocuments",
    ]) {
      expect(driveIdOf(received, operation), operation).toBe("drive-1");
    }
    expect(calls).toEqual([
      { method: "create", documentId: "doc-new", parentId: "drive-1" },
      { method: "executeBatch", jobs: [{ documentId: "doc-1" }] },
      { method: "deleteDocument", documentId: "doc-1" },
      { method: "find", parentId: "drive-1" },
    ]);
  });

  it("sends nothing when the hook names no drive", async () => {
    const received = await everyHintedCall(() => undefined);

    for (const entry of received) {
      expect(entry.headers["drive-id"], entry.body.operationName).toBe(
        undefined,
      );
    }
  });

  it("is not asked about a find that names no parent", async () => {
    const { url } = await serve(switchboard);
    const driveIdFor = vi.fn(() => "drive-1");

    await clientFor(url, driveIdFor).find({
      type: "powerhouse/document-drive",
    });

    expect(driveIdFor).not.toHaveBeenCalled();
  });

  it("sends the proven drive, quietly, when the hook agrees", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      const { url, received } = await serve(switchboard);

      await clientFor(url, () => "drive-1").execute("drive-1", "main", [
        actions.setName("renamed"),
      ]);

      expect(driveIdOf(received, "MutateDocumentWithOperations")).toBe(
        "drive-1",
      );
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("sends the proven drive and logs when the hook disagrees", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      const { url, received } = await serve(switchboard);
      const drive = withSignaturePolicy(
        driveDocumentModelModule.utils.createDocument(),
        "legacy",
        { id: "drive-new" },
      );

      await clientFor(url, () => "drive-other").create(drive);

      expect(driveIdOf(received, "CreateDocument")).toBe("drive-new");
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0]).toContain("drive-other");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("GraphQLReactorClient Drive-Id for a drive created under a parent", () => {
  const nestedDrive = () =>
    withSignaturePolicy(
      driveDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: "drive-nested" },
    );

  it("does not take the new drive's own id as proof", async () => {
    const { url, received } = await serve(switchboard);

    await clientFor(url).create(nestedDrive(), "drive-1");

    expect(driveIdOf(received, "CreateDocument")).toBeUndefined();
  });

  it("sends the drive the hook names, without a conflict", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      const { url, received } = await serve(switchboard);

      await clientFor(url, () => "drive-1").create(nestedDrive(), "drive-1");

      expect(driveIdOf(received, "CreateDocument")).toBe("drive-1");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
