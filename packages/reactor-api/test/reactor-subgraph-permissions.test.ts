import {
  DriveCollectionId,
  type IReactorClient,
  type ISyncManager,
  type PagedResults,
  type SyncScopeGate,
} from "@powerhousedao/reactor";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReactorSubgraph } from "../src/graphql/reactor/subgraph.js";
import type { SubgraphArgs } from "../src/graphql/types.js";
import { withHalves } from "./utils/client-halves.js";
import { openReactorPermissionStore } from "./utils/reactor-permission-store.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
  type CanonicalDocumentId,
  type IAuthorizationService,
} from "../src/services/authorization.service.js";
import { DocumentPermissionService } from "../src/services/document-permission.service.js";
import { type DocumentPermissionDatabase } from "../src/utils/db.js";

describe("ReactorSubgraph Permission Checks", () => {
  let mockAuthorizationService: Partial<IAuthorizationService>;
  let mockReactorClient: Partial<IReactorClient>;
  let reactorSubgraph: ReactorSubgraph;

  // Mock document data with full structure expected by resolvers
  const createMockDocument = (id: string, name: string): PHDocument =>
    ({
      header: {
        id,
        slug: id,
        name,
        documentType: "test/document",
        revision: { global: 1 },
        createdAtUtcIso: new Date().toISOString(),
        lastModifiedAtUtcIso: new Date().toISOString(),
      },
      state: {
        global: { name },
        local: {},
      },
      initialState: {
        global: { name },
        local: {},
      },
      operations: {
        global: [],
        local: [],
      },
      clipboard: [],
    }) as unknown as PHDocument;

  const mockDocument = createMockDocument("doc-123", "Test Document");
  const mockParentDocument = createMockDocument(
    "parent-123",
    "Parent Document",
  );

  // Helper to create context with different user states
  const createContext = (options: { userAddress?: string; appKey?: string }) =>
    withHalves(
      {
        user: options.userAddress
          ? {
              address: options.userAddress,
              appKey: options.appKey ?? "did:key:zCallerApp",
            }
          : undefined,
        headers: {},
        db: {},
      },
      mockReactorClient,
    );

  const buildSubgraph = (
    authSvc: Partial<IAuthorizationService>,
    syncManager: Partial<ISyncManager> = {},
    syncServingGate?: SyncScopeGate,
    documentPermissionService?: DocumentPermissionService,
  ): ReactorSubgraph =>
    new ReactorSubgraph({
      syncServingGate,
      documentPermissionService,
      reactorClient: mockReactorClient as IReactorClient,
      authorizationService: authSvc as IAuthorizationService,
      relationalDb: {} as any,
      analyticsStore: {} as any,
      graphqlManager: {
        driveOwnershipCache: {
          has: () => false,
          add: () => undefined,
          remove: () => undefined,
          size: () => 0,
        },
      } as any,
      syncManager: {
        localManifest: () => ({ revision: "server" }),
        setPeerManifest: () => Promise.resolve(),
        ...syncManager,
      } as ISyncManager,
    } as SubgraphArgs);

  beforeEach(() => {
    vi.clearAllMocks();

    // Default mock: DOCUMENT_PERMISSIONS policy, non-admin, all decisions false
    mockAuthorizationService = {
      config: {
        admins: [],
        defaultProtection: false,
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
      },
      isSupremeAdmin: vi.fn().mockReturnValue(false),
      canCreate: vi.fn().mockImplementation((address?: string) => !!address),
      canRead: vi.fn().mockResolvedValue(false),
      canWrite: vi.fn().mockResolvedValue(false),
      canManage: vi.fn().mockResolvedValue(false),
      canMutate: vi.fn().mockResolvedValue(false),
    };

    // Create mock ReactorClient
    mockReactorClient = {
      get: vi.fn().mockResolvedValue(mockDocument),
      resolveIdOrSlug: vi.fn((identifier: string) =>
        Promise.resolve(identifier),
      ),
      getOutgoingRelationships: vi.fn().mockResolvedValue({
        results: [],
        options: { limit: 10, cursor: "" },
      } as PagedResults<PHDocument>),
      getIncomingRelationships: vi.fn().mockResolvedValue({
        results: [],
        options: { limit: 10, cursor: "" },
      } as PagedResults<PHDocument>),
      find: vi.fn().mockResolvedValue({
        results: [mockDocument],
        options: { limit: 10, cursor: "" },
      } as PagedResults<PHDocument>),
      create: vi.fn().mockResolvedValue(mockDocument),
      createEmpty: vi.fn().mockResolvedValue(mockDocument),
      execute: vi.fn().mockResolvedValue(mockDocument),
      executeAsync: vi.fn().mockResolvedValue("job-123"),
      rename: vi.fn().mockResolvedValue(mockDocument),
      addRelationship: vi.fn().mockResolvedValue(mockParentDocument),
      updateRelationship: vi.fn().mockResolvedValue(mockParentDocument),
      removeRelationship: vi.fn().mockResolvedValue(mockParentDocument),
      getOutgoingRelationshipEdges: vi.fn().mockResolvedValue({
        results: [
          {
            sourceId: "parent-123",
            targetId: "readable-child",
            relationshipType: "child",
            metadata: { order: 1 },
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            sourceId: "parent-123",
            targetId: "secret-child",
            relationshipType: "child",
            metadata: { order: 2 },
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        options: { limit: 10, cursor: "" },
      }),
      getIncomingRelationshipEdges: vi.fn().mockResolvedValue({
        results: [
          {
            sourceId: "secret-parent",
            targetId: "doc-123",
            relationshipType: "child",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        options: { limit: 10, cursor: "" },
      }),
      moveRelationship: vi.fn().mockResolvedValue({
        source: mockParentDocument,
        target: mockParentDocument,
      }),
      deleteDocument: vi.fn().mockResolvedValue(true),
      deleteDocuments: vi.fn().mockResolvedValue(true),
      getDocumentModelModules: vi
        .fn()
        .mockResolvedValue({ results: [], options: {} }),
      getJobStatus: vi.fn(),
      waitForJob: vi.fn(),
      subscribe: vi.fn(),
      evaluateActions: vi.fn().mockResolvedValue({
        evaluations: [{ decision: "allow" }],
        allAllowed: true,
        anyAllowed: true,
        allDenied: false,
        anyDenied: false,
      }),
    };

    reactorSubgraph = buildSubgraph(mockAuthorizationService);
  });

  // ============================================================
  // Query: document
  // ============================================================
  describe("Query: document", () => {
    const callDocument = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)?.document;
      return query(null, { identifier: "doc-123" }, ctx);
    };

    it("should allow access when authorizationService.canRead resolves true", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callDocument(ctx);

      expect(result).toBeDefined();
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });

    it("should deny access when authorizationService.canRead resolves false", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callDocument(ctx)).rejects.toThrow("Forbidden");
    });

    it("should deny access when no user is set (unauthenticated)", async () => {
      const ctx = createContext({});

      await expect(callDocument(ctx)).rejects.toThrow("Forbidden");
    });
  });

  // ============================================================
  // Query: evaluateActions
  // ============================================================
  describe("Query: jobStatus", () => {
    const job = {
      id: "job-1",
      documentId: "doc-123",
      status: "READ_READY",
      createdAtUtcIso: "2026-01-01T00:00:00.000Z",
      completedAtUtcIso: "2026-01-01T00:00:01.000Z",
      consistencyToken: {
        version: 1,
        createdAtUtcIso: "2026-01-01T00:00:01.000Z",
        coordinates: [
          {
            documentId: "doc-123",
            scope: "document",
            branch: "main",
            operationIndex: 0,
          },
          {
            documentId: "secret-parent",
            scope: "document",
            branch: "main",
            operationIndex: 4,
          },
        ],
      },
      meta: { batchId: "job-1", batchJobIds: ["job-1"] },
    };

    const callJobStatus = (ctx: any) =>
      (reactorSubgraph.resolvers.Query as any)?.jobStatus(
        null,
        { jobId: "job-1" },
        ctx,
      );

    beforeEach(() => {
      mockReactorClient.isServed = vi.fn().mockResolvedValue(true);
      vi.mocked(mockReactorClient.getJobStatus!).mockResolvedValue(job as any);
    });

    it("answers an unknown job when the caller cannot read the job's document", async () => {
      const ctx = createContext({ userAddress: "0xreader" });

      const result = await callJobStatus(ctx);

      expect(result.documentId).toBe("");
      expect(result.status).toBe("FAILED");
      expect(result.consistencyToken.coordinates).toEqual([]);
    });

    it("answers a job that deleted its document, which nothing serves any more", async () => {
      mockReactorClient.isServed = vi.fn().mockResolvedValue(false);
      vi.mocked(mockReactorClient.getJobStatus!).mockResolvedValue({
        ...job,
        deletedDocument: true,
      } as any);
      const ctx = createContext({ userAddress: "0xreader" });

      const result = await callJobStatus(ctx);

      expect(result.documentId).toBe("doc-123");
      expect(result.status).toBe("READ_READY");
      expect(result.consistencyToken.coordinates).toEqual([]);
    });

    it("keeps a job unknown when its document is only withheld", async () => {
      mockReactorClient.isServed = vi.fn().mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xreader" });

      const result = await callJobStatus(ctx);

      expect(result.documentId).toBe("");
      expect(result.status).toBe("FAILED");
    });

    it("drops coordinates of documents the caller cannot read", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId === "doc-123"),
      );
      const ctx = createContext({ userAddress: "0xreader" });

      const result = await callJobStatus(ctx);

      expect(result.documentId).toBe("doc-123");
      expect(
        result.consistencyToken.coordinates.map(
          (coordinate: { documentId: string }) => coordinate.documentId,
        ),
      ).toEqual(["doc-123"]);
    });

    it("drops coordinates the reactor read gate does not serve, even when canRead allows them", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      mockReactorClient.isServed = vi
        .fn()
        .mockImplementation((documentId: string) =>
          Promise.resolve(documentId !== "secret-parent"),
        );
      const ctx = createContext({ userAddress: "0xreader" });

      const result = await callJobStatus(ctx);

      expect(
        result.consistencyToken.coordinates.map(
          (coordinate: { documentId: string }) => coordinate.documentId,
        ),
      ).toEqual(["doc-123"]);
    });

    it("asks the read gate about each document once", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xreader" });

      await callJobStatus(ctx);

      const asked = vi
        .mocked(mockReactorClient.isServed!)
        .mock.calls.map(([documentId]) => documentId);
      expect(asked.sort()).toEqual(["doc-123", "secret-parent"]);
    });

    it("shows a supreme admin every coordinate", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const result = await callJobStatus(ctx);

      expect(result.consistencyToken.coordinates).toHaveLength(2);
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalled();
    });
  });

  describe("Query: evaluateActions", () => {
    const callEvaluateActions = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)?.evaluateActions;
      return query(
        null,
        {
          documentIdentifier: "doc-123",
          candidates: [{ scope: "global", type: "SET_NAME" }],
        },
        ctx,
      );
    };

    it("should answer when canRead resolves true", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callEvaluateActions(ctx);

      expect(result.allAllowed).toBe(true);
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });

    /**
     * A verdict is derived from the document's policy, so answering for a caller
     * who may not read the document would disclose that policy through the back
     * door. The preflight must not even be attempted.
     */
    it("should not preflight at all when canRead resolves false", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callEvaluateActions(ctx)).rejects.toThrow("Forbidden");
      expect(mockReactorClient.evaluateActions).not.toHaveBeenCalled();
    });

    it("should deny an unauthenticated caller", async () => {
      const ctx = createContext({});

      await expect(callEvaluateActions(ctx)).rejects.toThrow("Forbidden");
      expect(mockReactorClient.evaluateActions).not.toHaveBeenCalled();
    });

    /**
     * The subject is the authenticated caller, never something the request can
     * name: answering for an arbitrary subject would disclose what a policy
     * grants somebody else.
     */
    it("should decide for the authenticated caller, not a requested subject", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });
      const query = (reactorSubgraph.resolvers.Query as any)?.evaluateActions;

      await query(
        null,
        {
          documentIdentifier: "doc-123",
          candidates: [{ scope: "global", type: "SET_NAME" }],
          // Not part of the schema; present to prove it is ignored even so.
          view: { subject: { address: "0xsomebodyelse" } },
        },
        ctx,
      );

      expect(mockReactorClient.evaluateActions).toHaveBeenCalledWith(
        "doc-123",
        "main",
        [{ scope: "global", type: "SET_NAME", input: undefined }],
        { address: "0xpermitted", key: "did:key:zCallerApp" },
      );
    });

    /**
     * The key is what a document records as its creator, so a subject built
     * without one refuses the document's own creator an auth-scope operation
     * their signed write would be admitted for.
     */
    it("should carry the caller's app key into the subject", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({
        userAddress: "0xcreator",
        appKey: "did:key:zCreatorApp",
      });

      await callEvaluateActions(ctx);

      expect(mockReactorClient.evaluateActions).toHaveBeenCalledWith(
        "doc-123",
        "main",
        expect.anything(),
        { address: "0xcreator", key: "did:key:zCreatorApp" },
      );
    });
  });

  // ============================================================
  // Query: documentOutgoingRelationships
  // ============================================================
  describe("Query: documentOutgoingRelationships", () => {
    const callDocumentOutgoingRelationships = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)
        ?.documentOutgoingRelationships;
      return query(
        null,
        { sourceIdentifier: "parent-123", relationshipType: "child" },
        ctx,
      );
    };

    it("should allow access when canRead resolves true", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callDocumentOutgoingRelationships(ctx);

      expect(result).toBeDefined();
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });

    it("should deny access when canRead resolves false", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callDocumentOutgoingRelationships(ctx)).rejects.toThrow(
        "Forbidden",
      );
    });
  });

  // ============================================================
  // Query: documentOutgoingRelationshipEdges / documentIncomingRelationshipEdges
  // ============================================================
  describe("Query: relationship edges", () => {
    const callOutgoingEdges = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)
        ?.documentOutgoingRelationshipEdges;
      return query(
        null,
        { sourceIdentifier: "parent-123", relationshipType: "child" },
        ctx,
      );
    };

    const callIncomingEdges = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)
        ?.documentIncomingRelationshipEdges;
      return query(
        null,
        { targetIdentifier: "doc-123", relationshipType: "child" },
        ctx,
      );
    };

    it("should deny access when canRead resolves false on the anchor", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callOutgoingEdges(ctx)).rejects.toThrow("Forbidden");
      await expect(callIncomingEdges(ctx)).rejects.toThrow("Forbidden");
    });

    it("should withhold edges whose far-end document is unreadable", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-child"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callOutgoingEdges(ctx);

      expect(result.items).toHaveLength(1);
      expect(result.items[0].targetId).toBe("readable-child");
      expect(result.items[0].metadata).toEqual({ order: 1 });
    });

    it("should withhold incoming edges from an unreadable source", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-parent"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callIncomingEdges(ctx);

      expect(result.items).toHaveLength(0);
    });

    it("should not filter for a supreme admin", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const result = await callOutgoingEdges(ctx);

      expect(result.items).toHaveLength(2);
    });

    it("should serve an empty page when every far end is unreadable", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId === "doc-123"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callIncomingEdges(ctx);

      expect(result.items).toHaveLength(0);
    });

    /**
     * The cursor names a position in the unfiltered stream and has to be handed
     * back unchanged to resume from there, so a short page still reports more to
     * come.
     */
    it("should leave the cursor and page flags describing the underlying stream", async () => {
      vi.mocked(
        mockReactorClient.getOutgoingRelationshipEdges!,
      ).mockResolvedValue({
        results: [
          {
            sourceId: "parent-123",
            targetId: "readable-child",
            relationshipType: "child",
            metadata: { order: 1 },
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            sourceId: "parent-123",
            targetId: "secret-child",
            relationshipType: "child",
            metadata: { order: 2 },
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        options: { limit: 2, cursor: "page-1" },
        nextCursor: "page-2",
      });
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-child"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callOutgoingEdges(ctx);

      expect(result.items).toHaveLength(1);
      expect(result.cursor).toBe("page-2");
      expect(result.hasNextPage).toBe(true);
      expect(result.hasPreviousPage).toBe(true);
    });
  });

  // ============================================================
  // Query: documentIncomingRelationships
  // ============================================================
  describe("Query: documentIncomingRelationships", () => {
    const callIncomingRelationships = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)
        ?.documentIncomingRelationships;
      return query(
        null,
        { targetIdentifier: "doc-123", relationshipType: "child" },
        ctx,
      );
    };

    beforeEach(() => {
      vi.mocked(mockReactorClient.getIncomingRelationships!).mockResolvedValue({
        results: [
          createMockDocument("readable-parent", "Readable Parent"),
          createMockDocument("secret-parent", "Secret Parent"),
        ],
        options: { limit: 2, cursor: "page-1" },
        nextCursor: "page-2",
      });
    });

    it("should serve only the documents it can read", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-parent"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callIncomingRelationships(ctx);

      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).toBe("readable-parent");
    });

    it("should leave the cursor and page flags describing the underlying stream", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-parent"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callIncomingRelationships(ctx);

      expect(result.cursor).toBe("page-2");
      expect(result.hasNextPage).toBe(true);
      expect(result.hasPreviousPage).toBe(true);
    });

    it("should not filter for a supreme admin", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const result = await callIncomingRelationships(ctx);

      expect(result.items).toHaveLength(2);
    });
  });

  // ============================================================
  // Query: findDocuments — list-filter behavior
  // ============================================================
  describe("Query: findDocuments", () => {
    const callFindDocuments = (ctx: any) => {
      const query = (reactorSubgraph.resolvers.Query as any)?.findDocuments;
      return query(null, { search: { type: "test/document" } }, ctx);
    };

    it("should return all results without calling canRead when isSupremeAdmin is true", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const result = await callFindDocuments(ctx);

      expect(result.items).toHaveLength(1);
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalled();
    });

    it("should filter results through canRead when isSupremeAdmin is false and canRead resolves true", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(
        false,
      );
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callFindDocuments(ctx);

      expect(result.items).toHaveLength(1);
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });

    it("should return empty results when isSupremeAdmin is false and canRead resolves false", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(
        false,
      );
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      const result = await callFindDocuments(ctx);

      expect(result.items).toHaveLength(0);
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });

    it("should serve only the documents it can read", async () => {
      vi.mocked(mockReactorClient.find!).mockResolvedValue({
        results: [
          createMockDocument("readable-doc", "Readable Doc"),
          createMockDocument("secret-doc", "Secret Doc"),
        ],
        options: { limit: 10, cursor: "" },
      } as PagedResults<PHDocument>);
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(
        false,
      );
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "secret-doc"),
      );
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callFindDocuments(ctx);

      expect(result.items).toHaveLength(1);
    });
  });

  // ============================================================
  // Mutation: createDocument
  // ============================================================
  describe("Mutation: createDocument", () => {
    const callCreateDocument = (ctx: any, parentIdentifier?: string) => {
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.createDocument;
      return mutation(
        null,
        {
          document: { documentType: "test/document", state: {} },
          parentIdentifier,
        },
        ctx,
      );
    };

    // Helper: permission passed when the error (if any) is NOT "Forbidden"
    const expectPermissionPassed = async (promise: Promise<any>) => {
      try {
        await promise;
      } catch (error: any) {
        expect(error.message).not.toContain("Forbidden");
      }
    };

    describe("Without Parent (assertCanCreate path)", () => {
      it("should allow when user address is set and policy is DOCUMENT_PERMISSIONS", async () => {
        const ctx = createContext({ userAddress: "0xpermitted" });

        // policy=DOCUMENT_PERMISSIONS + address set → assertCanCreate passes
        await expectPermissionPassed(callCreateDocument(ctx));
      });

      it("should deny when no user address and policy is DOCUMENT_PERMISSIONS", async () => {
        const ctx = createContext({});

        await expect(callCreateDocument(ctx)).rejects.toThrow("Forbidden");
      });

      it("should allow for any user when policy is OPEN", async () => {
        const openSubgraph = buildSubgraph({
          ...mockAuthorizationService,
          config: {
            admins: [],
            defaultProtection: false,
            policy: AuthorizationPolicy.OPEN,
          },
          canCreate: vi.fn().mockReturnValue(true),
        });
        const mutation = (openSubgraph.resolvers.Mutation as any)
          ?.createDocument;
        const ctx = createContext({});

        await expectPermissionPassed(
          mutation(
            null,
            { document: { documentType: "test/document", state: {} } },
            ctx,
          ),
        );
      });

      it("should allow when canCreate allows regardless of user address", async () => {
        vi.mocked(mockAuthorizationService.canCreate!).mockReturnValue(true);
        const ctx = createContext({});

        await expectPermissionPassed(callCreateDocument(ctx));
      });

      it("should deny for non-admin when policy is ADMIN_ONLY", async () => {
        const adminOnlySubgraph = buildSubgraph({
          ...mockAuthorizationService,
          config: {
            admins: [],
            defaultProtection: false,
            policy: AuthorizationPolicy.ADMIN_ONLY,
          },
          isSupremeAdmin: vi.fn().mockReturnValue(false),
          canCreate: vi.fn().mockReturnValue(false),
        });
        const mutation = (adminOnlySubgraph.resolvers.Mutation as any)
          ?.createDocument;
        const ctx = createContext({ userAddress: "0xunpermitted" });

        await expect(
          mutation(
            null,
            { document: { documentType: "test/document", state: {} } },
            ctx,
          ),
        ).rejects.toThrow("Forbidden");
      });
    });

    describe("With Parent (assertCanWrite path)", () => {
      it("should allow when canWrite resolves true on parent", async () => {
        vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
        const ctx = createContext({ userAddress: "0xpermitted" });

        await expectPermissionPassed(callCreateDocument(ctx, "parent-123"));
        expect(mockAuthorizationService.canWrite).toHaveBeenCalled();
      });

      it("should deny when canWrite resolves false on parent", async () => {
        vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(false);
        const ctx = createContext({ userAddress: "0xunpermitted" });

        await expect(callCreateDocument(ctx, "parent-123")).rejects.toThrow(
          "Forbidden",
        );
      });
    });
  });

  // ============================================================
  // Mutation: mutateDocument — drives via canMutate
  // ============================================================
  describe("Mutation: mutateDocument", () => {
    const callMutateDocument = (ctx: any, actions: any[] = []) => {
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.mutateDocument;
      return mutation(null, { documentIdentifier: "doc-123", actions }, ctx);
    };

    const expectPermissionPassed = async (promise: Promise<any>) => {
      try {
        await promise;
      } catch (error: any) {
        expect(error.message).not.toContain("Forbidden");
      }
    };

    it("should pass through when actions is empty (no canMutate calls)", async () => {
      const ctx = createContext({ userAddress: "0xpermitted" });

      // No actions → assertCanExecuteOperations never calls canMutate → no throw
      await expectPermissionPassed(callMutateDocument(ctx, []));
      expect(mockAuthorizationService.canMutate).not.toHaveBeenCalled();
    });

    it("should allow when canMutate resolves true for each action", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expectPermissionPassed(
        callMutateDocument(ctx, [{ type: "SET_NAME", input: {} }]),
      );
      expect(mockAuthorizationService.canMutate).toHaveBeenCalled();
    });

    it("should deny when canMutate resolves false for an action", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(
        callMutateDocument(ctx, [{ type: "SET_NAME", input: {} }]),
      ).rejects.toThrow("Forbidden");
    });
  });

  describe("Mutation: mutateDocumentAsync (deprecated, still served)", () => {
    const action = {
      id: "act-1",
      type: "SET_NAME",
      timestampUtcMs: "2026-01-01T00:00:00.000Z",
      scope: "global",
      input: { name: "Renamed" },
    };
    const callMutateDocumentAsync = (ctx: any) =>
      (reactorSubgraph.resolvers.Mutation as any).mutateDocumentAsync(
        null,
        { documentIdentifier: "doc-123", actions: [action] },
        ctx,
      );

    it("refuses a caller who cannot execute the operation", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(false);

      await expect(
        callMutateDocumentAsync(createContext({ userAddress: "0xreader" })),
      ).rejects.toThrow(
        /^Forbidden: insufficient permissions to execute operation "SET_NAME" on this document$/,
      );
      expect(
        mockAuthorizationService.canMutate,
      ).toHaveBeenCalledExactlyOnceWith("doc-123", "SET_NAME", "0xreader");
      expect(mockReactorClient.execute).not.toHaveBeenCalled();
    });

    it("returns the job the write half settles for a caller who can execute the operation", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);

      expect(
        await callMutateDocumentAsync(
          createContext({ userAddress: "0xpermitted" }),
        ),
      ).toBe("job-doc-123");
      expect(mockReactorClient.execute).toHaveBeenCalledExactlyOnceWith(
        "doc-123",
        "main",
        [
          expect.objectContaining({
            type: "SET_NAME",
            input: { name: "Renamed" },
          }),
        ],
      );
    });
  });

  describe("PHDocument.operations", () => {
    const callOperations = (ctx: any) =>
      (reactorSubgraph.resolvers.PHDocument as any).operations(
        { id: "doc-123" },
        {},
        ctx,
      );

    it("refuses a caller who cannot read the document, before fetching its operations", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      mockReactorClient.getOperations = vi.fn();

      await expect(
        callOperations(createContext({ userAddress: "0xoutsider" })),
      ).rejects.toThrow(
        /^Forbidden: insufficient permissions to read this document$/,
      );
      expect(mockAuthorizationService.canRead).toHaveBeenCalledExactlyOnceWith(
        "doc-123",
        "0xoutsider",
      );
      expect(mockReactorClient.getOperations).not.toHaveBeenCalled();
    });

    it("serves the document's operations to a caller who can read it, read as that caller", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const operation = {
        id: "op-1",
        index: 0,
        skip: 0,
        hash: "hash-0",
        timestampUtcMs: "2026-01-01T00:00:00.000Z",
        action: {
          id: "act-1",
          type: "SET_NAME",
          timestampUtcMs: "2026-01-01T00:00:00.000Z",
          scope: "global",
          input: { name: "Renamed" },
        },
      };
      mockReactorClient.getOperations = vi.fn().mockResolvedValue({
        results: [operation],
        options: { limit: 10, cursor: "" },
      });

      expect(
        await callOperations(createContext({ userAddress: "0xreader" })),
      ).toEqual({
        cursor: null,
        hasNextPage: false,
        hasPreviousPage: false,
        items: [operation],
      });
      // No token: no mutation returned this document.
      expect(mockReactorClient.getOperations).toHaveBeenCalledExactlyOnceWith(
        "doc-123",
        { subject: { address: "0xreader", key: "did:key:zCallerApp" } },
        undefined,
        undefined,
        undefined,
        undefined,
      );
    });
  });

  // ============================================================
  // Mutation: deleteDocument — drives via canWrite
  // ============================================================
  describe("Mutation: deleteDocument", () => {
    const callDeleteDocument = (ctx: any) => {
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.deleteDocument;
      return mutation(null, { identifier: "doc-123" }, ctx);
    };

    it("should allow when canWrite resolves true", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callDeleteDocument(ctx);

      expect(result).toBe(true);
      expect(mockAuthorizationService.canWrite).toHaveBeenCalled();
    });

    it("should deny when canWrite resolves false", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callDeleteDocument(ctx)).rejects.toThrow("Forbidden");
    });
  });

  describe("Mutation: executeBatch", () => {
    const newId = "new-doc";
    const driveId = "drive-123";

    const completedJob = (id: string, documentId: string) => ({
      id,
      documentId,
      status: "READ_READY",
      createdAtUtcIso: "2026-01-01T00:00:00.000Z",
      completedAtUtcIso: "2026-01-01T00:00:01.000Z",
      consistencyToken: {
        version: 1,
        createdAtUtcIso: "2026-01-01T00:00:01.000Z",
        coordinates: [],
      },
      meta: { batchId: id, batchJobIds: [id] },
    });

    const createAction = (documentId = newId, model = "test/document") => ({
      id: "act-create",
      type: "CREATE_DOCUMENT",
      timestampUtcMs: "2026-01-01T00:00:00.000Z",
      scope: "document",
      input: { documentId, model, version: 0 },
    });

    const linkAction = (sourceId: string) => ({
      id: "act-link",
      type: "ADD_RELATIONSHIP",
      timestampUtcMs: "2026-01-01T00:00:00.000Z",
      scope: "document",
      input: { sourceId, targetId: newId, relationshipType: "child" },
    });

    const createJob = (actions: unknown[], documentIdOrSlug = newId) => ({
      key: "document",
      documentIdOrSlug,
      scope: "document",
      branch: "main",
      actions,
      dependsOn: [],
    });

    let initializeDocumentProtection: ReturnType<typeof vi.fn>;
    let ownershipAdds: string[];

    const buildBatchSubgraph = (): ReactorSubgraph => {
      initializeDocumentProtection = vi.fn().mockResolvedValue(undefined);
      ownershipAdds = [];
      return new ReactorSubgraph({
        reactorClient: mockReactorClient as IReactorClient,
        authorizationService: mockAuthorizationService as IAuthorizationService,
        documentPermissionService: {
          initializeDocumentProtection,
        } as unknown as DocumentPermissionService,
        relationalDb: {} as any,
        analyticsStore: {} as any,
        graphqlManager: {
          driveOwnershipCache: {
            has: () => false,
            add: (id: string) => ownershipAdds.push(id),
            remove: () => undefined,
            size: () => 0,
          },
        } as any,
        syncManager: {
          localManifest: () => ({ revision: "server" }),
          setPeerManifest: () => Promise.resolve(),
        } as unknown as ISyncManager,
      } as SubgraphArgs);
    };

    const callExecuteBatch = (jobs: unknown[], ctx: any) => {
      const mutation = (buildBatchSubgraph().resolvers.Mutation as any)
        ?.executeBatch;
      return mutation(null, { jobs }, ctx);
    };

    beforeEach(() => {
      // The document a create job names does not exist yet.
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockImplementation(
        (identifier: string) =>
          identifier === newId
            ? Promise.reject(new Error(`Document not found: ${identifier}`))
            : Promise.resolve(identifier),
      );
      mockReactorClient.executeBatch = vi.fn().mockResolvedValue({
        jobs: { document: { id: "job-1", documentId: newId } },
      });
      mockReactorClient.isDocumentIdTaken = vi.fn().mockResolvedValue(false);
      vi.mocked(mockReactorClient.getJobStatus!).mockResolvedValue(
        completedJob("job-1", newId) as any,
      );
    });

    it("authorizes a create job by canCreate and protects the new document", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      const result = await callExecuteBatch([createJob([createAction()])], ctx);

      expect(result.jobs).toHaveLength(1);
      expect(mockAuthorizationService.canCreate).toHaveBeenCalledWith(
        "0xcreator",
      );
      expect(mockAuthorizationService.canMutate).not.toHaveBeenCalled();
      expect(initializeDocumentProtection).toHaveBeenCalledWith(
        newId,
        "0xcreator",
        false,
      );
    });

    it("refuses a create job from a caller who cannot create", async () => {
      const ctx = createContext({});

      await expect(
        callExecuteBatch([createJob([createAction()])], ctx),
      ).rejects.toThrow();
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
      expect(initializeDocumentProtection).not.toHaveBeenCalled();
    });

    it("requires write on the document a create job links the new one under", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [createJob([createAction(), linkAction(driveId)])],
          ctx,
        ),
      ).rejects.toThrow("Forbidden");
      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        driveId,
        "0xcreator",
      );
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("creates under a parent the caller can write", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xcreator" });

      await callExecuteBatch(
        [createJob([createAction(), linkAction(driveId)])],
        ctx,
      );

      expect(mockReactorClient.executeBatch).toHaveBeenCalledTimes(1);
      expect(initializeDocumentProtection).toHaveBeenCalledWith(
        newId,
        "0xcreator",
        false,
      );
    });

    it("records a created drive in the ownership cache", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await callExecuteBatch(
        [createJob([createAction(newId, "powerhouse/document-drive")])],
        ctx,
      );

      expect(ownershipAdds).toEqual([newId]);
    });

    it("refuses a create job batched with other jobs", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [
            createJob([createAction()]),
            {
              ...createJob([]),
              key: "drive",
              documentIdOrSlug: driveId,
              scope: "global",
            },
          ],
          ctx,
        ),
      ).rejects.toThrow(/only job in its batch/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a create job whose CREATE_DOCUMENT names another document", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch([createJob([createAction("doc-123")])], ctx),
      ).rejects.toThrow(/names "doc-123"/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a CREATE_DOCUMENT that is not its job's first action", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [createJob([linkAction(driveId), createAction()])],
          ctx,
        ),
      ).rejects.toThrow(/first action/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a create job that also deletes another document", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [
            createJob([
              createAction(),
              {
                id: "act-delete",
                type: "DELETE_DOCUMENT",
                timestampUtcMs: "2026-01-01T00:00:00.000Z",
                scope: "document",
                input: { documentId: "victim" },
              },
            ]),
          ],
          ctx,
        ),
      ).rejects.toThrow(/DELETE_DOCUMENT/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a create job that removes a relationship from another document", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [
            createJob([
              createAction(),
              {
                id: "act-unlink",
                type: "REMOVE_RELATIONSHIP",
                timestampUtcMs: "2026-01-01T00:00:00.000Z",
                scope: "document",
                input: {
                  sourceId: "victim-drive",
                  targetId: "victim-child",
                  relationshipType: "child",
                },
              },
            ]),
          ],
          ctx,
        ),
      ).rejects.toThrow(/REMOVE_RELATIONSHIP/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a create job that links another document under the new one", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [
            createJob([
              createAction(),
              {
                id: "act-link",
                type: "ADD_RELATIONSHIP",
                timestampUtcMs: "2026-01-01T00:00:00.000Z",
                scope: "document",
                input: {
                  sourceId: newId,
                  targetId: "victim",
                  relationshipType: "child",
                },
              },
            ]),
          ],
          ctx,
        ),
      ).rejects.toThrow(/ADD_RELATIONSHIP/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("refuses a create job that upgrades another document", async () => {
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch(
          [
            createJob([
              createAction(),
              {
                id: "act-upgrade",
                type: "UPGRADE_DOCUMENT",
                timestampUtcMs: "2026-01-01T00:00:00.000Z",
                scope: "document",
                input: {
                  documentId: "victim",
                  model: "test/document",
                  fromVersion: 0,
                  toVersion: 1,
                },
              },
            ]),
          ],
          ctx,
        ),
      ).rejects.toThrow(/UPGRADE_DOCUMENT/);
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });

    it("accepts the create, upgrade and link a drive's addFile sends", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xcreator" });

      await callExecuteBatch(
        [
          createJob([
            createAction(),
            {
              id: "act-upgrade",
              type: "UPGRADE_DOCUMENT",
              timestampUtcMs: "2026-01-01T00:00:00.000Z",
              scope: "document",
              input: {
                documentId: newId,
                model: "test/document",
                fromVersion: 0,
                toVersion: 1,
              },
            },
            linkAction(driveId),
          ]),
        ],
        ctx,
      );

      expect(mockReactorClient.executeBatch).toHaveBeenCalledTimes(1);
    });

    it("leaves the new document unprotected when the batch fails", async () => {
      mockReactorClient.executeBatch = vi
        .fn()
        .mockRejectedValue(new Error("DocumentAlreadyExistsError"));
      const ctx = createContext({ userAddress: "0xcreator" });

      await expect(
        callExecuteBatch([createJob([createAction()])], ctx),
      ).rejects.toThrow();
      expect(initializeDocumentProtection).not.toHaveBeenCalled();
    });

    it("leaves the new document unprotected when the create job comes back FAILED", async () => {
      vi.mocked(mockReactorClient.getJobStatus!).mockResolvedValue({
        ...completedJob("job-1", newId),
        status: "FAILED",
        error: { name: "DocumentAlreadyExistsError", message: "taken" },
      } as any);
      const ctx = createContext({ userAddress: "0xcreator" });

      const result = await callExecuteBatch(
        [createJob([createAction(newId, "powerhouse/document-drive")])],
        ctx,
      );

      expect(result.jobs[0].job.status).toBe("FAILED");
      expect(initializeDocumentProtection).not.toHaveBeenCalled();
      expect(ownershipAdds).toEqual([]);
    });

    it("still gates a job on an existing document per operation", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(
        callExecuteBatch(
          [
            {
              ...createJob([
                {
                  id: "act-name",
                  type: "SET_NAME",
                  timestampUtcMs: "2026-01-01T00:00:00.000Z",
                  scope: "global",
                  input: { name: "x" },
                },
              ]),
              documentIdOrSlug: "doc-123",
              scope: "global",
            },
          ],
          ctx,
        ),
      ).rejects.toThrow("Forbidden");
      expect(mockReactorClient.executeBatch).not.toHaveBeenCalled();
    });
  });

  // ============================================================
  // Mutation: moveRelationship — assertCanWrite on both parents and the child
  // ============================================================
  describe("Mutation: moveRelationship", () => {
    const callMoveRelationship = (ctx: any) => {
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.moveRelationship;
      return mutation(
        null,
        {
          sourceParentIdentifier: "parent-123",
          targetParentIdentifier: "parent-456",
          targetIdentifier: "doc-123",
          relationshipType: "child",
        },
        ctx,
      );
    };

    it("should allow when canWrite resolves true for both parents and the child", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callMoveRelationship(ctx);

      expect(result).toBeDefined();
      // Once per parent, and once for the child the move links under the target parent
      expect(mockAuthorizationService.canWrite).toHaveBeenCalledTimes(3);
      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        "doc-123",
        "0xpermitted",
      );
    });

    it("should deny when canWrite resolves false on the child", async () => {
      vi.mocked(mockAuthorizationService.canWrite!)
        .mockResolvedValueOnce(true) // source parent
        .mockResolvedValueOnce(true) // target parent
        .mockResolvedValueOnce(false); // child
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callMoveRelationship(ctx)).rejects.toThrow("Forbidden");
    });

    it("should deny when canWrite resolves false on source parent", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValueOnce(
        false,
      );
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callMoveRelationship(ctx)).rejects.toThrow("Forbidden");
    });

    it("should deny when canWrite resolves false on target parent", async () => {
      vi.mocked(mockAuthorizationService.canWrite!)
        .mockResolvedValueOnce(true) // source parent
        .mockResolvedValueOnce(false); // target parent
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callMoveRelationship(ctx)).rejects.toThrow("Forbidden");
    });
  });

  // ============================================================
  // Mutation: updateRelationship — write access to the source document
  // ============================================================
  describe("Mutation: updateRelationship", () => {
    const callUpdateRelationship = (ctx: any) => {
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.updateRelationship;
      return mutation(
        null,
        {
          sourceIdentifier: "parent-123",
          targetIdentifier: "doc-123",
          relationshipType: "child",
          metadata: { order: 2 },
        },
        ctx,
      );
    };

    it("should allow when canWrite resolves true on the source", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callUpdateRelationship(ctx);

      expect(result).toBeDefined();
      expect(mockAuthorizationService.canWrite).toHaveBeenCalled();
      expect(mockReactorClient.updateRelationship).toHaveBeenCalledWith(
        "parent-123",
        "doc-123",
        "child",
        { order: 2 },
        undefined,
      );
    });

    it("should deny when canWrite resolves false on the source", async () => {
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callUpdateRelationship(ctx)).rejects.toThrow("Forbidden");
      expect(mockReactorClient.updateRelationship).not.toHaveBeenCalled();
    });
  });

  // ============================================================
  // Mutation: touchChannel — read access to the collection's drive (S-H1)
  // ============================================================
  describe("Mutation: touchChannel", () => {
    const COLLECTION_ID = DriveCollectionId.forDrive("drive-1").key;

    const makeSyncManager = () => ({
      getById: vi.fn(() => {
        throw new Error("not found");
      }),
      add: vi.fn().mockResolvedValue(undefined),
    });

    const touchArgs = (documentIds: string[] = []) => ({
      input: {
        id: "channel-1",
        name: "remote-1",
        collectionId: COLLECTION_ID,
        filter: { documentId: documentIds, scope: [], branch: "main" },
        sinceTimestampUtcMs: "0",
      },
    });

    const callTouchChannel = (
      subgraph: ReactorSubgraph,
      ctx: any,
      documentIds: string[] = [],
    ) => {
      const mutation = (subgraph.resolvers.Mutation as any)?.touchChannel;
      return mutation(null, touchArgs(documentIds), ctx);
    };

    it("should deny anonymous callers who cannot read the drive", async () => {
      const syncManager = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({});

      await expect(callTouchChannel(subgraph, ctx)).rejects.toThrow(
        "Forbidden",
      );
      expect(syncManager.add).not.toHaveBeenCalled();
    });

    it("should deny when the caller cannot read the collection's drive", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const syncManager = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(callTouchChannel(subgraph, ctx)).rejects.toThrow(
        "Forbidden",
      );
      expect(syncManager.add).not.toHaveBeenCalled();
    });

    it("should gate on the drive id parsed from the collection id, not the filter", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const syncManager = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callTouchChannel(subgraph, ctx, ["doc-1", "doc-2"]);

      expect(result).toEqual({
        success: true,
        ackOrdinal: 0,
        manifest: { revision: "server" },
      });
      expect(mockAuthorizationService.canRead).toHaveBeenCalledWith(
        "drive-1",
        "0xpermitted",
      );
      // Registration is a read operation on the drive; per-operation writes are
      // authorized in pushSyncEnvelopes, not here.
      expect(mockAuthorizationService.canWrite).not.toHaveBeenCalled();
      expect(syncManager.add).toHaveBeenCalledOnce();
    });

    it("should allow supreme admins without a drive check", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      const syncManager = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xadmin" });

      const result = await callTouchChannel(subgraph, ctx);

      expect(result).toEqual({
        success: true,
        ackOrdinal: 0,
        manifest: { revision: "server" },
      });
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalled();
      expect(syncManager.add).toHaveBeenCalledOnce();
    });

    /**
     * Which subject a channel answers to. It is settled at creation when the
     * creator is authenticated, and left open otherwise for the first
     * authenticated subject to settle.
     */
    describe("binding the channel it registers", () => {
      const gate = {} as unknown as SyncScopeGate;

      const registered = (boundAddress?: string) => ({
        bindRemote: vi.fn().mockResolvedValue(undefined),
        add: vi.fn().mockResolvedValue(undefined),
        getById: vi.fn().mockReturnValue({
          meta: {
            id: "channel-1",
            name: "remote-1",
            collectionId: DriveCollectionId.forDrive("drive-1"),
            options: { sinceTimestampUtcMs: "0", boundAddress },
          },
          channel: {
            inbox: { ackOrdinal: 3 },
            outbox: { items: [] },
            deadLetter: { items: [] },
            notePoll: vi.fn(),
          },
        }),
      });

      beforeEach(() => {
        vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      });

      it("binds a channel to the authenticated subject that creates it", async () => {
        const syncManager = makeSyncManager();
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gate,
        );

        await callTouchChannel(
          subgraph,
          createContext({ userAddress: "0xcreator" }),
        );

        expect(syncManager.add).toHaveBeenCalledWith(
          "remote-1",
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ boundAddress: "0xcreator" }),
          "channel-1",
          null,
        );
      });

      it("leaves a channel created anonymously unbound", async () => {
        vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
        const syncManager = makeSyncManager();
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gate,
        );

        await callTouchChannel(subgraph, createContext({}));

        expect(syncManager.add).toHaveBeenCalledWith(
          "remote-1",
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ boundAddress: undefined }),
          "channel-1",
          null,
        );
      });

      it("adopts an unbound channel for the first authenticated subject", async () => {
        const syncManager = registered(undefined);
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gate,
        );

        await callTouchChannel(
          subgraph,
          createContext({ userAddress: "0xadopter" }),
        );

        expect(syncManager.bindRemote).toHaveBeenCalledWith(
          "channel-1",
          "0xadopter",
        );
      });

      it("refuses a bound channel touched under another address", async () => {
        const syncManager = registered("0xowner");
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gate,
        );

        await expect(
          callTouchChannel(subgraph, createContext({ userAddress: "0xother" })),
        ).rejects.toThrow("Forbidden");
      });

      it("binds nothing below the flag, where there is no gate", async () => {
        const syncManager = makeSyncManager();
        const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

        await callTouchChannel(
          subgraph,
          createContext({ userAddress: "0xcreator" }),
        );

        expect(syncManager.add).toHaveBeenCalledWith(
          "remote-1",
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ boundAddress: undefined }),
          "channel-1",
          null,
        );
      });
    });
  });

  // ============================================================
  // Query: pollSyncEnvelopes — drive read gate + per-document exclusion (S-H1)
  // ============================================================
  describe("Query: pollSyncEnvelopes", () => {
    const makeOutboxSyncOp = (documentId: string, ordinal: number) => ({
      id: `sync-${documentId}-${ordinal}`,
      documentId,
      jobId: `job-${documentId}-${ordinal}`,
      jobDependencies: [] as string[],
      branch: "main",
      scopes: ["global"],
      emittedCount: 0,
      deliveredCount: 0,
      operations: [
        {
          operation: {
            id: `op-${documentId}-${ordinal}`,
            index: 0,
            skip: 0,
            hash: `hash-${ordinal}`,
            timestampUtcMs: "0",
            action: {
              id: `action-${ordinal}`,
              type: "SET_NAME",
              input: {},
              scope: "global",
              timestampUtcMs: "0",
            },
          },
          context: {
            documentId,
            documentType: "test/document",
            scope: "global",
            branch: "main",
            ordinal,
          },
        },
      ],
      executed: vi.fn(),
    });

    const makeDeadLetter = (documentId: string) => ({
      id: `dl-${documentId}`,
      documentId,
      error: new Error("boom"),
      jobId: `dl-${documentId}`,
      branch: "main",
      scopes: ["global"],
      operations: [{}],
    });

    const makeSyncManager = (
      driveId: string,
      outbox: ReturnType<typeof makeOutboxSyncOp>[] = [],
      deadLetter: ReturnType<typeof makeDeadLetter>[] = [],
      boundAddress?: string,
    ) => ({
      bindRemote: vi.fn().mockResolvedValue(undefined),
      getById: vi.fn().mockReturnValue({
        meta: {
          id: "channel-1",
          name: "remote-1",
          collectionId: DriveCollectionId.forDrive(driveId),
          options: { sinceTimestampUtcMs: "0", boundAddress },
        },
        channel: {
          inbox: { ackOrdinal: 0 },
          outbox: { items: outbox, remove: vi.fn() },
          deadLetter: { items: deadLetter },
          notePoll: vi.fn(),
        },
      }),
    });

    const callPoll = (subgraph: ReactorSubgraph, ctx: any) => {
      const query = (subgraph.resolvers.Query as any)?.pollSyncEnvelopes;
      return query(
        null,
        { channelId: "channel-1", outboxAck: 0, outboxLatest: 0 },
        ctx,
      );
    };

    const deliveredDocIds = (result: any): string[] =>
      result.envelopes.flatMap((e: any) =>
        e.operations.map((o: any) => o.context.documentId),
      );

    it("returns envelopes for supreme admins without any read check", async () => {
      vi.mocked(mockAuthorizationService.isSupremeAdmin!).mockReturnValue(true);
      const syncManager = makeSyncManager("drive-1", [
        makeOutboxSyncOp("doc-1", 1),
      ]);
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      const result = await callPoll(
        subgraph,
        createContext({ userAddress: "0xadmin" }),
      );

      expect(deliveredDocIds(result)).toEqual(["doc-1"]);
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalled();
    });

    it("denies callers who cannot read the collection's drive", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const syncManager = makeSyncManager("drive-1", [
        makeOutboxSyncOp("doc-1", 1),
      ]);
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      await expect(
        callPoll(subgraph, createContext({ userAddress: "0xno" })),
      ).rejects.toThrow("Forbidden");
    });

    it("denies anonymous callers", async () => {
      const syncManager = makeSyncManager("drive-1", [
        makeOutboxSyncOp("doc-1", 1),
      ]);
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      await expect(callPoll(subgraph, createContext({}))).rejects.toThrow(
        "Forbidden",
      );
    });

    it("throws Channel not found for an unknown channel", async () => {
      const syncManager = {
        getById: vi.fn(() => {
          throw new Error("nope");
        }),
      };
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      await expect(
        callPoll(subgraph, createContext({ userAddress: "0xx" })),
      ).rejects.toThrow("Channel not found");
    });

    it("delivers all members when the drive is not world-readable (inheriting grant)", async () => {
      // Tier 1 passes for the caller; the drive is not anonymously readable, so
      // the caller's drive grant inherits to every member: no per-member checks.
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (_documentId: string, address?: string) =>
          Promise.resolve(address !== undefined),
      );
      const syncManager = makeSyncManager("drive-1", [
        makeOutboxSyncOp("doc-1", 1),
        makeOutboxSyncOp("doc-2", 2),
      ]);
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      const result = await callPoll(
        subgraph,
        createContext({ userAddress: "0xowner" }),
      );

      expect(deliveredDocIds(result).sort()).toEqual(["doc-1", "doc-2"]);
      // Only the Tier 1 gate and the world-readable probe ran, not per member.
      expect(mockAuthorizationService.canRead).toHaveBeenCalledTimes(2);
    });

    it("excludes individually-unreadable members on a world-readable drive", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "doc-2"),
      );
      const syncManager = makeSyncManager("drive-1", [
        makeOutboxSyncOp("doc-1", 1),
        makeOutboxSyncOp("doc-2", 2),
      ]);
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      const result = await callPoll(
        subgraph,
        createContext({ userAddress: "0xreader" }),
      );

      const delivered = deliveredDocIds(result);
      expect(delivered).toContain("doc-1");
      expect(delivered).not.toContain("doc-2");
    });

    it("filters dead letters for documents the caller cannot read", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "doc-secret"),
      );
      const syncManager = makeSyncManager(
        "drive-1",
        [],
        [makeDeadLetter("doc-1"), makeDeadLetter("doc-secret")],
      );
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      const result = await callPoll(
        subgraph,
        createContext({ userAddress: "0xreader" }),
      );

      const dlDocs = result.deadLetters.map((d: any) => d.documentId);
      expect(dlDocs).toContain("doc-1");
      expect(dlDocs).not.toContain("doc-secret");
    });

    /**
     * The document's own policy, consulted alongside the host's tables rather
     * than instead of them. What the policy adds is that a refusal withholds:
     * the entry keeps its place in the outbox, so widening a grant serves it.
     */
    describe("with a serving gate", () => {
      const gateServing = (served: Record<string, string[]>): SyncScopeGate =>
        ({
          scopePredicateById: vi
            .fn()
            .mockImplementation((documentId: string) =>
              Promise.resolve((scope: string) =>
                (served[documentId] ?? []).includes(scope),
              ),
            ),
        }) as unknown as SyncScopeGate;

      beforeEach(() => {
        vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      });

      it("withholds an entry the document's policy does not serve", async () => {
        const syncManager = makeSyncManager("drive-1", [
          makeOutboxSyncOp("doc-open", 1),
          makeOutboxSyncOp("doc-closed", 2),
        ]);
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-open": ["global"], "doc-closed": ["auth"] }),
        );

        const result = await callPoll(
          subgraph,
          createContext({ userAddress: "0xreader" }),
        );

        expect(deliveredDocIds(result)).toEqual(["doc-open"]);
      });

      it("leaves the withheld entry's delivery counters untouched", async () => {
        const withheld = makeOutboxSyncOp("doc-closed", 1);
        const syncManager = makeSyncManager("drive-1", [withheld]);
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-closed": ["auth", "document"] }),
        );

        await callPoll(subgraph, createContext({ userAddress: "0xreader" }));

        expect(withheld.deliveredCount).toBe(0);
        expect(withheld.emittedCount).toBe(0);
        expect(withheld.executed).not.toHaveBeenCalled();
      });

      it("serves the entry once the policy widens", async () => {
        const entry = makeOutboxSyncOp("doc-later", 1);
        const syncManager = makeSyncManager("drive-1", [entry]);
        const closed = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-later": ["auth"] }),
        );
        const opened = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-later": ["auth", "global"] }),
        );

        const first = await callPoll(
          closed,
          createContext({ userAddress: "0xreader" }),
        );
        const second = await callPoll(
          opened,
          createContext({ userAddress: "0xreader" }),
        );

        expect(deliveredDocIds(first)).toEqual([]);
        expect(deliveredDocIds(second)).toEqual(["doc-later"]);
      });

      it("decides for the polling subject, not for a requested one", async () => {
        const gate = gateServing({ "doc-1": ["global"] });
        const syncManager = makeSyncManager("drive-1", [
          makeOutboxSyncOp("doc-1", 1),
        ]);
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gate,
        );

        await callPoll(
          subgraph,
          createContext({ userAddress: "0xreader", appKey: "did:key:zApp" }),
        );

        expect(gate.scopePredicateById).toHaveBeenCalledWith(
          "doc-1",
          { address: "0xreader", key: "did:key:zApp" },
          "main",
          undefined,
        );
      });

      it("withholds a dead letter no scope of which is served", async () => {
        const syncManager = makeSyncManager(
          "drive-1",
          [],
          [makeDeadLetter("doc-1"), makeDeadLetter("doc-closed")],
        );
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-1": ["global"], "doc-closed": [] }),
        );

        const result = await callPoll(
          subgraph,
          createContext({ userAddress: "0xreader" }),
        );

        expect(result.deadLetters.map((d: any) => d.documentId)).toEqual([
          "doc-1",
        ]);
      });

      it("intersects with the host's tables rather than replacing them", async () => {
        vi.mocked(mockAuthorizationService.canRead!).mockImplementation(
          (documentId: string) => Promise.resolve(documentId !== "doc-table"),
        );
        const syncManager = makeSyncManager("drive-1", [
          makeOutboxSyncOp("doc-table", 1),
          makeOutboxSyncOp("doc-open", 2),
        ]);
        const subgraph = buildSubgraph(
          mockAuthorizationService,
          syncManager,
          gateServing({ "doc-table": ["global"], "doc-open": ["global"] }),
        );

        const result = await callPoll(
          subgraph,
          createContext({ userAddress: "0xreader" }),
        );

        expect(deliveredDocIds(result)).toEqual(["doc-open"]);
      });

      /**
       * A channel accumulates what one subject is owed and carries that
       * subject's cursor, so serving it to a second subject would hand over
       * both.
       */
      describe("and a channel bound to an address", () => {
        it("serves the address the channel belongs to", async () => {
          const syncManager = makeSyncManager(
            "drive-1",
            [makeOutboxSyncOp("doc-1", 1)],
            [],
            "0xowner",
          );
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-1": ["global"] }),
          );

          const result = await callPoll(
            subgraph,
            createContext({ userAddress: "0xowner" }),
          );

          expect(deliveredDocIds(result)).toEqual(["doc-1"]);
        });

        it("refuses a poll under a different address", async () => {
          const syncManager = makeSyncManager(
            "drive-1",
            [makeOutboxSyncOp("doc-1", 1)],
            [],
            "0xowner",
          );
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-1": ["global"] }),
          );

          await expect(
            callPoll(subgraph, createContext({ userAddress: "0xthief" })),
          ).rejects.toThrow("Forbidden");
        });

        it("refuses an anonymous poll once the channel is claimed", async () => {
          const syncManager = makeSyncManager(
            "drive-1",
            [makeOutboxSyncOp("doc-1", 1)],
            [],
            "0xowner",
          );
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-1": ["global"] }),
          );

          await expect(callPoll(subgraph, createContext({}))).rejects.toThrow(
            "Forbidden",
          );
        });

        it("adopts an unbound channel for the first authenticated poll", async () => {
          const syncManager = makeSyncManager("drive-1", [
            makeOutboxSyncOp("doc-1", 1),
          ]);
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-1": ["global"] }),
          );

          await callPoll(subgraph, createContext({ userAddress: "0xadopter" }));

          expect(syncManager.bindRemote).toHaveBeenCalledWith(
            "channel-1",
            "0xadopter",
          );
        });

        /**
         * Adoption is a write, so it must not happen for a caller the coarse
         * drive check is about to refuse. Otherwise any authenticated address
         * claims a channel it can never poll, and `bindRemote` refuses to
         * rebind, so the rightful owner is locked out for good.
         */
        it("does not adopt a channel for a caller who cannot read the drive", async () => {
          vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
          const syncManager = makeSyncManager("drive-1", [
            makeOutboxSyncOp("doc-1", 1),
          ]);
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-1": ["global"] }),
          );

          await expect(
            callPoll(subgraph, createContext({ userAddress: "0xstranger" })),
          ).rejects.toThrow();

          expect(syncManager.bindRemote).not.toHaveBeenCalled();
        });

        it("serves an unbound channel to an anonymous subject through the gate", async () => {
          vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
          const syncManager = makeSyncManager("drive-1", [
            makeOutboxSyncOp("doc-public", 1),
            makeOutboxSyncOp("doc-private", 2),
          ]);
          const subgraph = buildSubgraph(
            mockAuthorizationService,
            syncManager,
            gateServing({ "doc-public": ["global"], "doc-private": ["auth"] }),
          );

          const result = await callPoll(subgraph, createContext({}));

          expect(deliveredDocIds(result)).toEqual(["doc-public"]);
          expect(syncManager.bindRemote).not.toHaveBeenCalled();
        });

        it("refuses nothing below the flag, where there is no gate", async () => {
          const syncManager = makeSyncManager(
            "drive-1",
            [makeOutboxSyncOp("doc-1", 1)],
            [],
            "0xowner",
          );
          const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

          const result = await callPoll(
            subgraph,
            createContext({ userAddress: "0xthief" }),
          );

          expect(deliveredDocIds(result)).toEqual(["doc-1"]);
        });
      });

      it("serves everything the tables allow when there is no gate", async () => {
        const syncManager = makeSyncManager("drive-1", [
          makeOutboxSyncOp("doc-1", 1),
        ]);
        const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

        const result = await callPoll(
          subgraph,
          createContext({ userAddress: "0xreader" }),
        );

        expect(deliveredDocIds(result)).toEqual(["doc-1"]);
      });
    });
  });

  // ============================================================
  // Mutation: pushSyncEnvelopes — canMutate per (document, action type) (S-C2)
  // ============================================================
  describe("Mutation: pushSyncEnvelopes", () => {
    const makeSyncManager = (boundAddress?: string, driveId = "drive-1") => {
      const inboxAdd = vi.fn();
      const notePoll = vi.fn();
      const syncManager = {
        bindRemote: vi.fn().mockResolvedValue(undefined),
        getById: vi.fn().mockReturnValue({
          meta: {
            id: "channel-1",
            name: "remote-1",
            collectionId: DriveCollectionId.forDrive(driveId),
            options: { sinceTimestampUtcMs: "0", boundAddress },
          },
          channel: { inbox: { add: inboxAdd }, notePoll },
        }),
      };
      return { syncManager, inboxAdd, notePoll };
    };

    /** Push never serves anything, so only the gate's presence matters here. */
    const servingGate = () =>
      ({
        scopePredicateById: vi.fn(),
      }) as unknown as SyncScopeGate;

    const operationFor = (
      documentId: string,
      type: string,
      ordinal = 0,
      input: Record<string, unknown> = {},
      index = ordinal,
    ) => ({
      operation: {
        action: {
          id: `action-${ordinal}`,
          type,
          timestampUtcMs: "0",
          input,
          scope: "global",
        },
        hash: "hash",
        index,
        skip: 0,
        timestampUtcMs: "0",
      },
      context: {
        documentId,
        documentType: "test/document",
        scope: "global",
        branch: "main",
        ordinal,
      },
    });

    const pushArgs = (
      operations: ReturnType<typeof operationFor>[] | null,
    ) => ({
      envelopes: [
        {
          type: "OPERATIONS",
          channelMeta: { id: "channel-1" },
          operations,
          cursor: null,
          key: null,
          dependsOn: null,
        },
      ],
    });

    const callPushSyncEnvelopes = (
      subgraph: ReactorSubgraph,
      ctx: any,
      operations: ReturnType<typeof operationFor>[] | null,
    ) => {
      const mutation = (subgraph.resolvers.Mutation as any)?.pushSyncEnvelopes;
      return mutation(null, pushArgs(operations), ctx);
    };

    it("should deny anonymous callers when canMutate resolves false", async () => {
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({});

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [
          operationFor("doc-123", "SET_NAME"),
        ]),
      ).rejects.toThrow("Forbidden");
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("should check canMutate against each operation's own document and action type", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callPushSyncEnvelopes(subgraph, ctx, [
        operationFor("doc-123", "SET_NAME", 0),
        operationFor("doc-456", "DELETE_NODE", 1),
      ]);

      expect(result).toBe(true);
      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-123",
        "SET_NAME",
        "0xpermitted",
      );
      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-456",
        "DELETE_NODE",
        "0xpermitted",
      );
      expect(inboxAdd).toHaveBeenCalled();
    });

    it("should deny when canMutate resolves false for any pushed operation", async () => {
      vi.mocked(mockAuthorizationService.canMutate!)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xunpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [
          operationFor("doc-123", "SET_NAME", 0),
          operationFor("doc-456", "DELETE_NODE", 1),
        ]),
      ).rejects.toThrow("Forbidden");
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("should check each distinct (document, action type) pair once", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const { syncManager } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await callPushSyncEnvelopes(subgraph, ctx, [
        operationFor("doc-123", "SET_NAME", 0),
        operationFor("doc-123", "SET_NAME", 1),
        operationFor("doc-123", "DELETE_NODE", 2),
      ]);

      expect(mockAuthorizationService.canMutate).toHaveBeenCalledTimes(2);
    });

    it("checks a pushed document-scope operation against the document its input names", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const { syncManager } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await callPushSyncEnvelopes(subgraph, ctx, [
        operationFor("doc-123", "DELETE_DOCUMENT", 0, {
          documentId: "doc-999",
        }),
      ]);

      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-999",
        "DELETE_DOCUMENT",
        "0xpermitted",
      );
    });

    const childEdge = (relationshipType: string) =>
      operationFor("doc-123", "ADD_RELATIONSHIP", 0, {
        sourceId: "doc-123",
        targetId: "doc-777",
        relationshipType,
      });

    it("requires write on the target of a pushed child edge", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(false);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [childEdge("child")]),
      ).rejects.toThrow("Forbidden");
      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        "doc-777",
        "0xpermitted",
      );
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("requires read on the target of a pushed edge of another type", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [childEdge("references")]),
      ).rejects.toThrow("Forbidden");
      expect(mockAuthorizationService.canRead).toHaveBeenCalledWith(
        "doc-777",
        "0xpermitted",
      );
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("checks a pushed model operation against its own document, whatever its input names", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId !== "doc-123"),
      );
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [
          operationFor("doc-123", "SET_NAME", 0, { documentId: "doc-own" }),
        ]),
      ).rejects.toThrow("Forbidden");
      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-123",
        "SET_NAME",
        "0xpermitted",
      );
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("refuses a pushed document-scope operation whose ids are not strings", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [
          operationFor("doc-123", "ADD_RELATIONSHIP", 0, {
            sourceId: "doc-123",
            targetId: 777,
            relationshipType: "child",
          }),
        ]),
      ).rejects.toThrow(/non-empty string/);
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("checks a pushed edge's target as the id it arrives as", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const result = await callPushSyncEnvelopes(subgraph, ctx, [
        childEdge("child"),
      ]);

      expect(result).toBe(true);
      expect(mockReactorClient.resolveIdOrSlug).not.toHaveBeenCalledWith(
        "doc-777",
        expect.anything(),
      );
      expect(inboxAdd).toHaveBeenCalled();
    });

    it("should pass envelopes without operations through without permission checks", async () => {
      const { syncManager } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({});

      const result = await callPushSyncEnvelopes(subgraph, ctx, null);

      expect(result).toBe(true);
      expect(mockAuthorizationService.canMutate).not.toHaveBeenCalled();
    });

    /**
     * The per-operation canMutate loop below is skipped entirely by an envelope
     * carrying no operations, so without the binding check a push is a way to
     * touch a channel -- and to report the liveness that keeps its held
     * operations from being reclaimed -- with no authorization at all.
     */
    it("should refuse a push to a channel bound to another subject", async () => {
      const { syncManager, inboxAdd, notePoll } = makeSyncManager("0xowner");
      const subgraph = buildSubgraph(
        mockAuthorizationService,
        syncManager,
        servingGate(),
      );

      await expect(
        callPushSyncEnvelopes(
          subgraph,
          createContext({ userAddress: "0xthief" }),
          null,
        ),
      ).rejects.toThrow("Forbidden");
      expect(notePoll).not.toHaveBeenCalled();
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    it("should refuse an anonymous push once the channel is claimed", async () => {
      const { syncManager } = makeSyncManager("0xowner");
      const subgraph = buildSubgraph(
        mockAuthorizationService,
        syncManager,
        servingGate(),
      );

      await expect(
        callPushSyncEnvelopes(subgraph, createContext({}), null),
      ).rejects.toThrow("Forbidden");
    });

    it("should let the bound subject push", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const { syncManager, inboxAdd } = makeSyncManager("0xowner");
      const subgraph = buildSubgraph(
        mockAuthorizationService,
        syncManager,
        servingGate(),
      );

      const result = await callPushSyncEnvelopes(
        subgraph,
        createContext({ userAddress: "0xowner" }),
        [operationFor("doc-123", "SET_NAME")],
      );

      expect(result).toBe(true);
      expect(inboxAdd).toHaveBeenCalled();
    });

    /**
     * Claiming a channel is a write, and unlike the poll path there is no drive
     * read check here to clear the claimant first -- so an address that could
     * never poll the channel would take it, and bindRemote refuses to rebind.
     */
    it("should not claim an unbound channel for the subject pushing to it", async () => {
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      const { syncManager } = makeSyncManager();
      const subgraph = buildSubgraph(
        mockAuthorizationService,
        syncManager,
        servingGate(),
      );

      await callPushSyncEnvelopes(
        subgraph,
        createContext({ userAddress: "0xstranger" }),
        [operationFor("doc-123", "SET_NAME")],
      );

      expect(syncManager.bindRemote).not.toHaveBeenCalled();
    });

    it("should refuse nothing below the flag, where there is no gate", async () => {
      const { syncManager } = makeSyncManager("0xowner");
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      await expect(
        callPushSyncEnvelopes(
          subgraph,
          createContext({ userAddress: "0xthief" }),
          null,
        ),
      ).resolves.toBe(true);
    });

    it("should report liveness only for an envelope that carries work", async () => {
      const { syncManager, notePoll } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);

      await callPushSyncEnvelopes(subgraph, createContext({}), null);
      expect(notePoll).not.toHaveBeenCalled();

      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(true);
      await callPushSyncEnvelopes(
        subgraph,
        createContext({ userAddress: "0xpermitted" }),
        [operationFor("doc-123", "SET_NAME")],
      );
      expect(notePoll).toHaveBeenCalledTimes(1);
    });

    it("should not let a forged (document, action type) pair collide and skip a check", async () => {
      // A space-joined key would let ("doc-x", "OP doc-y") and ("doc-x OP",
      // "doc-y") collide; each distinct pair must be authorized on its own.
      vi.mocked(mockAuthorizationService.canMutate!).mockImplementation(
        (documentId: string) => Promise.resolve(documentId === "doc-x"),
      );
      const { syncManager, inboxAdd } = makeSyncManager();
      const subgraph = buildSubgraph(mockAuthorizationService, syncManager);
      const ctx = createContext({ userAddress: "0xpermitted" });

      await expect(
        callPushSyncEnvelopes(subgraph, ctx, [
          operationFor("doc-x", "OP doc-y", 0),
          operationFor("doc-x OP", "doc-y", 1),
        ]),
      ).rejects.toThrow("Forbidden");
      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-x OP",
        "doc-y",
        "0xpermitted",
      );
      expect(inboxAdd).not.toHaveBeenCalled();
    });

    describe("a PURGE_DOCUMENT under DOCUMENT_PERMISSIONS", () => {
      let db: Kysely<DocumentPermissionDatabase>;
      let permissions: DocumentPermissionService;
      let subgraph: ReactorSubgraph;
      let inboxAdd: ReturnType<typeof vi.fn>;

      beforeEach(async () => {
        db = await openReactorPermissionStore();
        permissions = new DocumentPermissionService(db);
        await permissions.setDocumentOwner("doc-123", "0xowner");
        await permissions.setDocumentProtection("doc-123", false);
        await permissions.grantOperationPermission(
          "doc-123",
          "PURGE_DOCUMENT",
          "0xgrantee",
          "0xowner",
        );
        await permissions.grantPermission(
          "doc-123",
          "0xgrantee",
          "WRITE",
          "0xowner",
        );
        await permissions.grantPermission(
          "doc-123",
          "0xdocadmin",
          "ADMIN",
          "0xowner",
        );
        const authorization = createAuthorizationService(
          {
            admins: ["0xsupreme"],
            defaultProtection: false,
            policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
          },
          permissions,
          () => Promise.resolve([]),
        );
        const made = makeSyncManager();
        inboxAdd = made.inboxAdd;
        subgraph = buildSubgraph(authorization, made.syncManager);
      });

      afterEach(async () => {
        await db.destroy();
      });

      const pushPurge = (userAddress?: string, documentId = "doc-123") =>
        callPushSyncEnvelopes(subgraph, createContext({ userAddress }), [
          operationFor(documentId, "PURGE_DOCUMENT"),
        ]);

      it("refuses a caller whose operation row grants PURGE_DOCUMENT", async () => {
        expect(
          await permissions.hasOperationGrant(
            "doc-123",
            "PURGE_DOCUMENT",
            "0xgrantee",
          ),
        ).toBe(true);

        await expect(pushPurge("0xgrantee")).rejects.toThrow("Forbidden");
        expect(inboxAdd).not.toHaveBeenCalled();
      });

      it("refuses an anonymous caller on a document with no rows", async () => {
        await expect(pushPurge(undefined, "doc-open")).rejects.toThrow(
          "Forbidden",
        );
        expect(inboxAdd).not.toHaveBeenCalled();
      });

      it.each([
        ["a supreme admin", "0xsupreme"],
        ["the owner", "0xowner"],
        ["an ADMIN grantee", "0xdocadmin"],
      ])("accepts %s", async (_label, address) => {
        await expect(pushPurge(address)).resolves.toBe(true);
        expect(inboxAdd).toHaveBeenCalledTimes(1);
      });
    });

    /**
     * A document a push creates has no rows yet, so under defaultProtection it
     * would be refused, and the push with it. A caller who may write the
     * channel's drive is admitted: the document's rows are written first,
     * owned by the caller, and the checks pass through them.
     */
    describe("a document the push creates, under defaultProtection", () => {
      const DRIVE = "drive-1";
      const HOST = "0xhost";
      const BUILDER = "0xbuilder";
      const READER = "0xreader";
      let db: Kysely<DocumentPermissionDatabase>;
      let permissions: DocumentPermissionService;
      let authorization: IAuthorizationService;
      /** The ids the reactor's storage holds. */
      let stored: Set<string>;

      beforeEach(async () => {
        db = await openReactorPermissionStore();
        permissions = new DocumentPermissionService(db, {
          defaultProtection: true,
        });
        // The drive as a host pre-grants it: the builder writes, the reader reads.
        await permissions.initializeDocumentProtection(DRIVE, HOST, true);
        await permissions.grantPermission(DRIVE, BUILDER, "WRITE", HOST);
        await permissions.grantPermission(DRIVE, READER, "READ", HOST);
        authorization = createAuthorizationService(
          {
            admins: [],
            defaultProtection: true,
            policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
          },
          permissions,
          () => Promise.resolve([]),
        );
        stored = new Set([DRIVE]);
        mockReactorClient.isDocumentIdTaken = vi.fn((id: string) =>
          Promise.resolve(stored.has(id)),
        );
      });

      afterEach(async () => {
        await db.destroy();
      });

      const pushAs = (
        address: string | undefined,
        operations: ReturnType<typeof operationFor>[],
        made = makeSyncManager(undefined, DRIVE),
      ) =>
        callPushSyncEnvelopes(
          buildSubgraph(
            authorization,
            made.syncManager,
            undefined,
            permissions,
          ),
          createContext({ userAddress: address }),
          operations,
        );

      /** A sync manager with a channel per drive (`channel-<drive>`), each with its own inbox. */
      const makeChannels = (...driveIds: string[]) => {
        const inboxes = driveIds.map(() => vi.fn());
        const remotes = driveIds.map((driveId, i) => ({
          meta: {
            id: `channel-${driveId}`,
            name: `remote-${driveId}`,
            collectionId: DriveCollectionId.forDrive(driveId),
            options: { sinceTimestampUtcMs: "0" },
          },
          channel: { inbox: { add: inboxes[i] }, notePoll: vi.fn() },
        }));
        const syncManager = {
          bindRemote: vi.fn().mockResolvedValue(undefined),
          getById: vi.fn((id: string) => {
            const remote = remotes.find((it) => it.meta.id === id);
            if (!remote)
              throw new Error(`Remote with id '${id}' does not exist`);
            return remote;
          }),
        } as unknown as Partial<ISyncManager>;
        return { syncManager, inboxes };
      };

      /** One push of an envelope per drive's channel. */
      const pushToChannelsAs = (
        address: string,
        syncManager: Partial<ISyncManager>,
        envelopes: [driveId: string, ReturnType<typeof operationFor>[]][],
      ) => {
        const subgraph = buildSubgraph(
          authorization,
          syncManager,
          undefined,
          permissions,
        );
        const mutation = (subgraph.resolvers.Mutation as any)
          ?.pushSyncEnvelopes;
        return mutation(
          null,
          {
            envelopes: envelopes.map(([driveId, operations]) => ({
              type: "OPERATIONS",
              channelMeta: { id: `channel-${driveId}` },
              operations,
              cursor: null,
              key: null,
              dependsOn: null,
            })),
          },
          createContext({ userAddress: address }),
        );
      };

      /** Every row the store holds for the id, read past the cache. */
      const storedRows = async (documentId: string) => ({
        protection: await db
          .selectFrom("DocumentProtection")
          .select(["protected", "ownerAddress"])
          .where("documentId", "=", documentId)
          .execute(),
        grants: await db
          .selectFrom("DocumentPermission")
          .select(["userAddress", "permission", "grantedBy"])
          .where("documentId", "=", documentId)
          .orderBy("userAddress")
          .execute(),
      });

      const NO_ROWS = { protection: [], grants: [] };

      const create = (documentId: string, ordinal = 0) =>
        operationFor(documentId, "CREATE_DOCUMENT", ordinal, { documentId }, 0);

      const edge = (sourceId: string, targetId: string, ordinal = 0) =>
        operationFor(sourceId, "ADD_RELATIONSHIP", ordinal, {
          sourceId,
          targetId,
          relationshipType: "child",
        });

      /** A new document and the drive's edge to it, as a pusher sends them. */
      const createdIn = (documentId: string, driveId = DRIVE) => [
        create(documentId, 0),
        operationFor(documentId, "SET_NAME", 1),
        edge(driveId, documentId, 2),
      ];

      const rowsOf = async (documentId: string, address: string) => ({
        owner: await permissions.getDocumentOwner(documentId),
        protected: await permissions.isDocumentProtected(documentId),
        grant: await permissions.getUserPermission(documentId, address),
      });

      it("admits a new document in a drive the caller writes, owned by the caller, rows first", async () => {
        const made = makeSyncManager(undefined, DRIVE);
        const claim = vi.spyOn(permissions, "claimNewDocument");

        await expect(pushAs(BUILDER, createdIn("doc-new"), made)).resolves.toBe(
          true,
        );

        expect(made.inboxAdd).toHaveBeenCalledTimes(1);
        expect(claim).toHaveBeenCalledWith("doc-new", BUILDER, true);
        expect(claim.mock.invocationCallOrder[0]).toBeLessThan(
          made.inboxAdd.mock.invocationCallOrder[0],
        );
        expect(await storedRows("doc-new")).toEqual({
          protection: [{ protected: true, ownerAddress: BUILDER }],
          grants: [
            { userAddress: BUILDER, permission: "ADMIN", grantedBy: BUILDER },
          ],
        });
        expect(await rowsOf("doc-new", BUILDER)).toEqual({
          owner: BUILDER,
          protected: true,
          grant: "ADMIN",
        });
        // The drive's own rows are the host's, as they were.
        expect(await permissions.getDocumentOwner(DRIVE)).toBe(HOST);
      });

      it.each([
        ["a reader of the drive", READER],
        ["a stranger", "0xstranger"],
      ])(
        "refuses the same push from %s and writes nothing",
        async (_label, address) => {
          const made = makeSyncManager(undefined, DRIVE);

          await expect(
            pushAs(address, createdIn("doc-new"), made),
          ).rejects.toThrow("Forbidden");

          expect(made.inboxAdd).not.toHaveBeenCalled();
          expect(await rowsOf("doc-new", address)).toEqual({
            owner: null,
            protected: true,
            grant: null,
          });
          expect(await storedRows("doc-new")).toEqual(NO_ROWS);
        },
      );

      it("refuses a write to a missing document without a creation at index zero", async () => {
        for (const operation of [
          operationFor("doc-new", "SET_NAME"),
          operationFor("doc-new", "CREATE_DOCUMENT", 3, {
            documentId: "doc-new",
          }),
        ]) {
          await expect(pushAs(BUILDER, [operation])).rejects.toThrow(
            "Forbidden",
          );
          expect(await storedRows("doc-new")).toEqual(NO_ROWS);
        }
      });

      it("writes nothing for an anonymous push", async () => {
        const claim = vi.spyOn(permissions, "claimNewDocument");
        const made = makeSyncManager(undefined, DRIVE);

        await expect(
          pushAs(undefined, createdIn("doc-new"), made),
        ).rejects.toThrow("Forbidden");

        expect(claim).not.toHaveBeenCalled();
        expect(made.inboxAdd).not.toHaveBeenCalled();
        expect(await storedRows("doc-new")).toEqual(NO_ROWS);
      });

      it("refuses a CREATE_DOCUMENT for an id that exists, leaving its rows", async () => {
        stored.add("doc-victim");
        await permissions.initializeDocumentProtection(
          "doc-victim",
          "0xvictim",
          true,
        );
        const made = makeSyncManager(undefined, DRIVE);

        await expect(
          pushAs(BUILDER, createdIn("doc-victim"), made),
        ).rejects.toThrow("Forbidden");

        expect(made.inboxAdd).not.toHaveBeenCalled();
        expect(await rowsOf("doc-victim", BUILDER)).toEqual({
          owner: "0xvictim",
          protected: true,
          grant: null,
        });
      });

      it("writes no rows for a document that exists without any", async () => {
        // A document synced before admission existed: stored, never rowed.
        stored.add("doc-unrowed");
        const claim = vi.spyOn(permissions, "claimNewDocument");

        await expect(pushAs(BUILDER, createdIn("doc-unrowed"))).rejects.toThrow(
          "Forbidden",
        );

        expect(claim).not.toHaveBeenCalled();
        expect(await storedRows("doc-unrowed")).toEqual(NO_ROWS);
      });

      it("removes the rows it wrote when the inbox does not take the operations", async () => {
        const made = makeSyncManager(undefined, DRIVE);
        made.inboxAdd.mockImplementation(() => {
          throw new Error("inbox closed");
        });

        await expect(
          pushAs(BUILDER, createdIn("doc-new"), made),
        ).rejects.toThrow("inbox closed");

        expect(await rowsOf("doc-new", BUILDER)).toEqual({
          owner: null,
          protected: true,
          grant: null,
        });
      });

      it("removes the rows it wrote when another operation of the push is refused", async () => {
        stored.add("doc-other");
        await permissions.initializeDocumentProtection(
          "doc-other",
          "0xother",
          true,
        );
        const made = makeSyncManager(undefined, DRIVE);

        await expect(
          pushAs(
            BUILDER,
            [...createdIn("doc-new"), operationFor("doc-other", "SET_NAME", 3)],
            made,
          ),
        ).rejects.toThrow("Forbidden");

        expect(made.inboxAdd).not.toHaveBeenCalled();
        expect(await permissions.getDocumentOwner("doc-new")).toBeNull();
      });

      it("passes an edge whose target is a document the push creates, whatever the order", async () => {
        const made = makeSyncManager(undefined, DRIVE);

        await expect(
          pushAs(
            BUILDER,
            [
              edge(DRIVE, "doc-b", 0),
              edge("doc-a", "doc-b", 0),
              create("doc-a", 1),
              create("doc-b", 1),
            ],
            made,
          ),
        ).resolves.toBe(true);

        expect(made.inboxAdd).toHaveBeenCalledTimes(1);
        expect(await permissions.getDocumentOwner("doc-a")).toBe(BUILDER);
        expect(await permissions.getDocumentOwner("doc-b")).toBe(BUILDER);
      });

      it("keeps the rows an earlier push of the same document wrote", async () => {
        await permissions.initializeDocumentProtection(
          "doc-new",
          BUILDER,
          true,
        );
        const claim = vi.spyOn(permissions, "claimNewDocument");
        const made = makeSyncManager(undefined, DRIVE);
        made.inboxAdd.mockImplementation(() => {
          throw new Error("inbox closed");
        });

        await expect(
          pushAs(BUILDER, createdIn("doc-new"), made),
        ).rejects.toThrow("inbox closed");

        // The id has rows, so it is not claimed, and nothing is withdrawn.
        await expect(claim.mock.results[0]?.value).resolves.toBe(false);
        expect(await rowsOf("doc-new", BUILDER)).toEqual({
          owner: BUILDER,
          protected: true,
          grant: "ADMIN",
        });
      });

      it("admits the drive itself only on its own rows, and does not rewrite them", async () => {
        // The pre-granted drive arrives in the same push as its document.
        stored.delete(DRIVE);
        await expect(
          pushAs(BUILDER, [create(DRIVE, 0), ...createdIn("doc-new")]),
        ).resolves.toBe(true);
        expect(await permissions.getDocumentOwner(DRIVE)).toBe(HOST);
        expect(await permissions.getDocumentOwner("doc-new")).toBe(BUILDER);

        // A drive nobody granted is refused, its documents with it.
        const made = makeSyncManager(undefined, "drive-2");
        await expect(
          pushAs(BUILDER, [create("drive-2", 0), create("doc-2", 1)], made),
        ).rejects.toThrow("Forbidden");
        expect(made.inboxAdd).not.toHaveBeenCalled();
        expect(await permissions.getDocumentOwner("drive-2")).toBeNull();
        expect(await permissions.getDocumentOwner("doc-2")).toBeNull();
      });

      it("lets one of two concurrent pushes of a new id claim it, and refuses the other", async () => {
        const OTHER = "0xotherbuilder";
        await permissions.grantPermission(DRIVE, OTHER, "WRITE", HOST);
        // Both pushes pass the existence check before either claims.
        let checked = 0;
        let bothChecked!: () => void;
        const barrier = new Promise<void>((resolve) => {
          bothChecked = resolve;
        });
        mockReactorClient.isDocumentIdTaken = vi.fn(async () => {
          checked += 1;
          if (checked === 2) bothChecked();
          await barrier;
          return false;
        });
        const first = makeSyncManager(undefined, DRIVE);
        const second = makeSyncManager(undefined, DRIVE);

        const results = await Promise.allSettled([
          pushAs(BUILDER, createdIn("doc-race"), first),
          pushAs(OTHER, createdIn("doc-race"), second),
        ]);

        expect(results.map((result) => result.status).sort()).toEqual([
          "fulfilled",
          "rejected",
        ]);
        const refused = results.find(
          (result): result is PromiseRejectedResult =>
            result.status === "rejected",
        );
        expect(String(refused?.reason)).toMatch(/Forbidden/);
        const winner = results[0]?.status === "fulfilled" ? BUILDER : OTHER;
        expect(
          first.inboxAdd.mock.calls.length + second.inboxAdd.mock.calls.length,
        ).toBe(1);
        expect(await storedRows("doc-race")).toEqual({
          protection: [{ protected: true, ownerAddress: winner }],
          grants: [
            { userAddress: winner, permission: "ADMIN", grantedBy: winner },
          ],
        });
      });

      it.each([
        ["READ", "refuses the push"],
        ["WRITE", "admits the push by that grant alone"],
      ] as const)(
        "leaves an id with an operator's %s grant as it is, and %s",
        async (level, _outcome) => {
          await permissions.grantPermission("doc-pre", BUILDER, level, HOST);
          const claim = vi.spyOn(permissions, "claimNewDocument");
          const made = makeSyncManager(undefined, DRIVE);

          const pushed = pushAs(BUILDER, createdIn("doc-pre"), made);
          if (level === "READ") {
            await expect(pushed).rejects.toThrow("Forbidden");
            expect(made.inboxAdd).not.toHaveBeenCalled();
          } else {
            await expect(pushed).resolves.toBe(true);
            expect(made.inboxAdd).toHaveBeenCalledTimes(1);
          }

          await expect(claim.mock.results[0]?.value).resolves.toBe(false);
          expect(await storedRows("doc-pre")).toEqual({
            protection: [],
            grants: [
              { userAddress: BUILDER, permission: level, grantedBy: HOST },
            ],
          });
        },
      );

      it("refuses a push that creates documents in a drive the caller cannot write, writing nothing", async () => {
        const LOCKED = "drive-locked";
        stored.add(LOCKED);
        await permissions.initializeDocumentProtection(LOCKED, HOST, true);
        const { syncManager, inboxes } = makeChannels(DRIVE, LOCKED);

        // One new document in each drive.
        await expect(
          pushToChannelsAs(BUILDER, syncManager, [
            [DRIVE, createdIn("doc-a")],
            [LOCKED, createdIn("doc-b", LOCKED)],
          ]),
        ).rejects.toThrow("Forbidden");
        // One new document carried in both drives' channels.
        await expect(
          pushToChannelsAs(BUILDER, syncManager, [
            [DRIVE, [create("doc-c", 0)]],
            [LOCKED, [create("doc-c", 0)]],
          ]),
        ).rejects.toThrow("Forbidden");

        for (const inbox of inboxes) expect(inbox).not.toHaveBeenCalled();
        for (const documentId of ["doc-a", "doc-b", "doc-c"]) {
          expect(await storedRows(documentId)).toEqual(NO_ROWS);
        }
      });

      it("keeps the rows of documents one channel queued when another channel's inbox throws", async () => {
        const SECOND = "drive-second";
        stored.add(SECOND);
        await permissions.initializeDocumentProtection(SECOND, HOST, true);
        await permissions.grantPermission(SECOND, BUILDER, "WRITE", HOST);
        const { syncManager, inboxes } = makeChannels(DRIVE, SECOND);
        inboxes[1]!.mockImplementation(() => {
          throw new Error("inbox closed");
        });

        await expect(
          pushToChannelsAs(BUILDER, syncManager, [
            [DRIVE, createdIn("doc-a")],
            [SECOND, createdIn("doc-b", SECOND)],
          ]),
        ).rejects.toThrow("inbox closed");

        expect(inboxes[0]).toHaveBeenCalledTimes(1);
        expect(await storedRows("doc-a")).toEqual({
          protection: [{ protected: true, ownerAddress: BUILDER }],
          grants: [
            { userAddress: BUILDER, permission: "ADMIN", grantedBy: BUILDER },
          ],
        });
        expect(await storedRows("doc-b")).toEqual(NO_ROWS);
      });

      it("writes unprotected rows under defaultProtection false: the pusher manages, reads and writes are unchanged", async () => {
        const open = new DocumentPermissionService(db, {
          defaultProtection: false,
        });
        const openAuthorization = createAuthorizationService(
          {
            admins: [],
            defaultProtection: false,
            policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
          },
          open,
          () => Promise.resolve([]),
        );
        const id = "doc-open" as CanonicalDocumentId;
        const access = async () => ({
          reads: await Promise.all(
            ["0xstranger", undefined].map((caller) =>
              openAuthorization.canRead(id, caller),
            ),
          ),
          writes: await Promise.all(
            ["0xstranger", undefined].map((caller) =>
              openAuthorization.canWrite(id, caller),
            ),
          ),
        });
        const before = await access();
        expect(await openAuthorization.canManage(id, BUILDER)).toBe(false);
        const made = makeSyncManager(undefined, DRIVE);

        await expect(
          callPushSyncEnvelopes(
            buildSubgraph(openAuthorization, made.syncManager, undefined, open),
            createContext({ userAddress: BUILDER }),
            createdIn(id),
          ),
        ).resolves.toBe(true);

        expect(await storedRows(id)).toEqual({
          protection: [{ protected: false, ownerAddress: BUILDER }],
          grants: [
            { userAddress: BUILDER, permission: "ADMIN", grantedBy: BUILDER },
          ],
        });
        expect(await access()).toEqual(before);
        expect(before).toEqual({ reads: [true, true], writes: [true, true] });
        expect(await openAuthorization.canManage(id, BUILDER)).toBe(true);
      });
    });
  });

  // ============================================================
  // OPEN policy — all access allowed for anyone
  // ============================================================
  describe("OPEN policy behavior", () => {
    let openSubgraph: ReactorSubgraph;

    beforeEach(() => {
      const openAuthSvc: Partial<IAuthorizationService> = {
        config: {
          admins: [],
          defaultProtection: false,
          policy: AuthorizationPolicy.OPEN,
        },
        isSupremeAdmin: vi.fn().mockReturnValue(true),
        canCreate: vi.fn().mockReturnValue(true),
        canRead: vi.fn().mockResolvedValue(true),
        canWrite: vi.fn().mockResolvedValue(true),
        canManage: vi.fn().mockResolvedValue(true),
        canMutate: vi.fn().mockResolvedValue(true),
      };
      openSubgraph = buildSubgraph(openAuthSvc);
    });

    it("should allow document reads for any user (including anonymous)", async () => {
      const ctx = createContext({});
      const query = (openSubgraph.resolvers.Query as any)?.document;

      const result = await query(null, { identifier: "doc-123" }, ctx);

      expect(result).toBeDefined();
    });

    it("should allow mutations for any user (including anonymous)", async () => {
      const ctx = createContext({});
      const mutation = (openSubgraph.resolvers.Mutation as any)?.deleteDocument;

      const result = await mutation(null, { identifier: "doc-123" }, ctx);

      expect(result).toBe(true);
    });

    it("should return all findDocuments items without per-item filtering", async () => {
      const ctx = createContext({});
      const query = (openSubgraph.resolvers.Query as any)?.findDocuments;

      const result = await query(null, { search: {} }, ctx);

      expect(result.items).toHaveLength(1);
    });
  });

  // ============================================================
  // Permission Inheritance
  // ============================================================
  describe("Permission Inheritance", () => {
    it("should allow access to child when canRead resolves true (hierarchy check)", async () => {
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xpermitted" });

      const query = (reactorSubgraph.resolvers.Query as any)?.document;
      const result = await query(null, { identifier: "child-doc" }, ctx);

      expect(result).toBeDefined();
      expect(mockAuthorizationService.canRead).toHaveBeenCalled();
    });
  });

  // ============================================================
  // Edge Cases
  // ============================================================
  describe("Edge Cases", () => {
    it("should handle document not found gracefully", async () => {
      vi.mocked(mockReactorClient.get!).mockResolvedValue(null as any);
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      // Should throw an error (not Forbidden, but a processing error)
      await expect(
        query(null, { identifier: "non-existent" }, ctx),
      ).rejects.toThrow();
    });

    it("should throw error when document is null in result", async () => {
      vi.mocked(mockReactorClient.get!).mockResolvedValue(
        null as unknown as PHDocument,
      );
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xadmin" });

      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      // The resolver throws when trying to convert null document to GraphQL
      await expect(
        query(null, { identifier: "non-existent" }, ctx),
      ).rejects.toThrow();
    });

    it("should handle unauthenticated user (no user address) — canRead false → Forbidden", async () => {
      const ctx = createContext({});

      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      await expect(query(null, { identifier: "doc-123" }, ctx)).rejects.toThrow(
        "Forbidden",
      );
    });
  });

  // ============================================================
  // S-C1: a slug must be resolved to its canonical id before the
  // per-document authorization check, so the decision layer and the
  // data layer agree on the subject.
  // ============================================================
  describe("S-C1: slug addressing is resolved before the auth check", () => {
    it("checks the canonical id (not the slug) when reading by slug", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockResolvedValue(
        "doc-123",
      );
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xnonowner" });
      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      await expect(query(null, { identifier: "my-slug" }, ctx)).rejects.toThrow(
        "Forbidden",
      );

      expect(mockReactorClient.resolveIdOrSlug).toHaveBeenCalledWith("my-slug");
      expect(mockAuthorizationService.canRead).toHaveBeenCalledWith(
        "doc-123",
        "0xnonowner",
      );
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalledWith(
        "my-slug",
        expect.anything(),
      );
    });

    it("allows a slug-addressed read when the canonical id is authorized", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockResolvedValue(
        "doc-123",
      );
      vi.mocked(mockAuthorizationService.canRead!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xowner" });
      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      const result = await query(null, { identifier: "my-slug" }, ctx);

      expect(result).toBeDefined();
      expect(mockAuthorizationService.canRead).toHaveBeenCalledWith(
        "doc-123",
        "0xowner",
      );
    });

    it("denies a slug-addressed mutation when the canonical id lacks the grant", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockResolvedValue(
        "doc-123",
      );
      vi.mocked(mockAuthorizationService.canMutate!).mockResolvedValue(false);
      const ctx = createContext({ userAddress: "0xattacker" });
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.mutateDocument;

      await expect(
        mutation(
          null,
          { documentIdentifier: "my-slug", actions: [{ type: "SET_NAME" }] },
          ctx,
        ),
      ).rejects.toThrow("Forbidden");

      expect(mockAuthorizationService.canMutate).toHaveBeenCalledWith(
        "doc-123",
        "SET_NAME",
        "0xattacker",
      );
    });

    it("returns Forbidden (not a not-found error) for an unresolvable identifier", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockRejectedValue(
        new Error("Document not found: ghost"),
      );
      const ctx = createContext({ userAddress: "0xuser" });
      const query = (reactorSubgraph.resolvers.Query as any)?.document;

      const error = await query(null, { identifier: "ghost" }, ctx).catch(
        (e: Error) => e,
      );

      expect(error.message).toContain("Forbidden");
      expect(error.message).not.toContain("Document not found");
      expect(mockAuthorizationService.canRead).not.toHaveBeenCalled();
    });

    it("passes the canonical id to the delete data path, not the slug", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockResolvedValue(
        "doc-123",
      );
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xwriter" });
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.deleteDocument;

      await mutation(null, { identifier: "my-slug" }, ctx);

      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        "doc-123",
        "0xwriter",
      );
      // #resolveDriveId resolves the drive via the canonical id, proving the
      // data path no longer sees the raw slug.
      expect(mockReactorClient.get).toHaveBeenCalledWith("doc-123");
    });

    it("resolves each distinct identifier once across a batch (per-request memo)", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockImplementation(
        (identifier: string) =>
          Promise.resolve(identifier === "slug-a" ? "uuid-a" : "uuid-b"),
      );
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xwriter" });
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.deleteDocuments;

      await mutation(
        null,
        { identifiers: ["slug-a", "slug-a", "slug-b"] },
        ctx,
      );

      const calls = vi
        .mocked(mockReactorClient.resolveIdOrSlug!)
        .mock.calls.map(([id]) => id);
      expect(calls.filter((id) => id === "slug-a")).toHaveLength(1);
      expect(calls.filter((id) => id === "slug-b")).toHaveLength(1);
    });

    it("resolves source and target independently in moveRelationship", async () => {
      vi.mocked(mockReactorClient.resolveIdOrSlug!).mockImplementation(
        (identifier: string) =>
          Promise.resolve(
            identifier === "source-slug" ? "source-uuid" : "target-uuid",
          ),
      );
      vi.mocked(mockAuthorizationService.canWrite!).mockResolvedValue(true);
      const ctx = createContext({ userAddress: "0xwriter" });
      const mutation = (reactorSubgraph.resolvers.Mutation as any)
        ?.moveRelationship;

      await mutation(
        null,
        {
          sourceParentIdentifier: "source-slug",
          targetParentIdentifier: "target-slug",
          targetIdentifier: "child-uuid",
          relationshipType: "child",
        },
        ctx,
      );

      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        "source-uuid",
        "0xwriter",
      );
      expect(mockAuthorizationService.canWrite).toHaveBeenCalledWith(
        "target-uuid",
        "0xwriter",
      );
    });

    it("does not resolve slugs under OPEN policy (supreme-admin bypass)", async () => {
      const openAuthSvc: Partial<IAuthorizationService> = {
        config: {
          admins: [],
          defaultProtection: false,
          policy: AuthorizationPolicy.OPEN,
        },
        isSupremeAdmin: vi.fn().mockReturnValue(true),
        canRead: vi.fn().mockResolvedValue(true),
      };
      const openSubgraph = buildSubgraph(openAuthSvc);
      const ctx = createContext({ userAddress: "0xanyone" });
      const query = (openSubgraph.resolvers.Query as any)?.document;

      await query(null, { identifier: "any-slug" }, ctx);

      expect(mockReactorClient.resolveIdOrSlug).not.toHaveBeenCalled();
    });
  });
});
