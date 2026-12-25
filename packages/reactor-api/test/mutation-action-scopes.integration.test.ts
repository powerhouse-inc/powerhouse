import {
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import { reactorDriveDocumentModelModule } from "@powerhousedao/reactor-drive";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { testSigner } from "@powerhousedao/shared/testing";
import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HOST, openAuthorization } from "./utils/read-gate-fixture.js";
import {
  startReactorHttpServer,
  type ReactorHttpServer,
} from "./utils/reactor-http-server.js";

const TYPE = "test/notes";
const FAMILY = "test/note-family";
const ON_DEMAND = "test/notes-on-demand";

/** `SET_NOTE` in the given scope of one version. */
function notesVersion<const Version extends number>(
  id: string,
  version: Version,
  scope: "global" | "local",
) {
  const noteState = (name: string) => ({
    schema: ph.object(name, { fields: { note: ph.String() } }),
    initialValue: { note: null },
  });
  const model = defineDocumentModel({
    id,
    name: "Notes",
    description: "",
    extension: "note",
    author: { name: "Powerhouse" },
    version,
    scopes: {
      global: noteState("NotesState"),
      local: noteState("NotesLocalState"),
    },
  });
  const input = { note: ph.String({ required: true }) };
  return model.version({
    modules: [
      model.module("notes", {
        operations: (scopes) => ({
          setNote: scopes[scope]({
            input,
            reduce(state, { note }) {
              state.note = note;
            },
          }),
        }),
      }),
    ],
  });
}

const notes = (id: string) =>
  materialize(notesVersion(id, 1, "global")) as unknown as DocumentModelModule;

/** `SET_NOTE` is local in version 1 and global in version 2. */
const family = materialize(
  defineDocumentModelFamily({
    versions: [
      notesVersion(FAMILY, 1, "local"),
      notesVersion(FAMILY, 2, "global"),
    ],
    upgradeManifest: {
      documentType: FAMILY,
      latestVersion: 2,
      supportedVersions: [1, 2] as const,
      upgrades: {
        v2: {
          toVersion: 2,
          upgradeReducer: (document) => document,
          description: "",
        },
      },
    },
  }),
);
const familyModules = family.modules as unknown as DocumentModelModule[];

/** A model as older packages stored it, with its operation under `name`. */
function storedAs(id: string, name: string): DocumentModelModule {
  const module = notes(id);
  const documentModel = structuredClone(module.documentModel);
  documentModel.global.specifications[0].modules[0].operations[0].name = name;
  return { ...module, documentModel };
}

const action = (type: string, scope: string, input: object) => ({
  id: randomUUID(),
  type,
  scope,
  input,
  timestampUtcMs: new Date().toISOString(),
});
const setNote = (scope: string) => action("SET_NOTE", scope, { note: "x" });

type SentAction = ReturnType<typeof action>;
type Sent = { id: string; branch: string; actions: SentAction[] };

const direct = ({ id, branch, actions }: Sent) => ({ id, branch, actions });
const MUTATIONS: Record<
  string,
  { query: string; variables: (sent: Sent) => object }
> = {
  execute: {
    query: `mutation ($id: String!, $actions: [ActionInput!]!, $branch: String) {
      execute(documentIdOrSlug: $id, actions: $actions, branch: $branch) { id }
    }`,
    variables: direct,
  },
  executeAsync: {
    query: `mutation ($id: String!, $actions: [ActionInput!]!, $branch: String) {
      executeAsync(documentIdOrSlug: $id, actions: $actions, branch: $branch) { id }
    }`,
    variables: direct,
  },
  executeBatch: {
    query: `mutation ($jobs: [ExecutionJobInput!]!) {
      executeBatch(jobs: $jobs) { jobs { key } }
    }`,
    variables: ({ id, branch, actions }) => ({
      jobs: [
        {
          key: "job",
          documentIdOrSlug: id,
          scope: actions[0]?.scope ?? "global",
          branch,
          actions,
          dependsOn: [],
        },
      ],
    }),
  },
  mutateDocument: {
    query: `mutation ($id: String!, $actions: [JSONObject!]!, $branch: String) {
      mutateDocument(documentIdentifier: $id, actions: $actions, view: { branch: $branch }) { id }
    }`,
    variables: direct,
  },
  mutateDocumentAsync: {
    query: `mutation ($id: String!, $actions: [JSONObject!]!, $branch: String) {
      mutateDocumentAsync(documentIdentifier: $id, actions: $actions, view: { branch: $branch })
    }`,
    variables: direct,
  },
};

