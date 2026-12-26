import type { ILogger } from "document-model";
import { sql, TableNode, type Kysely } from "kysely";
import type { Unsubscribe } from "../events/types.js";
import type { Database } from "../storage/kysely/types.js";
import type { ISettledWatermark, WatermarkStatus } from "./types.js";

export type SnapshotFunctions = {
  snapshot: string;
  currentXid: string;
  xidIfAssigned: string;
};

export type ParsedSnapshot = { xmin: bigint; xmax: bigint; xip: bigint[] };

export type ProbeReading = {
  head: number;
  /** Assigned after the head was read; null when the head was already probed. */
  xid: bigint | null;
  /** Taken after the xid's transaction committed. */
  snapshot: ParsedSnapshot;
  /** False when the probe ran inside another session's write transaction. */
  outsideWrite: boolean;
  /** The highest ordinal present, read in the same snapshot; 0 when empty. */
  indexHead: number;
};

/** Takes an xid only for a head above `probedHead`. */
export type WatermarkProbe = (probedHead: number) => Promise<ProbeReading>;

const MAX_PENDING_PROBES = 64;

/** pg_sequence_last_value needs 10; pg_current_* replaced txid_* in 13. */
export function snapshotFunctionsFor(
  serverVersionNum: number,
): SnapshotFunctions {
  if (serverVersionNum >= 130000) {
    return {
      snapshot: "pg_current_snapshot",
      currentXid: "pg_current_xact_id",
      xidIfAssigned: "pg_current_xact_id_if_assigned",
    };
  }
  if (serverVersionNum >= 100000) {
    return {
      snapshot: "txid_current_snapshot",
      currentXid: "txid_current",
      xidIfAssigned: "txid_current_if_assigned",
    };
  }
  throw new Error(
    `PostgreSQL server_version_num ${serverVersionNum} is not supported: read-side catch-up needs 10 or later`,
  );
}

/** Parses the `xmin:xmax:xip,...` text form of a snapshot. */
export function parseSnapshot(text: string): ParsedSnapshot {
  const parts = text.split(":");
  if (parts.length !== 3) {
    throw new Error(`Malformed snapshot: ${text}`);
  }
  const [xmin, xmax, xip] = parts as [string, string, string];
  return {
    xmin: BigInt(xmin),
    xmax: BigInt(xmax),
    xip: xip === "" ? [] : xip.split(",").map((xid) => BigInt(xid)),
  };
}

export async function readSnapshotFunctions<DB>(
  db: Kysely<DB>,
): Promise<SnapshotFunctions> {
  const result = await sql<{
    version: string;
  }>`select current_setting('server_version_num') as version`.execute(db);
  return snapshotFunctionsFor(Number(result.rows[0]!.version));
}

type PendingProbe = {
  head: number;
  xid: bigint;
  takenAtUtcMs: number;
};

/** A probe settles once an xmin passes the xid it took after its head. */
export class ProbeSettler {
  private settled = 0;
  private lastHead = 0;
  private covered = 0;
  private lastXip: bigint[] = [];
  private pending: PendingProbe[] = [];

  get settledThrough(): number {
    return this.settled;
  }

  get head(): number {
    return this.lastHead;
  }

  /** The highest head a settled or pending probe covers. */
  get probedHead(): number {
    return this.covered;
  }

  observe(
    head: number,
    xid: bigint | null,
    snapshot: ParsedSnapshot,
    nowUtcMs: number,
  ): number {
    this.lastHead = Math.max(this.lastHead, head);
    this.lastXip = snapshot.xip;

    if (xid !== null && head > this.covered) {
      this.covered = head;
      this.pending.push({ head, xid, takenAtUtcMs: nowUtcMs });
      if (this.pending.length > MAX_PENDING_PROBES) {
        this.pending.shift();
      }
    }

    const stillPending: PendingProbe[] = [];
    for (const probe of this.pending) {
      if (snapshot.xmin > probe.xid) {
        this.settled = Math.max(this.settled, probe.head);
      } else {
        stillPending.push(probe);
      }
    }
    this.pending = stillPending.filter((probe) => probe.head > this.settled);
    return this.settled;
  }

