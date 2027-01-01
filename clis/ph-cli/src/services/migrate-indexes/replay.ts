import {
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import {
  baseDocumentModels,
  createIndexReplayHost,
  type IndexRoutesConfig,
  type SubgraphClass,
} from "@powerhousedao/reactor-api";
import {
  addFile,
  driveCreateDocument,
} from "@powerhousedao/shared/document-drive";
import { testSigner } from "@powerhousedao/shared/testing";
import {
  ConsoleLogger,
  withSignaturePolicy,
  type DocumentModelModule,
  type IndexHandle,
  type IndexSelectorProgram,
  type SubgraphIndexBinding,
} from "document-model";
import type { ProjectDefinitions } from "document-model/tooling";
import type { ProjectModules } from "@powerhousedao/codegen/utils";
import type { Fixture } from "./parity.js";

export type Candidate = {
  name: string;
  entry: SubgraphClass;
  bindings: ReadonlyMap<string, SubgraphIndexBinding>;
  programs?: readonly IndexSelectorProgram[];
};

function isModel(value: unknown): value is DocumentModelModule {
  return (
    !!value &&
    typeof value === "object" &&
    "reducer" in value &&
    typeof value.reducer === "function" &&
    "documentModel" in value &&
    "utils" in value
  );
}

async function liveModels(
  project: ProjectDefinitions,
  modules: ProjectModules,
) {
  const models = new Set<DocumentModelModule>();
  for (const specifier of new Set(
    project.artifacts.map((artifact) => artifact.source.specifier),
  )) {
    const namespace = await modules.importModule(specifier);
    for (const value of Object.values(namespace))
      if (isModel(value)) models.add(value);
  }
  return [...models];
}

type Sources = Fixture["sources"];

async function seed(
  { write }: InProcessReactorClientModule,
  models: readonly DocumentModelModule[],
  sources: Sources,
) {
  const drives = new Set([
    ...sources.membership.map((edge) => edge.driveId),
    ...Object.values(sources.policy).flatMap((policy) => policy.drives),
  ]);
  const folders = new Map<string, string>();
  for (const id of drives) {
    const drive = driveCreateDocument({
      global: { name: id, icon: null, nodes: [] },
    });
    await (
      await write.create(withSignaturePolicy(drive, "legacy", { id }))
    ).readable;
    if (!sources.membership.some((edge) => edge.driveId === id && !edge.direct))
      continue;
    const folder = await write.drives.addFolder(id, "Nested");
    await folder.readable;
    folders.set(id, folder.nodeId);
  }
  for (const { header, state } of sources.documents) {
    const model = models.find(
      (item) =>
        item.documentModel.global.id === header.documentType &&
        (item.version ?? 1) === state.document.version,
    );
    if (!model || header.branch !== "main")
      throw new Error("Each fixture needs a declared model version on main.");
    const document = model.utils.createDocument({
      global: state.global,
    } as Parameters<typeof model.utils.createDocument>[0]);
    document.header.name = header.id;
    await (
      await write.create(
        withSignaturePolicy(document, "legacy", { id: header.id }),
      )
    ).readable;
    const memberships = new Map<string, boolean>();
    for (const edge of sources.membership.filter(
      (edge) => edge.documentId === header.id,
    )) {
      memberships.set(
        edge.driveId,
        edge.direct || memberships.get(edge.driveId) === true,
      );
    }
    for (const [driveId, direct] of memberships) {
      await (
        await write.addRelationship(driveId, header.id, "child")
      ).readable;
      const action = addFile({
        id: header.id,
        name: header.id,
        documentType: header.documentType,
        ...(!direct && { parentFolder: folders.get(driveId) }),
      });
      await (
        await write.execute(driveId, "main", [action])
      ).readable;
    }
  }
}

function routes(
  candidate: Candidate,
  plans: readonly IndexHandle[],
  policy: () => Sources["policy"],
): IndexRoutesConfig {
  const fields: [string, string][] = [];
  const audiences = new Set<string>();
  for (const [coordinate, { definition }] of candidate.bindings) {
    if (definition.role === "container") continue;
    fields.push([candidate.name, coordinate]);
    if (definition.role === "data" && definition.audience)
      audiences.add(definition.audience);
  }
  for (const handle of plans) {
    if (handle.access?.audience) audiences.add(handle.access.audience);
    for (const dependency of handle.dependencies)
      for (const name of dependency.audiences ?? []) audiences.add(name);
  }
  return {
    routes: [{ kind: "graphql", fields }],
    limits: { pageSize: 1 },
    audiences: Object.fromEntries(
      [...audiences].map((name) => [name, { policy: name, version: 1 }]),
    ),
    resolvePolicy: (ref) => (user) =>
      !!user &&
      policy()[user.address]?.audiences?.includes(ref.policy) === true,
    authorize(user, id, branch) {
      const caller = user && policy()[user.address];
      return (
        !!caller &&
        branch === "main" &&
        (caller.documents.includes(id) || caller.drives.includes(id))
      );
    },
  };
}

async function start(
  project: ProjectDefinitions,
  modules: ProjectModules,
  candidate: Candidate,
  sources: Sources,
) {
  const models = await liveModels(project, modules);
  const logger = new ConsoleLogger(["migration"]);
  logger.level = "error";
  const declarations = project.indexDeclarations;
  const plans = declarations?.plans.map((item) => item.plan) ?? [];
  const builder = new ReactorBuilder()
    .withLogger(logger)
    .withDocumentModelSources([
      ...baseDocumentModels.map(([, model]) => model),
      ...models,
    ]);
  if (declarations) {
    builder.withModelIndexes({
      packageName: declarations.packageName,
      indexes: Object.fromEntries(
        plans
          .filter((plan) => plan.source === "package")
          .map((plan) => [plan.name, plan]),
      ),
      indexRestrictions: declarations.restrictions,
      indexSelectorPrograms: candidate.programs,
    });
  }
  const clients = await new ReactorClientBuilder()
    .withLogger(logger)
    .withReactorBuilder(builder)
    .withSigner(await testSigner())
    .buildModule();
  let manager: Awaited<ReturnType<typeof createIndexReplayHost>> | undefined;
  let policy = sources.policy;
  const dispose = async () => {
    try {
      await manager?.shutdown();
    } finally {
      await clients.reactorModule?.shutdown();
    }
  };
  try {
    await seed(clients, models, sources);
    const graph = await createIndexReplayHost({
      readClient: clients.read,
      writeClient: clients.callerWrite,
      logger,
      subgraphs: [candidate.entry],
      indexes: routes(candidate, plans, () => policy),
    });
    manager = graph;
    return {
      dispose,
      async replay(fixture: Fixture) {
        policy = fixture.sources.policy;
        return await graph.executeSubgraph(candidate.name, {
          query: fixture.operation,
          variables: fixture.variables,
          user: {
            address: fixture.caller.id,
            chainId: 1,
            networkId: "eip155",
            appKey: "synthetic",
          },
        });
      },
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export async function withReactor(
  project: ProjectDefinitions,
  modules: ProjectModules,
  candidate: Candidate,
  run: (replay: (fixture: Fixture) => Promise<unknown>) => Promise<void>,
) {
  let host: Awaited<ReturnType<typeof start>> | undefined;
  let state: string | undefined;
  try {
    await run(async (fixture) => {
      const { documents, membership, policy } = fixture.sources;
      const drives = [
        ...new Set(Object.values(policy).flatMap((entry) => entry.drives)),
      ].sort();
      const next = JSON.stringify([documents, membership, drives]);
      if (!host || state !== next) {
        await host?.dispose();
        host = undefined;
        host = await start(project, modules, candidate, fixture.sources);
        state = next;
      }
      return await host.replay(fixture);
    });
  } finally {
    await host?.dispose();
  }
}
