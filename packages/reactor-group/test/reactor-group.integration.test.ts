import { MemoryFS, PGlite } from "@electric-sql/pglite";
import {
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
  runMigrations,
  verifyActionSignature,
  type IReactorClient,
} from "@powerhousedao/reactor";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import {
  documentModelDocumentModelModule,
  type DocumentOf,
} from "document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ReactorGroup } from "../document-models/reactor-group/index.js";
import { createP256Signer } from "./utils/p256-signer.js";

const { actions, utils } = ReactorGroup;

type ReactorGroupDocument = DocumentOf<typeof ReactorGroup>;

describe("ReactorGroup reactor integration", () => {
  let pg: PGlite;
  let db: Kysely<unknown>;
  let client: IReactorClient;
  let killReactor: () => void;

  beforeEach(async () => {
    pg = new PGlite({ fs: new MemoryFS() });
    db = new Kysely<unknown>({ dialect: new PGliteDialect(pg) });
    const result = await runMigrations(db, REACTOR_SCHEMA);
    if (!result.success && result.error) {
      throw new Error(`Reactor migration failed: ${result.error.message}`);
    }

    const reactorBuilder = new ReactorBuilder()
      .withDocumentModelSources([
        ReactorGroup as unknown as DocumentModelModule,
        documentModelDocumentModelModule,
      ])
      .withKysely(db as never)
      .withMigrationStrategy("manual");

    const built = await new ReactorClientBuilder()
      .withReactorBuilder(reactorBuilder)
      .withSigner(await createP256Signer())
      .buildModule();
    client = built.client;
    killReactor = () => built.reactor.kill();
  });

  afterEach(async () => {
    killReactor();
    await db.destroy();
    await pg.close();
  });

  it("creates a group document and folds membership operations", async () => {
    const document = utils.createDocument();
    document.header.name = "Legal Assistants";

    const created = await client.create<ReactorGroupDocument>(document);
    expect(created.header.documentType).toBe("powerhouse/reactor-group");

    const afterAdd = await client.execute<ReactorGroupDocument>(
      created.header.id,
      "main",
      [
        actions.setGroupName({ name: "Legal Assistants" }),
        actions.addMember({ address: "0xAbC1" }),
        actions.addMember({ address: "0xDeF2" }),
      ],
    );
    expect(afterAdd.state.global.name).toBe("Legal Assistants");
    expect(afterAdd.state.global.members).toEqual(["0xAbC1", "0xDeF2"]);

    const afterRemove = await client.execute<ReactorGroupDocument>(
      created.header.id,
      "main",
      [actions.removeMember({ address: "0XABC1" })],
    );
    expect(afterRemove.state.global.members).toEqual(["0xDeF2"]);

    const fetched = await client.get<ReactorGroupDocument>(created.header.id);
    expect(fetched.state.global.members).toEqual(["0xDeF2"]);

    const { results } = await client.getOperations(created.header.id, {
      branch: "main",
      scopes: ["global"],
    });
    expect(results.map(({ action }) => action.type)).toEqual([
      "SET_GROUP_NAME",
      "ADD_MEMBER",
      "ADD_MEMBER",
      "REMOVE_MEMBER",
    ]);
    for (const { action } of results) {
      expect(action.context?.signer?.signatures).toHaveLength(1);
      const verdict = await verifyActionSignature(
        action,
        { documentId: created.header.id, branch: "main" },
        "load",
      );
      expect(verdict).toMatchObject({ ok: true });
    }
  });

  it("keeps the member list through a duplicate and a non-global add", async () => {
    const created = await client.create<ReactorGroupDocument>(
      utils.createDocument(),
    );
    const id = created.header.id;
    await client.execute(id, "main", [
      actions.addMember({ address: "0xAbC1" }),
    ]);

    await client.execute(id, "main", [
      actions.addMember({ address: "0xabc1" }),
    ]);
    const localAdd = {
      ...actions.addMember({ address: "0xIntruder" }),
      scope: "local",
    };
    await client.execute(id, "main", [localAdd]);

    const fetched = await client.get<ReactorGroupDocument>(id);
    expect(fetched.state.global.members).toEqual(["0xAbC1"]);

    const global = await client.getOperations(id, {
      branch: "main",
      scopes: ["global"],
    });
    expect(global.results.map(({ error }) => error)).toEqual([
      undefined,
      "Address is already a member: 0xabc1",
    ]);

    const local = await client.getOperations(id, {
      branch: "main",
      scopes: ["local"],
    });
    expect(local.results.map(({ error }) => error)).toEqual([
      'ADD_MEMBER applies to the "global" scope, but its action names "local"',
    ]);
  });
});
