import { bindIndexFlusher } from "../../src/indexes/durability.js";
import { afterEach, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { indexDigest } from "document-model";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../src/core/reactor-client-builder.js";
import { deleteDocumentAction } from "../../src/actions/index.js";
import { completesSignedDeletes } from "../../src/client/types.js";
import { TestP256Signer } from "../utils/p256-signer.js";
import { authSubjectFromSigner } from "../../src/decision/auth-subject.js";
import {
  mergeConsistencyTokens,
  mergeWriteConsistencyTokens,
} from "../../src/client/internal/handles.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { createEmptyConsistencyToken } from "../../src/executor/util.js";
import {
  combineIndexBarriers,
  unchangedIndexBarrier,
  filterIndexBarrier,
  installIndexBarriers,
  resolveIndexBarrier,
  revokeIndexBarrier,
  type IndexBarrierMapping,
} from "../../src/indexes/barrier.js";
import { Assignment, build } from "./fixture.js";
import { readIndexCallerJob } from "../../src/indexes/barrier-reader.js";
import { bindModelIndexes } from "../../src/indexes/client.js";

const installed: InProcessReactorClientModule[] = [];
async function fixture(signer?: InProcessReactorClientModule["signer"]) {
  const host = signer
    ? await new ReactorClientBuilder()
        .withSigner(signer)
        .withReactorBuilder(
          new ReactorBuilder().withDocumentModelSources([Assignment]),
        )
        .buildModule()
    : await build();
  installed.push(host);
  const db = host.reactorModule!.database;
  const owner = authSubjectFromSigner(host.signer);
  const { write } = host;
  const create = async (parent?: string) => {
    const handle = await write.create(
      Assignment.utils.createDocument(),
      parent,
    );
    await handle.readable;
    return handle;
  };
  return { host, db, owner, write, create };
}

afterEach(async () => {
  for (const host of installed.splice(0)) await host.reactorModule!.shutdown();
});

describe("origin-bound write evidence", () => {
  it("only returns standalone proofs and revocations after their storage sync", async () => {
    const { db, owner } = await fixture();
    let durable: string[] = [];
    bindIndexFlusher(db, {
      async flush() {
        durable = (
          await db.selectFrom("IndexBarrier").select("reference").execute()
        ).map((row) => row.reference);
      },
    });
    const first = await unchangedIndexBarrier(db, owner);
    expect(durable).toEqual([first]);
    const second = await unchangedIndexBarrier(db, owner);
    const combined = await combineIndexBarriers(
      db,
      [first, second].map((indexBarrier) => ({
        ...createEmptyConsistencyToken(),
        indexBarrier,
      })),
      owner,
    );
    expect(durable).toContain(combined);
    await revokeIndexBarrier(db, first!);
    expect(durable.sort()).toEqual([second, combined].sort());
  });

  it("treats an absent user and an empty wire address as the same application signer", async () => {
    const key = await TestP256Signer.create();
    const signer = key.asISigner([], {
      address: "",
      networkId: "",
      chainId: 0,
    });
    const { db, create } = await fixture({ ...signer, user: undefined });
    const { token } = await (await create()).readable;
    expect(token.indexBarrier).toBeTruthy();
    for (const subject of [{ key: key.did }, { key: key.did, address: "" }]) {
      expect(filterIndexBarrier(token, subject)).toEqual(token);
      expect(
        (await resolveIndexBarrier(db, token, subject)).length,
      ).toBeGreaterThan(0);
    }
    for (const subject of [
      { key: "another" },
      { key: key.did, address: "user" },
      {},
    ]) {
      expect(filterIndexBarrier(token, subject).indexBarrier).toBeUndefined();
      await expect(
        resolveIndexBarrier(db, token, subject),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    }
  });
  it("rolls back the operation and proof together if durable capture fails", async () => {
    const { db, write } = await fixture();
    await db.schema
      .alterTable("IndexBarrierPosition")
      .addCheckConstraint("reject_test_capture", sql`"ordinal" < 0`)
      .execute();
    const handle = await write.create(Assignment.utils.createDocument());
    await expect(handle.written).rejects.toThrow();
    await expect(handle.readable).rejects.toThrow();
    expect(
      await db.selectFrom("IndexBarrier").select("reference").execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom("operation_index_operations")
        .select("ordinal")
        .where("documentId", "=", handle.documentId)
        .execute(),
    ).toEqual([]);
  }, 30000);

  it("erases evidence of a purged child and its parent link without erasing unrelated grants", async () => {
    const { db, owner, create } = await fixture();
    const parent = await create();
    const child = await create(parent.documentId);
    const { token } = await child.readable;
    const evidence = await resolveIndexBarrier(db, token, owner);
    const parentToken = (await parent.readable).token;
    expect(
      evidence.some((item) => item.relationship?.targetId === child.documentId),
    ).toBe(true);
    await db
      .insertInto("document_purges")
      .values({
        documentId: child.documentId,
        ordinal: Math.max(...evidence.map((item) => item.ordinal)) + 1,
        removedRows: "{}",
        purgedAtUtc: new Date(),
        requestId: crypto.randomUUID(),
      })
      .execute();
    await expect(resolveIndexBarrier(db, token, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(
      await db
        .selectFrom("IndexBarrierPosition")
        .selectAll()
        .where((eb) =>
          eb.or([
            eb("documentId", "=", child.documentId),
            eb("targetId", "=", child.documentId),
          ]),
        )
        .execute(),
    ).toEqual([]);
    expect(
      (await resolveIndexBarrier(db, parentToken, owner)).length,
    ).toBeGreaterThan(0);
  }, 30000);

  it("binds host-signed consequences only to the verified delete and its caller", async () => {
    const { host, db, owner, create, write } = await fixture();
    if (!completesSignedDeletes(write))
      throw new Error("Expected signed deletion support.");
    const parent = await create();
    const child = await create(parent.documentId);
    const key = await TestP256Signer.create();
    const user = { address: "0xcaller", networkId: "eip155", chainId: 1 };
    const subject = { address: user.address, key: key.did };
    const action = deleteDocumentAction(child.documentId);
    const signature = await key.v2Tuple(
      action,
      { documentId: child.documentId, branch: "main" },
      user,
    );
    const remove = await write.deleteSigned({
      action: {
        ...action,
        context: {
          signer: {
            user,
            app: { name: "test", key: key.did },
            signatures: [signature],
          },
        },
      },
    });
    const { token } = await remove.written;
    expect((await remove.readable).token).toEqual(token);
    expect(
      token.coordinates.every((entry) => entry.documentId === child.documentId),
    ).toBe(true);
    expect(filterIndexBarrier(token, owner)).not.toHaveProperty("indexBarrier");
    expect(filterIndexBarrier(token, subject)).toEqual(token);
    const access = {
      subject,
      binding: "verified-caller",
      admit: () => true,
      authorize: () => true,
      audience: () => false,
    };
    const reader = bindModelIndexes(host.read, access);
    expect(
      (await readIndexCallerJob(reader, remove.jobId)).consistencyToken
        .indexBarrier,
    ).toBeTruthy();
    await expect(
      readIndexCallerJob(host.read, remove.jobId),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    expect(
      (await host.read.getJobStatus(remove.jobId)).consistencyToken,
    ).not.toHaveProperty("indexBarrier");
    expect(
      (await host.read.waitForJob(remove.jobId)).consistencyToken,
    ).not.toHaveProperty("indexBarrier");
    const unrelated = bindModelIndexes(host.read, {
      ...access,
      subject: { address: user.address },
    });
    expect(
      (await readIndexCallerJob(unrelated, remove.jobId)).consistencyToken,
    ).not.toHaveProperty("indexBarrier");
    expect(
      (await readIndexCallerJob(reader, "unknown")).consistencyToken,
    ).not.toHaveProperty("indexBarrier");
    await expect(resolveIndexBarrier(db, token, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    const rows = await resolveIndexBarrier(db, token, subject);
    expect(
      rows.some(
        (row) =>
          row.relationship?.kind === "REMOVE_RELATIONSHIP" &&
          row.relationship.sourceId === parent.documentId &&
          row.relationship.targetId === child.documentId,
      ),
    ).toBe(true);
    await expect(
      combineIndexBarriers(db, [token, (await parent.readable).token], subject),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  }, 30000);

  it("keeps v1 coordinates and proves all the committed writes, including unchanged state and parent links", async () => {
    const { db, owner, write, create } = await fixture();
    const parent = await create();
    const child = await create(parent.documentId);
    const first = await child.written;
    const final = await child.readable;
    expect(first.token.version).toBe(1);
    expect(first.token.indexBarrier).toBeTruthy();
    expect(final.token).toEqual(first.token);
    expect(first.job.consistencyToken.indexBarrier).toBe(
      first.token.indexBarrier,
    );
    expect(first.token.indexBarrier).not.toContain(child.documentId);
    const rows = await resolveIndexBarrier(
      db,
      { ...first.token, coordinates: [] },
      owner,
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          documentId: child.documentId,
          operationId: expect.any(String),
          origin: expect.any(Array),
        }),
        expect.objectContaining({
          documentId: parent.documentId,
          relationship: {
            kind: "ADD_RELATIONSHIP",
            sourceId: parent.documentId,
            targetId: child.documentId,
          },
        }),
      ]),
    );
    const same = await write.execute(child.documentId, "main", [
      Assignment.actions.setNotes({ notes: null }),
    ]);
    const recorded = await resolveIndexBarrier(
      db,
      (await same.written).token,
      owner,
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0].operationId).not.toBe(rows[0].operationId);
    await same.readable;
    const noop = await write.upgradeDocument(child.documentId, 1);
    const unchanged = await noop.readable;
    expect(unchanged.token.coordinates).toEqual([]);
    expect(unchanged.token.indexBarrier).toBeTruthy();
    await expect(
      resolveIndexBarrier(db, unchanged.token, owner),
    ).resolves.toEqual([]);
    const removal = await write.deleteDocument(child.documentId);
    const effects = await resolveIndexBarrier(
      db,
      (await removal.readable).token,
      owner,
    );
    expect(
      effects.some(
        (item) =>
          item.relationship?.kind === "REMOVE_RELATIONSHIP" &&
          item.relationship.targetId === child.documentId,
      ),
    ).toBe(true);
  }, 30000);

  it("does not reconstruct proofs from coordinates or return them to other callers", async () => {
    const { owner, db, create } = await fixture();
    const { token } = await (await create()).readable;
    const { indexBarrier, ...publicToken } = token;
    expect(indexBarrier).toBeTruthy();
    expect(filterIndexBarrier(token, owner)).toEqual(token);
    for (const other of [
      {},
      { address: owner.address },
      { ...owner, key: "other" },
      { ...owner, address: "other" },
    ]) {
      expect(filterIndexBarrier(token, other)).toEqual(publicToken);
      await expect(resolveIndexBarrier(db, token, other)).rejects.toMatchObject(
        { code: "INDEX_UNAVAILABLE" },
      );
    }
    await expect(
      resolveIndexBarrier(db, publicToken, owner),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    for (const fabricated of ["", crypto.randomUUID(), indexBarrier + "x"]) {
      await expect(
        resolveIndexBarrier(
          db,
          { ...publicToken, indexBarrier: fabricated },
          owner,
        ),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    }
    await expect(
      mergeWriteConsistencyTokens([token, publicToken]),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    await expect(combineIndexBarriers(db, [], owner)).rejects.toMatchObject({
      code: "INDEX_CAPABILITY_MISSING",
    });
    const second = await (await create()).readable;
    const merged = await mergeWriteConsistencyTokens([token, second.token]);
    const all = await resolveIndexBarrier(db, merged, owner);
    expect(all.length).toBeGreaterThan(1);
    await revokeIndexBarrier(db, indexBarrier!);
    expect(filterIndexBarrier(token, owner)).toEqual(publicToken);
    await expect(resolveIndexBarrier(db, merged, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  }, 30000);

  it("retains exact origin evidence across installation and fences restore and expiry", async () => {
    const { db, owner, create } = await fixture();
    const { token } = await (await create()).readable;
    const original = await resolveIndexBarrier(db, token, owner);
    await installIndexBarriers(db, { tenant: "default" });
    await expect(resolveIndexBarrier(db, token, owner)).resolves.toEqual(
      original,
    );
    await installIndexBarriers(db, { tenant: "default", route: "other" });
    expect(filterIndexBarrier(token, owner)).not.toHaveProperty("indexBarrier");
    await expect(resolveIndexBarrier(db, token, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await installIndexBarriers(db, { tenant: "default" });
    const second = await (await create()).readable;
    await db
      .updateTable("IndexBarrier")
      .set({ expiresAt: new Date(0) })
      .where("reference", "=", second.token.indexBarrier!)
      .execute();
    await expect(
      resolveIndexBarrier(db, second.token, owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await db
      .updateTable("IndexBarrierOrigin")
      .set({ logIncarnation: crypto.randomUUID() })
      .where("tenant", "=", "default")
      .execute();
    await expect(resolveIndexBarrier(db, token, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await installIndexBarriers(db, { tenant: "default" });
    await expect(resolveIndexBarrier(db, token, owner)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  }, 30000);

  it("requires an exact certified mapping on another owner even when stream positions match", async () => {
    const a = await fixture();
    const b = await fixture(a.host.signer);
    const first = await (await a.create()).readable;
    const second = await (await b.create()).readable;
    const source = await resolveIndexBarrier(a.db, first.token, a.owner);
    const target = await resolveIndexBarrier(b.db, second.token, b.owner);
    expect(source[0].operationIndex).toBe(target[0].operationIndex);
    expect(source[0].origin).not.toEqual(target[0].origin);
    await expect(
      resolveIndexBarrier(b.db, first.token, a.owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    let mappings: IndexBarrierMapping[] = source.map((item, i) => ({
      source: item,
      localOrdinal: target[i].ordinal,
      localContentDigest: target[i].contentDigest,
    }));
    const sourceDigest = indexDigest(source);
    const expiresAt = Date.now() + 60_000;
    await installIndexBarriers(b.db, {
      tenant: "default",
      delegate: {
        async resolve(reference, subject, route) {
          const certified = await resolveIndexBarrier(
            a.db,
            { ...first.token, indexBarrier: reference },
            subject,
          );
          return {
            reference,
            subject,
            route,
            expiresAt,
            sourceDigest: indexDigest(certified),
            mappings,
          };
        },
      },
    });
    await expect(
      resolveIndexBarrier(b.db, first.token, a.owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    const replicate = async (shift: number) =>
      Promise.all(
        source.map(async (item) => {
          const { ordinal: _, ...original } = await a.db
            .selectFrom("operation_index_operations")
            .selectAll()
            .where("ordinal", "=", item.ordinal)
            .executeTakeFirstOrThrow();
          const local = await b.db
            .insertInto("operation_index_operations")
            .values({ ...original, index: item.operationIndex + shift })
            .returning("ordinal")
            .executeTakeFirstOrThrow();
          return {
            source: item,
            localOrdinal: local.ordinal,
            localContentDigest: item.contentDigest,
          };
        }),
      );
    const replica = await replicate(1);
    mappings = replica.slice(1);
    await expect(
      resolveIndexBarrier(b.db, first.token, a.owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    mappings = replica;
    const mapped = await resolveIndexBarrier(b.db, first.token, a.owner);
    expect(indexDigest(mapped.map((item) => item.mappedFrom))).toBe(
      sourceDigest,
    );
    expect(mapped[0].operationIndex).toBe(source[0].operationIndex + 1);
    const combined = {
      ...second.token,
      indexBarrier: await combineIndexBarriers(
        b.db,
        [first.token, second.token],
        b.owner,
      ),
    };
    mappings = await replicate(2);
    const reshuffled = await resolveIndexBarrier(b.db, combined, b.owner);
    expect(reshuffled.find((item) => item.mappedFrom)?.operationIndex).toBe(
      source[0].operationIndex + 2,
    );
    await b.db
      .updateTable("operation_index_operations")
      .set({ hash: "changed" })
      .where("ordinal", "=", mappings[0].localOrdinal)
      .execute();
    await b.db
      .updateTable("operation_index_operations")
      .set({ hash: "changed" })
      .where("ordinal", "=", target[0].ordinal)
      .execute();
    await expect(
      resolveIndexBarrier(b.db, first.token, a.owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await expect(
      resolveIndexBarrier(b.db, second.token, b.owner),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  }, 30000);

  it("keeps old coordinate merges collision-free for identifiers containing colons", () => {
    const a = createEmptyConsistencyToken();
    const b = createEmptyConsistencyToken();
    a.coordinates.push({
      documentId: "a:b",
      scope: "c",
      branch: "main",
      operationIndex: 1,
    });
    b.coordinates.push({
      documentId: "a",
      scope: "b:c",
      branch: "main",
      operationIndex: 2,
    });
    const merged = mergeConsistencyTokens([a, b]);
    expect(merged.coordinates).toHaveLength(2);
    expect(merged).not.toHaveProperty("indexBarrier");
  });
});
