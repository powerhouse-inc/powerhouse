import { MemoryFS, PGlite } from "@electric-sql/pglite";
import {
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import {
  driveDocumentModelModule,
  setAvailableOffline,
  setDriveName,
} from "@powerhousedao/shared/document-drive";
import type { Action } from "@powerhousedao/shared/document-model";
import { Kysely, sql } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  reactorDriveActions,
  reactorDriveDocumentModelModule,
} from "../../src/index.js";

type State = { global: object; local: object };
type Store = {
  store: string;
  served: State;
  rows: Record<string, object[]>;
};

/**
 * Whole stores, written by a reactor when the drives were not yet written with
 * `defineDocumentModel`. They can't be recorded again. `rows` holds each
 * table's rows and `served` the state that reactor answered with.
 */
const STORES = readFileSync(
  new URL("./goldens/stored-drives.jsonl", import.meta.url),
  "utf8",
)
  .trimEnd()
  .split("\n")
  .map((line) => JSON.parse(line) as Store);

describe("a store from before `defineDocumentModel`", () => {
  let pg: PGlite;
  let database: Kysely<unknown>;
  let stop: () => Promise<void>;

  beforeEach(() => {
    pg = new PGlite({ fs: new MemoryFS() });
    database = new Kysely<unknown>({ dialect: new PGliteDialect(pg) });
  });

  afterEach(async () => {
    await stop();
    await database.destroy();
    await pg.close();
  });

  async function start() {
    const { reactor, read, write } = await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withDocumentModelSources([
            driveDocumentModelModule,
            reactorDriveDocumentModelModule,
          ])
          .withKysely(database as never),
      )
      // The recorded actions carry no signature.
      .withCreateSignaturePolicy("legacy")
      .buildModule();
    stop = () => reactor.kill().completed;
    return { read, write };
  }

  async function open(name: string) {
    const recorded = STORES.find(({ store }) => store === name)!;
    // A first start creates the tables.
    await start();
    await stop();
    for (const [table, rows] of Object.entries(recorded.rows)) {
      const target = sql.table(`${REACTOR_SCHEMA}.${table}`);
      await sql`delete from ${target}`.execute(database);
      await sql`
        insert into ${target}
        select * from jsonb_populate_recordset(null::${target}, ${JSON.stringify(rows)}::jsonb)
      `.execute(database);
    }
    for (const [table, column] of [
      ["Operation", "id"],
      ["operation_index_operations", "ordinal"],
    ]) {
      await sql`
        select setval(
          pg_get_serial_sequence(${`"${REACTOR_SCHEMA}"."${table}"`}, ${column}),
          (select max(${sql.ref(column)}) from ${sql.table(`${REACTOR_SCHEMA}.${table}`)})
        )
      `.execute(database);
    }
    const client = await start();
    const read = async (): Promise<State> => {
      const { state } = (await client.read.get("drive")) as unknown as {
        state: State;
      };
      return { global: state.global, local: state.local };
    };
    const write = async (...actions: Action[]) => {
      for (const action of actions) {
        const handle = await client.write.execute("drive", "main", [action]);
        await handle.readable;
      }
      return read();
    };
    return { served: recorded.served, read, write };
  }

  it("keeps a document-drive's state and accepts writes", async () => {
    const { served, read, write } = await open("document-drive");
    expect(await read()).toEqual(served);
    expect(
      await write(
        setDriveName({ name: "Renamed" }),
        setAvailableOffline({ availableOffline: true }),
      ),
    ).toEqual({
      global: { ...served.global, name: "Renamed" },
      local: { ...served.local, availableOffline: true },
    });
  });

  it("keeps a reactor-drive's state and accepts writes", async () => {
    const { served, read, write } = await open("reactor-drive");
    expect(await read()).toEqual(served);
    expect(
      await write(
        reactorDriveActions.setDriveIcon({ icon: null }),
        reactorDriveActions.setSharingType({ sharingType: "PUBLIC" }),
      ),
    ).toEqual({
      global: { ...served.global, icon: null },
      local: { ...served.local, sharingType: "PUBLIC" },
    });
  });

  // The old drive stored any input. The rows keep it, and the value it left
  // stays until the state is computed again.
  describe("with an invalid value for each state operation", () => {
    const { setDriveName, setDriveIcon, setSharingType, setAvailableOffline } =
      reactorDriveActions;

    it("goes back to the last valid values at the next write in the scope", async () => {
      const { served, read, write } = await open(
        "reactor-drive with invalid rows",
      );
      expect(await read()).toEqual(served);
      expect(await write(setDriveIcon({ icon: "new.svg" }))).toEqual({
        global: { name: "Reports", icon: "new.svg" },
        local: served.local,
      });
      expect(
        await write(setAvailableOffline({ availableOffline: false })),
      ).toEqual({
        global: { name: "Reports", icon: "new.svg" },
        local: { sharingType: "PRIVATE", availableOffline: false },
      });
    });

    it("keeps them past a keyframe until they are set again", async () => {
      const { served, read, write } = await open(
        "reactor-drive with invalid rows before a keyframe",
      );
      expect(await read()).toEqual(served);
      expect(
        await write(
          setDriveIcon({ icon: "new.svg" }),
          setAvailableOffline({ availableOffline: false }),
        ),
      ).toEqual({
        global: { name: 5, icon: "new.svg" },
        local: { availableOffline: false },
      });
      expect(
        await write(
          setDriveName({ name: "Reports" }),
          setSharingType({ sharingType: "PUBLIC" }),
        ),
      ).toEqual({
        global: { name: "Reports", icon: "new.svg" },
        local: { sharingType: "PUBLIC", availableOffline: false },
      });
    });
  });
});