type Reply = {
  data?: unknown;
  errors?: { message: string; extensions?: { code?: string } }[];
};

async function post(
  { url }: ReactorHttpServer,
  query: string,
  variables: object,
): Promise<Reply> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as Reply;
}

function send(
  server: ReactorHttpServer,
  mutation: string,
  id: string,
  actions: SentAction[],
  branch = "main",
): Promise<Reply> {
  const { query, variables } = MUTATIONS[mutation];
  return post(server, query, variables({ id, branch, actions }));
}

const refusal = (type: string, declared: string, named: string) => [
  expect.objectContaining({
    message: `${type} applies to the "${declared}" scope, but its action names "${named}"`,
    extensions: expect.objectContaining({ code: "BAD_USER_INPUT" }) as unknown,
  }) as unknown,
];

const createActions = (id: string, type: string, branch = "main") => [
  action("CREATE_DOCUMENT", "document", {
    model: type,
    version: 0,
    documentId: id,
    signing: {
      signature: id,
      publicKey: {},
      nonce: "",
      createdAtUtcIso: new Date().toISOString(),
      documentType: type,
    },
    slug: id,
    name: "Notes",
    branch,
    meta: {},
    protocolVersions: { "base-reducer": 2 },
  }),
  action("UPGRADE_DOCUMENT", "document", {
    model: type,
    fromVersion: 0,
    toVersion: 1,
    documentId: id,
    initialState: {
      auth: {},
      document: { version: 1 },
      global: { note: null },
      local: { note: null },
    },
  }),
];

/** The stored rows after the two that create the document. */
async function storedRows(
  { reactor }: InProcessReactorClientModule,
  id: string,
  branch = "main",
) {
  const byScope = await reactor.getOperations(id, { branch });
  return Object.values(byScope)
    .flatMap(({ results }) => results)
    .filter(({ action: { type } }) => !type.endsWith("E_DOCUMENT"))
    .map(({ action: { type, scope }, error }) => [type, scope, error]);
}

let module: InProcessReactorClientModule;
let server: ReactorHttpServer;
let closedServer: ReactorHttpServer;

beforeAll(async () => {
  module = await new ReactorClientBuilder()
    .withSigner(await testSigner(HOST))
    .withDocumentModelLoader({
      load: (type) =>
        type === ON_DEMAND
          ? Promise.resolve(notes(ON_DEMAND))
          : Promise.reject(new Error(`No model ${type}`)),
    })
    .withReactorBuilder(
      new ReactorBuilder()
        .withDocumentModelSources([
          driveDocumentModelModule as unknown as DocumentModelModule,
          reactorDriveDocumentModelModule as unknown as DocumentModelModule,
          notes(TYPE),
          ...familyModules,
          storedAs("test/spaced-name", "Set note"),
          storedAs("test/base-name", "NOOP"),
        ])
        .withUpgradeManifests([family.upgradeManifest]),
    )
    .buildModule();
  server = await startReactorHttpServer(module, openAuthorization);
  closedServer = await startReactorHttpServer(module, {
    ...openAuthorization,
    isSupremeAdmin: () => false,
    canWrite: () => Promise.resolve(false),
    canMutate: () => Promise.resolve(false),
  });
});

afterAll(async () => {
  await server.close();
  await closedServer.close();
  module.reactor.kill();
});

async function create(type = TYPE, documentModelVersion?: number) {
  const handle = await module.write.createEmpty(type, { documentModelVersion });
  return (await handle.readable).documentId;
}

const stored = (id: string, count: number) =>
  expect.poll(async () => (await storedRows(module, id)).length).toBe(count);

