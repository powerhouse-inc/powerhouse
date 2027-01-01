import { isRecord } from "./records.js";
import type { InProcessReactorModule } from "../core/types.js";
import type { IndexLocalIdentity, LocalIndexLease } from "./local.js";
import {
  getIndexAdmission,
  retireLocalPartition,
  unavailable,
} from "./recovery/fence.js";

export interface IndexLocalDisposal {
  /** Reject a stale session. Permanently revoke the incarnation and durably enqueue erasure outside the store. */
  record(identity: IndexLocalIdentity): Promise<void>;
  /** After shutdown, erase the dedicated store, retained results and backups. Must be idempotent. */
  erase(identity: IndexLocalIdentity): Promise<void>;
}

type Host = Pick<InProcessReactorModule, "database" | "shutdown">;
const retirements = new WeakMap<Host["database"], () => Promise<void>>();

function disposal(
  host: Host,
  lease: LocalIndexLease,
  handlers: IndexLocalDisposal,
) {
  let recorded = false;
  let fenced = false;
  let running: Promise<void> | undefined;

  async function run() {
    const { database } = host;
    if (!recorded) {
      const current = await database
        .selectFrom("IndexLocalPartition")
        .select("epoch")
        .where("owner", "=", lease.owner)
        .where("epoch", "=", lease.epoch)
        .where("retired", "=", false)
        .executeTakeFirst();
      if (!current) unavailable();
      await handlers.record(lease.identity);
      recorded = true;
    }
    if (!fenced) {
      await retireLocalPartition(database, lease);
      fenced = true;
    }
    await host.shutdown();
    await handlers.erase(lease.identity);
  }
  return () =>
    (running ??= run().catch((error: unknown) => {
      running = undefined;
      throw error;
    }));
}

/**
 * Permanently remove one dedicated store. Call before signing out. Repeating
 * the call resumes the failed step with the original host handlers.
 */
export async function retireLocalIndexStore(
  host: Host,
  handlers: IndexLocalDisposal,
): Promise<void> {
  const prior = retirements.get(host.database);
  if (prior) return prior();
  const admission = getIndexAdmission(host.database);
  if (
    !admission?.local ||
    !admission.isCurrent() ||
    !isRecord(handlers) ||
    typeof handlers.record !== "function" ||
    typeof handlers.erase !== "function"
  )
    unavailable();
  const retire = disposal(host, admission.local, handlers);
  retirements.set(host.database, retire);
  admission.local.end();
  return retire();
}
