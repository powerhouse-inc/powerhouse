import { PGlite } from "@electric-sql/pglite";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it, onTestFinished, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import type { Database } from "../../../src/core/types.js";
import { TestP256Signer } from "../../utils/p256-signer.js";
import { Assignment, withoutIndexes } from "../fixture.js";

it.each([false, true])(
  "coalesces maintenance during ordinary writes and promptly drains a purge (indexed: %s)",
  async (indexed) => {
    const pg = new PGlite();
    let scans = 0;
    const db = new Kysely<Database>({
      dialect: new PGliteDialect(pg),
      log(event) {
        if (
          event.level === "query" &&
          event.query.sql.includes('"IndexErasure"') &&
          event.query.sql.includes('"queuedAt"')
        )
          scans++;
      },
    });
    const model = indexed ? Assignment : withoutIndexes();
    const builder = new ReactorBuilder()
      .withKysely(db)
      .withDocumentModelSources([model]);
    const host = await new ReactorClientBuilder()
      .withSigner((await TestP256Signer.create()).asISigner())
      .withReactorBuilder(builder)
      .buildModule();
    const reactor = host.reactorModule!;
    onTestFinished(async () => {
      await reactor.shutdown();
      if (!pg.closed) await pg.close();
    });

    const { documentId } = await (
      await host.write.create(model.utils.createDocument())
    ).readable;
    const before = scans;
    for (let priority = 0; priority < 10; priority++) {
      const edit = model.actions.updateTask({ label: "next", priority });
      await (
        await host.write.execute(documentId, "main", [edit])
      ).readable;
    }
    expect(scans - before).toBeLessThan(3);

    if (!indexed) {
      // A host without active plans has no projection heartbeat to help it.
      const afterBurst = scans;
      await vi.waitFor(
        async () => {
          const edit = model.actions.updateTask({ label: "busy", priority: 5 });
          await (
            await host.write.execute(documentId, "main", [edit])
          ).readable;
          expect(scans).toBeGreaterThan(afterBurst);
        },
        { interval: 500, timeout: 12_000 },
      );
    }

    await (
      await host.write.deleteDocument(documentId)
    ).readable;
    const prior = scans;
    await reactor.documentPurgeService.enqueuePurge([documentId], "first");
    await vi.waitFor(
      async () => {
        expect(scans).toBeGreaterThan(prior);
        await reactor.database
          .selectFrom("document_purges")
          .select("documentId")
          .where("documentId", "=", documentId)
          .executeTakeFirstOrThrow();
        expect(
          await reactor.database
            .selectFrom("IndexErasure")
            .select("documentId")
            .where("documentId", "=", documentId)
            .executeTakeFirst(),
        ).toBeUndefined();
      },
      { timeout: 3_000 },
    );
  },
  30_000,
);
