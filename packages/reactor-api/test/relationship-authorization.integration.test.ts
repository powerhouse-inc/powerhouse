import {
  ChannelScheme,
  DriveCollectionId,
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  withSignaturePolicy,
  type DocumentModelModule,
} from "@powerhousedao/shared/document-model";
import { documentModelDocumentModelModule } from "document-model";
import type { Kysely } from "kysely";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../src/services/authorization.service.js";
import { DocumentPermissionService } from "../src/services/document-permission.service.js";
import { createGetParentIdsFn } from "../src/services/get-parent-ids.js";
import type { DocumentPermissionDatabase } from "../src/utils/db.js";
import {
  buildReadGateReactor,
  createFixture,
} from "./utils/read-gate-fixture.js";
import { openReactorPermissionStore } from "./utils/reactor-permission-store.js";
import {
  startReactorHttpServer,
  type ReactorHttpServer,
} from "./utils/reactor-http-server.js";

const OWNER = "0xowner";
const ATTACKER = "0xattacker";
const ADMIN = "0xadmin";

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
};

async function gql(
  server: ReactorHttpServer,
  bearer: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<GraphQLResponse> {
  const response = await fetch(server.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

function action(
  type: string,
  input: Record<string, unknown>,
  scope = "document",
) {
  return {
    id: crypto.randomUUID(),
    type,
    timestampUtcMs: new Date().toISOString(),
    input,
    scope,
  };
}

const ADD_RELATIONSHIP = /* GraphQL */ `
  mutation ($source: String!, $target: String!, $type: String!) {
    addRelationship(
      sourceIdOrSlug: $source
      targetIdOrSlug: $target
      relationshipType: $type
    ) {
      id
    }
  }
`;

const EXECUTE = /* GraphQL */ `
  mutation ($id: String!, $actions: [ActionInput!]!) {
    execute(documentIdOrSlug: $id, actions: $actions) {
      id
    }
  }
`;

const EXECUTE_ASYNC = /* GraphQL */ `
  mutation ($id: String!, $actions: [ActionInput!]!) {
    executeAsync(documentIdOrSlug: $id, actions: $actions) {
      id
    }
  }
`;

const EXECUTE_READING_STATE = /* GraphQL */ `
  mutation ($id: String!, $actions: [ActionInput!]!) {
    execute(documentIdOrSlug: $id, actions: $actions) {
      id
      name
      state
    }
  }
`;

const MUTATE_DOCUMENT = /* GraphQL */ `
  mutation ($id: String!, $actions: [JSONObject!]!) {
    mutateDocument(documentIdentifier: $id, actions: $actions) {
      id
    }
  }
`;

const MUTATE_DOCUMENT_ASYNC = /* GraphQL */ `
  mutation ($id: String!, $actions: [JSONObject!]!) {
    mutateDocumentAsync(documentIdentifier: $id, actions: $actions)
  }
`;

const EXECUTE_BATCH = /* GraphQL */ `
  mutation ($jobs: [ExecutionJobInput!]!) {
    executeBatch(jobs: $jobs) {
      jobs {
        key
      }
    }
  }
`;

const MOVE_RELATIONSHIP = /* GraphQL */ `
  mutation ($from: String!, $to: String!, $child: String!) {
    moveRelationship(
      sourceParentIdOrSlug: $from
      targetParentIdOrSlug: $to
      targetIdOrSlug: $child
      relationshipType: "child"
    ) {
      source {
        id
      }
    }
  }
`;

const CREATE = /* GraphQL */ `
  mutation ($document: JSONObject!, $parent: String!) {
    createDocument(document: $document, parentIdOrSlug: $parent) {
      id
    }
  }
`;

const READ = /* GraphQL */ `
  query ($id: String!) {
    document(idOrSlug: $id) {
      document {
        id
      }
    }
  }
`;

describe("relationship writes under DOCUMENT_PERMISSIONS", () => {
  let module: InProcessReactorClientModule;
  let db: Kysely<DocumentPermissionDatabase>;
  let server: ReactorHttpServer;
  let n = 0;

  beforeAll(async () => {
    module = await buildReadGateReactor();
    db = await openReactorPermissionStore();
    const permissions = new DocumentPermissionService(db);
    const authorization = createAuthorizationService(
      {
        admins: [ADMIN],
        defaultProtection: true,
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
      },
      permissions,
      createGetParentIdsFn(module.client.read),
    );
    server = await startReactorHttpServer(module.client, authorization);

    // Each test gets its own victim tree and attacker documents.
    fixture = async () => {
      n += 1;
      const victim = `victim-${n}`;
      const victimDocument = withSignaturePolicy(
        documentModelDocumentModelModule.utils.createDocument(),
        "legacy",
        { id: victim },
      );
      victimDocument.header.name = victim;
      victimDocument.header.slug = `${victim}-slug`;
      await module.client.create(victimDocument);
      const secret = await createFixture(module.client, `secret-${n}`, {
        parent: victim,
      });
      await permissions.initializeDocumentProtection(victim, OWNER, true);
      const own = await createFixture(module.client, `own-${n}`);
      await permissions.initializeDocumentProtection(own, ATTACKER, true);
      const own2 = await createFixture(module.client, `own2-${n}`);
      await permissions.initializeDocumentProtection(own2, ATTACKER, true);
      return { victim, secret, own, own2, permissions, n };
    };
  });

  afterAll(async () => {
    await server.close();
    module.reactor.kill();
    await db.destroy();
  });

  let fixture: () => Promise<{
    victim: string;
    secret: string;
    own: string;
    own2: string;
    permissions: DocumentPermissionService;
    n: number;
  }>;

  async function readsAsAttacker(id: string): Promise<boolean> {
    const response = await gql(server, ATTACKER, READ, { id });
    return response.errors === undefined;
  }

  async function children(id: string): Promise<string[]> {
    const page = await module.client.read.getOutgoingRelationships(id, "child");
    return page.results.map((document) => document.header.id);
  }

  async function operationTypes(id: string): Promise<string[]> {
    const page = await module.client.read.getOperations(id);
    return page.results.map((operation) => operation.action.type);
  }

  function link(sourceId: string, targetId: string, relationshipType?: string) {
    return action(
      "ADD_RELATIONSHIP",
      relationshipType === undefined
        ? { sourceId, targetId }
        : { sourceId, targetId, relationshipType },
    );
  }

  it("the attacker cannot read the victim's documents to begin with", async () => {
    const { victim, secret } = await fixture();
    expect(await readsAsAttacker(victim)).toBe(false);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("addRelationship refuses a target the caller cannot access", async () => {
    const { victim, secret, own } = await fixture();

    const response = await gql(server, ATTACKER, ADD_RELATIONSHIP, {
      source: own,
      target: victim,
      type: "child",
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("execute refuses an ADD_RELATIONSHIP whose source is a document the caller cannot write", async () => {
    const { victim, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [
        action("ADD_RELATIONSHIP", {
          sourceId: victim,
          targetId: own,
          relationshipType: "child",
        }),
      ],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(victim)).not.toContain(own);
  });

  it("execute refuses an ADD_RELATIONSHIP on the caller's own document whose target they cannot access", async () => {
    const { victim, secret, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [
        action("ADD_RELATIONSHIP", {
          sourceId: own,
          targetId: victim,
          relationshipType: "child",
        }),
      ],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("execute refuses a DELETE_DOCUMENT naming a document the caller cannot write", async () => {
    const { victim, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [action("DELETE_DOCUMENT", { documentId: victim })],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await operationTypes(victim)).not.toContain("DELETE_DOCUMENT");
  });

  it("execute links a document the caller can write under their own", async () => {
    const { own, own2 } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [link(own, own2, "child")],
    });

    expect(response.errors).toBeUndefined();
    expect(await children(own)).toEqual([own2]);
  });

  it("execute links a document the caller can only read with a non-child type", async () => {
    const { victim, own, permissions } = await fixture();
    await permissions.grantPermission(victim, ATTACKER, "READ", OWNER);

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [link(own, victim, "references")],
    });

    expect(response.errors).toBeUndefined();
  });

  it("execute refuses a child link to a document the caller can only read", async () => {
    const { victim, own, permissions } = await fixture();
    await permissions.grantPermission(victim, ATTACKER, "READ", OWNER);

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [link(own, victim, "child")],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
  });

  it("execute refuses a non-child link to a document the caller cannot read", async () => {
    const { victim, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [link(own, victim, "references")],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
  });

  it("execute checks an ADD_RELATIONSHIP without a relationship type as a child link", async () => {
    const { victim, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [link(own, victim)],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
  });

  it.each([
    ["executeAsync", EXECUTE_ASYNC],
    ["mutateDocument", MUTATE_DOCUMENT],
    ["mutateDocumentAsync", MUTATE_DOCUMENT_ASYNC],
  ])(
    "%s refuses a DELETE_DOCUMENT naming a document the caller cannot write",
    async (_name, mutation) => {
      const { victim, own } = await fixture();

      const response = await gql(server, ATTACKER, mutation, {
        id: own,
        actions: [action("DELETE_DOCUMENT", { documentId: victim })],
      });

      expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
      expect(await operationTypes(victim)).not.toContain("DELETE_DOCUMENT");
    },
  );

  it("executeBatch refuses the whole batch when one job writes a document the caller cannot write", async () => {
    const { victim, own, own2 } = await fixture();
    const job = (key: string, actions: unknown[]) => ({
      key,
      documentIdOrSlug: own,
      scope: "document",
      branch: "main",
      actions,
      dependsOn: [],
    });

    const response = await gql(server, ATTACKER, EXECUTE_BATCH, {
      jobs: [
        job("a", [link(own, own2, "child")]),
        job("b", [action("DELETE_DOCUMENT", { documentId: victim })]),
      ],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
    expect(await operationTypes(victim)).not.toContain("DELETE_DOCUMENT");
  });

  it("moveRelationship refuses a child the caller cannot access", async () => {
    const { victim, secret, own, own2 } = await fixture();

    const response = await gql(server, ATTACKER, MOVE_RELATIONSHIP, {
      from: own,
      to: own2,
      child: victim,
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own2)).toEqual([]);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("addRelationship links a document the caller can write", async () => {
    const { own, own2 } = await fixture();

    const response = await gql(server, ATTACKER, ADD_RELATIONSHIP, {
      source: own,
      target: own2,
      type: "child",
    });

    expect(response.errors).toBeUndefined();
    expect(await children(own)).toEqual([own2]);
  });

  it("addRelationship links a document the caller can only read with a non-child type", async () => {
    const { victim, own, permissions } = await fixture();
    await permissions.grantPermission(victim, ATTACKER, "READ", OWNER);

    const response = await gql(server, ATTACKER, ADD_RELATIONSHIP, {
      source: own,
      target: victim,
      type: "references",
    });

    expect(response.errors).toBeUndefined();
  });

  it("addRelationship refuses a target named by its slug", async () => {
    const { victim, secret, own } = await fixture();

    const response = await gql(server, ATTACKER, ADD_RELATIONSHIP, {
      source: own,
      target: `${victim}-slug`,
      type: "child",
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("addRelationship refuses a target that does not exist", async () => {
    const { own } = await fixture();

    const response = await gql(server, ATTACKER, ADD_RELATIONSHIP, {
      source: own,
      target: "no-such-document",
      type: "child",
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(await children(own)).toEqual([]);
  });

  it("a supreme admin links any document", async () => {
    const { victim, own } = await fixture();

    const response = await gql(server, ADMIN, ADD_RELATIONSHIP, {
      source: own,
      target: victim,
      type: "child",
    });

    expect(response.errors).toBeUndefined();
  });

  it("moveRelationship moves a child the caller can write through its parent", async () => {
    const { own, own2, n } = await fixture();
    const child = await createFixture(module.client, `child-${n}`, {
      parent: own,
    });

    const response = await gql(server, ATTACKER, MOVE_RELATIONSHIP, {
      from: own,
      to: own2,
      child,
    });

    expect(response.errors).toBeUndefined();
    expect(await children(own2)).toEqual([child]);
  });

  it("createDocument does not link an existing document whose id the caller reuses", async () => {
    const { victim, secret, own } = await fixture();
    const document = withSignaturePolicy(
      documentModelDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: victim },
    );

    await gql(server, ATTACKER, CREATE, { document, parent: own });

    expect(await children(own)).toEqual([]);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it("createDocument refuses an id that already exists", async () => {
    const { victim, own } = await fixture();
    const document = withSignaturePolicy(
      documentModelDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: victim },
    );

    const response = await gql(server, ATTACKER, CREATE, {
      document,
      parent: own,
    });

    expect(response.errors?.[0]?.message).toBe(
      `A document with id "${victim}" already exists; choose another.`,
    );
  });

  it("createDocument creates under the caller's own parent", async () => {
    const { own, n } = await fixture();
    const document = withSignaturePolicy(
      documentModelDocumentModelModule.utils.createDocument(),
      "legacy",
      { id: `fresh-${n}` },
    );

    const response = await gql(server, ATTACKER, CREATE, {
      document,
      parent: own,
    });

    expect(response.errors).toBeUndefined();
    expect(await children(own)).toEqual([`fresh-${n}`]);
  });

  it("executeBatch refuses a create job that reuses an existing id", async () => {
    const { victim, secret, own } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE_BATCH, {
      jobs: [
        {
          key: "create",
          documentIdOrSlug: victim,
          scope: "document",
          branch: "main",
          dependsOn: [],
          actions: [
            action("CREATE_DOCUMENT", {
              documentId: victim,
              model: "powerhouse/document-model",
              version: 0,
            }),
            link(own, victim, "child"),
          ],
        },
      ],
    });

    expect(response.errors?.[0]?.message).toBe(
      `A document with id "${victim}" already exists; choose another.`,
    );
    expect(await children(own)).toEqual([]);
    expect(await readsAsAttacker(secret)).toBe(false);
  });

  it.each([
    ["execute", EXECUTE],
    ["mutateDocument", MUTATE_DOCUMENT],
  ])(
    "%s refuses a model action on a document the caller cannot write whose input names their own",
    async (_name, mutation) => {
      const { victim, own } = await fixture();

      const response = await gql(server, ATTACKER, mutation, {
        id: victim,
        actions: [
          action(
            "SET_MODEL_NAME",
            { name: "pwned", documentId: own },
            "global",
          ),
        ],
      });

      expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
      expect(await operationTypes(victim)).not.toContain("SET_MODEL_NAME");
    },
  );

  it("execute refuses a job on a document the caller cannot access, whatever its actions write", async () => {
    const { victim, own, own2 } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE_READING_STATE, {
      id: victim,
      actions: [link(own, own2, "child")],
    });

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(response.data?.execute ?? null).toBeNull();
    expect(await children(own)).toEqual([]);
  });

  it("execute with no actions does not serve a document the caller cannot read", async () => {
    const { victim } = await fixture();

    const response = await gql(server, ATTACKER, EXECUTE_READING_STATE, {
      id: victim,
      actions: [],
    });

    expect(response.data?.execute ?? null).toBeNull();
  });

  async function numericVictim(n: number) {
    const id = `9000${n}`;
    await createFixture(module.client, id);
    const secret = await createFixture(module.client, `numeric-secret-${n}`, {
      parent: id,
    });
    return { id, secret };
  }

  it("execute refuses an ADD_RELATIONSHIP whose target id is not a string", async () => {
    const { own, permissions, n } = await fixture();
    const victim = await numericVictim(n);
    await permissions.initializeDocumentProtection(victim.id, OWNER, true);

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [
        action("ADD_RELATIONSHIP", {
          sourceId: own,
          targetId: Number(victim.id),
          relationshipType: "child",
        }),
      ],
    });

    expect(response.errors?.[0]?.message).toMatch(/non-empty string/);
    expect(await children(own)).toEqual([]);
    expect(await readsAsAttacker(victim.secret)).toBe(false);
  });

  it("execute refuses a REMOVE_RELATIONSHIP whose source id is not a string", async () => {
    const { own, permissions, n } = await fixture();
    const victim = await numericVictim(n);
    await permissions.initializeDocumentProtection(victim.id, OWNER, true);

    const response = await gql(server, ATTACKER, EXECUTE, {
      id: own,
      actions: [
        action("REMOVE_RELATIONSHIP", {
          sourceId: Number(victim.id),
          targetId: victim.secret,
          relationshipType: "child",
        }),
      ],
    });

    expect(response.errors?.[0]?.message).toMatch(/non-empty string/);
    expect(await children(victim.id)).toEqual([victim.secret]);
  });
});

const TOUCH_CHANNEL = /* GraphQL */ `
  mutation ($input: TouchChannelInput!) {
    touchChannel(input: $input) {
      success
    }
  }
`;

const PUSH = /* GraphQL */ `
  mutation ($envelopes: [SyncEnvelopeInput!]!) {
    pushSyncEnvelopes(envelopes: $envelopes)
  }
`;

// A push admits the documents it creates in a drive its caller writes. These
// are the escalations that admission must not open: a CREATE_DOCUMENT for a
// document that exists, and a new document that links one the caller cannot
// write.
describe("sync pushes under DOCUMENT_PERMISSIONS", () => {
  let module: InProcessReactorClientModule;
  let db: Kysely<DocumentPermissionDatabase>;
  let permissions: DocumentPermissionService;
  let server: ReactorHttpServer;
  let n = 0;

  beforeAll(async () => {
    module = await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withChannelScheme(ChannelScheme.SWITCHBOARD)
          .withDocumentModelSources([
            driveDocumentModelModule as unknown as DocumentModelModule,
            documentModelDocumentModelModule as unknown as DocumentModelModule,
          ]),
      )
      .withCreateSignaturePolicy("legacy")
      .buildModule();
    db = await openReactorPermissionStore();
    permissions = new DocumentPermissionService(db, {
      defaultProtection: true,
    });
    const authorization = createAuthorizationService(
      {
        admins: [ADMIN],
        defaultProtection: true,
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
      },
      permissions,
      createGetParentIdsFn(module.client.read),
    );
    server = await startReactorHttpServer(
      module.client,
      authorization,
      undefined,
      undefined,
      {
        syncManager: module.reactorModule!.syncModule!.syncManager,
        documentPermissionService: permissions,
      },
    );
  });

  afterAll(async () => {
    await server.close();
    await module.reactorModule!.syncModule!.syncManager.shutdown().completed;
    module.reactor.kill();
    await db.destroy();
  });

  /** The victim's document, and a drive of the attacker's with a channel to it. */
  async function setup() {
    n += 1;
    const victim = await createFixture(module.client, `sync-victim-${n}`);
    await permissions.initializeDocumentProtection(victim, OWNER, true);
    const drive = await createFixture(module.client, `sync-own-${n}`);
    await permissions.initializeDocumentProtection(drive, ATTACKER, true);
    const channel = `sync-channel-${n}`;
    const touched = await gql(server, ATTACKER, TOUCH_CHANNEL, {
      input: {
        id: channel,
        name: channel,
        collectionId: DriveCollectionId.forDrive(drive).key,
        filter: { documentId: [], scope: [], branch: "main" },
        sinceTimestampUtcMs: "0",
      },
    });
    expect(touched.errors).toBeUndefined();
    return { victim, drive, channel };
  }

  function pushed(
    documentId: string,
    pushedAction: ReturnType<typeof action>,
    index: number,
  ) {
    return {
      operation: {
        action: pushedAction,
        hash: `hash-${index}`,
        index,
        skip: 0,
        timestampUtcMs: pushedAction.timestampUtcMs,
      },
      context: {
        documentId,
        documentType: "powerhouse/document-model",
        scope: "document",
        branch: "main",
        ordinal: index + 1,
      },
    };
  }

  const push = (channel: string, operations: ReturnType<typeof pushed>[]) =>
    gql(server, ATTACKER, PUSH, {
      envelopes: [
        { type: "OPERATIONS", channelMeta: { id: channel }, operations },
      ],
    });

  const createAction = (documentId: string) =>
    action("CREATE_DOCUMENT", {
      documentId,
      model: "powerhouse/document-model",
      version: 0,
    });

  const childEdge = (sourceId: string, targetId: string) =>
    action("ADD_RELATIONSHIP", {
      sourceId,
      targetId,
      relationshipType: "child",
    });

  /** Watches the admission's claims; restored after each test. */
  let claim:
    | MockInstance<DocumentPermissionService["claimNewDocument"]>
    | undefined;
  const watchClaims = () => {
    claim = vi.spyOn(permissions, "claimNewDocument");
    return claim;
  };

  afterEach(() => {
    claim?.mockRestore();
    claim = undefined;
  });

  it("a push cannot claim a document that exists with a CREATE_DOCUMENT", async () => {
    const { victim, channel } = await setup();
    const claims = watchClaims();

    const response = await push(channel, [
      pushed(victim, createAction(victim), 0),
      pushed(victim, action("SET_NAME", { name: "pwned" }), 1),
    ]);

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(claims).not.toHaveBeenCalled();
    expect(await permissions.getDocumentOwner(victim)).toBe(OWNER);
    expect(await permissions.getUserPermission(victim, ATTACKER)).toBeNull();
  });

  it("a push cannot create a deleted document's id again", async () => {
    const { channel } = await setup();
    const deleted = await createFixture(module.client, `sync-deleted-${n}`);
    await module.client.deleteDocument(deleted);
    const claims = watchClaims();

    const response = await push(channel, [
      pushed(deleted, createAction(deleted), 0),
    ]);

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    expect(claims).not.toHaveBeenCalled();
    expect(await permissions.getDocumentOwner(deleted)).toBeNull();
    expect(await permissions.getDocumentPermissions(deleted)).toEqual([]);
  });

  it("a document a push creates cannot link a document the caller cannot write", async () => {
    const { victim, drive, channel } = await setup();
    const fresh = `sync-fresh-${n}`;
    const claims = watchClaims();

    const response = await push(channel, [
      pushed(fresh, createAction(fresh), 0),
      pushed(drive, childEdge(drive, fresh), 0),
      pushed(fresh, childEdge(fresh, victim), 1),
    ]);

    expect(response.errors?.[0]?.message).toMatch(/Forbidden/);
    // Admitted in the drive the attacker writes, then withdrawn with the push.
    expect(claims).toHaveBeenCalledWith(fresh, ATTACKER, true);
    expect(await permissions.getDocumentOwner(fresh)).toBeNull();
    expect(await permissions.getUserPermission(fresh, ATTACKER)).toBeNull();
    expect(await permissions.getDocumentOwner(victim)).toBe(OWNER);
  });
});