  /** Forgets every probe: what it settled no longer holds. */
  reset(): void {
    this.settled = 0;
    this.lastHead = 0;
    this.covered = 0;
    this.lastXip = [];
    this.pending = [];
  }

  /** Xids an unsettled probe still waits on. */
  waitingOn(): string[] {
    if (this.pending.length === 0) return [];
    const xid = this.pending[0]!.xid;
    return this.lastXip
      .filter((open) => open < xid)
      .map((open) => open.toString());
  }

  stalledSinceUtcMs(): number | undefined {
    return this.pending[0]?.takenAtUtcMs;
  }
}

function operationIndexTableName(db: Kysely<Database>): string {
  const node = db
    .selectFrom("operation_index_operations")
    .selectAll()
    .toOperationNode();
  const from = node.from?.froms[0];
  const schema =
    from !== undefined && TableNode.is(from)
      ? from.table.schema?.name
      : undefined;
  const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;
  return schema === undefined
    ? quote("operation_index_operations")
    : `${quote(schema)}.${quote("operation_index_operations")}`;
}

/** Reads the head, takes and commits an xid, then reads a snapshot, in order. */
export function createKyselyWatermarkProbe(
  db: Kysely<Database>,
): WatermarkProbe {
  let resolved: Promise<{
    fns: SnapshotFunctions;
    sequence: string;
    table: string;
  }> | null = null;

  const resolve = async () => {
    const fns = await readSnapshotFunctions(db);
    const table = operationIndexTableName(db);
    const result = await sql<{
      sequence: string | null;
    }>`select pg_get_serial_sequence(${table}, 'ordinal') as sequence`.execute(
      db,
    );
    const sequence = result.rows[0]?.sequence;
    if (!sequence) {
      throw new Error(`No ordinal sequence found for ${table}`);
    }
    return { fns, sequence, table };
  };

  return async (probedHead) => {
    resolved ??= resolve().catch((error: unknown) => {
      resolved = null;
      throw error;
    });
    const { fns, sequence, table } = await resolved;

    const headResult = await sql<{
      head: string | number;
      outside_write: boolean;
    }>`select coalesce(pg_sequence_last_value(${sequence}::regclass), 0) as head, ${sql.raw(fns.xidIfAssigned)}() is null as outside_write`.execute(
      db,
    );
    const headRow = headResult.rows[0]!;
    const head = Number(headRow.head);

    let xid: bigint | null = null;
    if (headRow.outside_write && head > probedHead) {
      const xidResult = await sql<{
        xid: string;
      }>`select ${sql.raw(fns.currentXid)}()::text as xid`.execute(db);
      xid = BigInt(xidResult.rows[0]!.xid);
    }

    // One statement, so the max sees exactly the transactions the snapshot does.
    const snapshotResult = await sql<{
      snapshot: string;
      outside_write: boolean;
      index_head: string | number;
    }>`select ${sql.raw(fns.snapshot)}()::text as snapshot, ${sql.raw(fns.xidIfAssigned)}() is null as outside_write, (select coalesce(max(ordinal), 0) from ${sql.raw(table)}) as index_head`.execute(
      db,
    );
    const row = snapshotResult.rows[0]!;
    return {
      head,
      xid,
      snapshot: parseSnapshot(row.snapshot),
      outsideWrite: headRow.outside_write && row.outside_write,
      indexHead: Number(row.index_head),
    };
  };
}

/**
 * Knows when an ordinal gap is final by asking which transactions are open.
 * Never settles above the highest ordinal present: the sequence's last value
 * is not monotonic across instances. A standby holds the page as WAL logged
 * it, up to 32 values ahead of what the primary handed out; promoted, it
 * reports those, and a switchback resumes at the real value. Numbers with no
 * row behind them, those and aborted writes, wait for a row above them.
 */
