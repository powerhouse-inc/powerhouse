import type {
  PGliteInterface,
  QueryOptions,
  Transaction,
} from "@electric-sql/pglite";
import type {
  LiveNamespace,
  LiveQuery,
  LiveQueryResults,
} from "@electric-sql/pglite/live";
import { getPGliteLiveQueryTemplate } from "@powerhousedao/reactor";

type Session = Pick<PGliteInterface, "query" | "transaction">;
type Bounds = { limit: number; offset: number };

function bounds(limit?: number, offset?: number): Bounds | undefined {
  if (limit === undefined && offset === undefined) return;
  if (
    limit === undefined ||
    offset === undefined ||
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(offset) ||
    limit < 0 ||
    offset < 0
  )
    throw new RangeError("offset and limit must both be non-negative integers");
  return { limit, offset };
}

type Opening = { view?: string };

// PG16 and PG17 both create a session-local view before registering the
// listeners. Keep that binding, including the original parameters and schema.
// The extension's own refresh can start a retry that nobody awaits.
export class LiveQueries {
  private opening?: Opening;

  query(tx: Transaction, registering?: string): Transaction["query"] {
    return async <Row>(
      text: string,
      params?: unknown[],
      options?: QueryOptions,
    ) => {
      // Let PGlite describe the original SQL. Its subsequent format() call
      // needs literal percent signs escaped and positional placeholders.
      if (registering && params && text.startsWith("SELECT format($1, ")) {
        const format = await getPGliteLiveQueryTemplate(tx, registering);
        return tx.query<Row>(text, [format, ...params.slice(1)], options);
      }
      const diff = /^\s*EXECUTE (live_query_[a-f0-9]{32}_diff[12]);\s*$/i.exec(
        text,
      )?.[1];
      return tx.query<Row>(
        diff ? `select * from pg_temp.${diff}` : text,
        params,
        options,
      );
    };
  }

  // Both versions end a live subscription with DROP IF EXISTS followed by
  // unconditional DEALLOCATE. A missing statement would roll back the DROP
  // and UNLISTEN. Only adjust the extension's own disposal batch.
  exec(
    tx: Pick<Transaction, "exec" | "query">,
    assertActive: () => void,
  ): Transaction["exec"] {
    return async (text, options) => {
      // Both incremental APIs alternate two parameterless diff statements.
      // Temp views keep the same state tables and SQL across DEALLOCATE ALL.
      const diff = /^\s*PREPARE (live_query_[a-f0-9]{32}_diff[12]) AS\s+/i.exec(
        text,
      );
      if (diff)
        return tx.exec(
          `CREATE TEMP VIEW ${diff[1]} AS ${text.slice(diff[0].length)}`,
          options,
        );
      if (this.opening) {
        const view =
          /^\s*CREATE OR REPLACE TEMP VIEW (live_query_[a-f0-9]{32}_view) AS /i.exec(
            text,
          )?.[1];
        if (view) {
          if (this.opening.view)
            throw new Error("Ambiguous PGlite live view registration.");
          this.opening.view = view;
        }
      }
      const prefix =
        /^\s*DROP VIEW IF EXISTS (live_query_[a-f0-9]{32})_view;/i.exec(
          text,
        )?.[1];
      if (!prefix) return tx.exec(text, options);
      const { rows } = await tx.query<{ name: string }>(
        "select name from pg_catalog.pg_prepared_statements where starts_with(name, $1)",
        [prefix],
      );
      assertActive();
      const installed = new Set(rows.map((row) => row.name));
      let cleanup = text.replace(
        /DEALLOCATE (live_query_\w+);/gi,
        (command, name: string) => (installed.has(name) ? command : ""),
      );
      if (text.includes(`DROP TABLE IF EXISTS ${prefix}_state1;`)) {
        cleanup =
          `DROP VIEW IF EXISTS pg_temp.${prefix}_diff1, pg_temp.${prefix}_diff2;\n` +
          cleanup;
      }
      // The extension leaves the window count prepared after unsubscribe.
      const count = prefix + "_get_total_count";
      return tx.exec(
        installed.has(count) && !cleanup.includes(count)
          ? cleanup + "\nDEALLOCATE " + count + ";"
          : cleanup,
        options,
      );
    };
  }

  async open<T>(
    session: Session,
    live: LiveNamespace,
    input: Parameters<typeof live.query<T>>[0],
  ): Promise<LiveQuery<T>> {
    let window = bounds(input.limit, input.offset);
    if (this.opening)
      throw new Error("Concurrent PGlite live view registration.");
    const opening: Opening = {};
    this.opening = opening;
    let watch: LiveQuery<T>;
    try {
      watch = await live.query<T>(input);
    } finally {
      this.opening = undefined;
    }
    if (!opening.view) {
      await watch.unsubscribe();
      throw new Error("PGlite did not register a supported live view.");
    }
    const source = "pg_temp." + opening.view;
    const read = async (page?: Bounds): Promise<LiveQueryResults<T>> => {
      if (!page) return session.query<T>(`select * from ${source}`);
      return session.transaction(async (tx) => {
        const count = await tx.query<{ total: number }>(
          `select count(*) as total from ${source}`,
        );
        const rows = await tx.query<T>(
          `select * from ${source} limit $1 offset $2`,
          [page.limit, page.offset],
        );
        return { ...rows, ...page, totalCount: count.rows[0].total };
      });
    };
    let listener: ((result: LiveQueryResults<T>) => void) | undefined;
    const deliver = (result: LiveQueryResults<T>) => listener?.(result);
    return {
      initialResults: watch.initialResults,
      subscribe(next) {
        listener = next;
      },
      async unsubscribe() {
        listener = undefined;
        await watch.unsubscribe();
      },
      async refresh(next = {}) {
        if (!window && (next.offset !== undefined || next.limit !== undefined))
          throw new Error(
            "offset and limit cannot be provided for non-windowed queries",
          );
        window = bounds(
          next.limit ?? window?.limit,
          next.offset ?? window?.offset,
        );
        if (!listener) return;
        deliver(await read(window));
      },
    };
  }
}
