import { indexDigest, type IndexContribution } from "document-model";
import { IndexVisibility } from "../access.js";
import { activeExtensionOwner } from "../extension-replacement.js";
import { factRows } from "./facts.js";
import { operationRows } from "./operations.js";
import { historySources, historySignature, unavailable } from "./policy.js";
import { checkSession, openSession, type HistorySession } from "./session.js";
import type {
  HistorySource,
  IndexHistoryPolicy,
  IndexHistoryRead,
} from "./types.js";

async function collect(
  visibility: IndexVisibility,
  generation: string,
  policy: IndexHistoryPolicy,
  sources: readonly HistorySource[],
  owns: HistorySession["owns"],
) {
  const session = await openSession(visibility, generation, policy, owns);
  const rows: Record<string, IndexContribution[]> = {};
  for (const source of sources) {
    const { alias, binding } = source;
    const dep = visibility.plan.handle.dependencies.find(
      (item) => item.alias === alias && item.kind === binding.kind,
    );
    if (!dep) unavailable();
    rows[alias] =
      binding.kind === "operations"
        ? await operationRows(session, source, dep, binding)
        : await factRows(session, source, dep, binding);
  }
  await checkSession(session);
  const { snapshot } = session;
  return {
    rows,
    snapshot,
    evidence: indexDigest([
      snapshot.origin,
      snapshot.id,
      snapshot.policyCut,
      rows,
    ]),
  };
}

export async function readIndexHistory(
  visibility: IndexVisibility,
  generation: string,
  owns: HistorySession["owns"] = () => true,
): Promise<IndexHistoryRead> {
  const { context, subject, plan, query, signal } = visibility;
  const { history } = context.store.policy;
  const sources = historySources(plan.handle, history);
  if (!sources.length)
    return { rows: {}, revalidate: () => Promise.resolve(true) };
  if (!history) unavailable();
  const binding = historySignature(sources, history);
  const { rows, snapshot, evidence } = await collect(
    visibility,
    generation,
    history,
    sources,
    owns,
  );
  return {
    rows,
    async revalidate(currentSignal = signal, released) {
      currentSignal.throwIfAborted();
      const owner = activeExtensionOwner(
        context.store.database,
        plan,
        generation,
      );
      if (!(await owner.executeTakeFirst())) return false;
      const current = context.store.policy.history;
      if (!current) return false;
      const freshSources = historySources(plan.handle, current);
      if (
        historySignature(freshSources, current) !== binding ||
        (await snapshot.revalidate(currentSignal)) !== true
      )
        return false;
      const next =
        released ??
        new IndexVisibility(context, subject, plan, query, currentSignal);
      if (!released) {
        await next.requireAdmission();
        await next.authorizeContainers();
      }
      const fresh = await collect(
        next,
        generation,
        current,
        freshSources,
        owns,
      );
      return (
        fresh.evidence === evidence &&
        (await snapshot.revalidate(currentSignal)) === true &&
        !!(await owner.executeTakeFirst())
      );
    },
  };
}