export class SettledWatermark implements ISettledWatermark {
  private readonly settler = new ProbeSettler();
  private readonly listeners = new Set<(settledThrough: number) => void>();
  private current: Promise<number> | undefined;
  private next: Promise<number> | undefined;
  private warnedInsideWrite = false;
  private indexHead = 0;

  constructor(
    private readonly probe: WatermarkProbe,
    private readonly logger: ILogger,
    private readonly now: () => number = Date.now,
  ) {}

  get settledThrough(): number {
    return Math.min(this.settler.settledThrough, this.indexHead);
  }

  refresh(signal?: AbortSignal): Promise<number> {
    signal?.throwIfAborted();
    if (this.next !== undefined) return this.next;
    if (this.current === undefined) return this.start();

    const next = this.current
      .catch(() => this.settledThrough)
      .then(() => {
        this.next = undefined;
        return this.start();
      });
    this.next = next;
    return next;
  }

  onAdvance(listener: (settledThrough: number) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  status(): WatermarkStatus {
    const stalledSinceUtcMs =
      this.settler.head > this.settler.settledThrough
        ? this.settler.stalledSinceUtcMs()
        : undefined;
    return {
      head: this.settler.head,
      settledThrough: this.settledThrough,
      indexHead: this.indexHead,
      waitingOn: this.settler.waitingOn(),
      ...(stalledSinceUtcMs !== undefined ? { stalledSinceUtcMs } : {}),
    };
  }

  private start(): Promise<number> {
    const run = this.probeOnce().finally(() => {
      if (this.current === run) this.current = undefined;
    });
    this.current = run;
    return run;
  }

  private async probeOnce(): Promise<number> {
    const reading = await this.probe(this.settler.probedHead);
    if (!reading.outsideWrite) {
      if (!this.warnedInsideWrite) {
        this.warnedInsideWrite = true;
        this.logger.warn(
          "settled watermark probe ran inside another session's write transaction; discarded",
        );
      }
      return this.settledThrough;
    }

    // A sequence only moves back through a failover, a restore or a setval:
    // the numbers it hands out again were never covered by any probe.
    if (reading.head < this.settler.head) {
      this.logger.warn(
        "ordinal sequence moved back from @previous to @head (a switchover, failover or restore?); settling again from the new head",
        this.settler.head,
        reading.head,
      );
      this.settler.reset();
      this.indexHead = 0;
      return this.probeOnce();
    }

    const before = this.settledThrough;
    this.indexHead = reading.indexHead;
    this.settler.observe(
      reading.head,
      reading.xid,
      reading.snapshot,
      this.now(),
    );
    const after = this.settledThrough;
    if (after > before) {
      for (const listener of this.listeners) {
        try {
          listener(after);
        } catch (error) {
          this.logger.error("settled watermark listener failed: @error", error);
        }
      }
    }
    return after;
  }
}

export type WatermarkSession = {
  pid: number;
  applicationName: string;
  state: string;
  xactStart: string | null;
  xid: string;
};

/** Sessions holding these xids open; empty without pg_stat_activity. */
export async function describeWaitingSessions<DB>(
  db: Kysely<DB>,
  xids: readonly string[],
): Promise<WatermarkSession[]> {
  if (xids.length === 0) return [];
  const epochless = xids.map((xid) => (BigInt(xid) % 2n ** 32n).toString());
  try {
    const result = await sql<{
      pid: number;
      application_name: string | null;
      state: string | null;
      xact_start: Date | string | null;
      xid: string;
    }>`select pid, application_name, state, xact_start, backend_xid::text as xid
       from pg_stat_activity
       where backend_xid::text in (${sql.join(epochless)})`.execute(db);
    return result.rows.map((row) => ({
      pid: Number(row.pid),
      applicationName: row.application_name ?? "",
      state: row.state ?? "",
      xactStart:
        row.xact_start === null ? null : new Date(row.xact_start).toISOString(),
      xid: row.xid,
    }));
  } catch {
    return [];
  }
}