it("isn't checked for a document that the batch upgrades", async () => {
  const id = await create(FAMILY, 1);
  const other = await create(FAMILY, 2);
  const { header } = await module.read.get(id);
  const job = (key: string, documentIdOrSlug: string, sent: SentAction) => ({
    key,
    documentIdOrSlug,
    scope: sent.scope,
    branch: "main",
    actions: [sent],
    dependsOn: key === "upgrade" ? [] : ["upgrade"],
  });
  const upgrade = action("UPGRADE_DOCUMENT", "document", {
    documentId: id,
    model: FAMILY,
    fromVersion: 1,
    toVersion: 2,
    revision: header.revision,
  });
  const batch = (...jobs: ReturnType<typeof job>[]) =>
    post(server, MUTATIONS.executeBatch.query, {
      jobs: [job("upgrade", id, upgrade), ...jobs],
    });

  const refused = await batch(job("other", other, setNote("local")));
  expect(refused.errors?.[0].extensions?.code).toBe("BAD_USER_INPUT");
  expect(await storedRows(module, other)).toEqual([]);

  const { errors } = await batch(job("note", id, setNote("global")));
  expect(errors).toBeUndefined();
  expect((await module.read.get(id)).state).toMatchObject({
    document: { version: 2 },
    global: { note: "x" },
  });
});

// Each mutation passes the actions and the branch on by itself.
describe.each(Object.keys(MUTATIONS))("the scope %s receives", (mutation) => {
  it("must be the operation's, or nothing is stored", async () => {
    const id = await create();
    const refused = await send(server, mutation, id, [
      setNote("global"),
      setNote("local"),
    ]);
    expect(refused.errors).toEqual(refusal("SET_NOTE", "global", "local"));

    const accepted = await send(server, mutation, id, [setNote("global")]);
    expect(accepted.errors).toBeUndefined();
    await stored(id, 1);
    expect(await storedRows(module, id)).toEqual([
      ["SET_NOTE", "global", undefined],
    ]);
  });

  it("is checked on the branch the caller names", async () => {
    const id = randomUUID();
    // The document isn't there yet, so the actions that create it pass.
    const created = await send(
      server,
      mutation,
      id,
      createActions(id, TYPE, "draft"),
      "draft",
    );
    expect(created.errors).toBeUndefined();
    await expect
      .poll(() =>
        module.read.get(id, { branch: "draft" }).then(
          () => true,
          () => false,
        ),
      )
      .toBe(true);

    expect(
      (await send(server, mutation, id, [setNote("local")], "draft")).errors,
    ).toEqual(refusal("SET_NOTE", "global", "local"));
    expect(await storedRows(module, id, "draft")).toEqual([]);
  });
});

// The five mutations share the check, so one of them shows its rules.
describe("the scope of an action", () => {
  const execute = (id: string, sent: SentAction, to = server) =>
    send(to, "execute", id, [sent]);

  it("is read from the version of the document, not the latest", async () => {
    const id = await create(FAMILY, 1);
    expect((await execute(id, setNote("global"))).errors).toEqual(
      refusal("SET_NOTE", "local", "global"),
    );
    expect((await execute(id, setNote("local"))).errors).toBeUndefined();
  });

  it("is checked for an operation stored under a spaced name", async () => {
    const id = await create("test/spaced-name");
    expect((await execute(id, setNote("local"))).errors).toEqual(
      refusal("SET_NOTE", "global", "local"),
    );
  });

  it("may be any scope for a reactor-drive's folder actions", async () => {
    const id = await create("powerhouse/reactor-drive");
    const input = { folderId: "f1", parentFolderId: null, name: "Reports" };
    for (const scope of ["document", "global"]) {
      const { errors } = await execute(id, action("ADD_FOLDER", scope, input));
      expect(errors).toBeUndefined();
    }
    expect((await storedRows(module, id)).sort()).toEqual([
      ["ADD_FOLDER", "document", undefined],
      ["ADD_FOLDER", "global", undefined],
    ]);
  });

  it("may be any scope for a base action the model also names", async () => {
    const id = await create("test/base-name");
    const { errors } = await execute(id, action("NOOP", "local", {}));
    expect(errors).toBeUndefined();
  });

  it("is left to the reactor when the model isn't loaded yet", async () => {
    const id = randomUUID();
    await send(server, "execute", id, createActions(id, ON_DEMAND));
    module.reactorModule!.documentModelRegistry.unregisterModules(ON_DEMAND);

    const { errors } = await execute(id, setNote("global"));
    expect(errors).toBeUndefined();
    await stored(id, 1);
  });

  it("is checked only for a caller who may write", async () => {
    const { errors } = await execute(
      await create(),
      setNote("local"),
      closedServer,
    );
    expect(errors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("Forbidden") as unknown,
      }),
    ]);
  });
});
