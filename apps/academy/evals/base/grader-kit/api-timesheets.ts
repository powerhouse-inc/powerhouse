import {
  operationsWithContext,
  testOperation,
} from "@powerhousedao/shared/processors/testing";
import type {
  ProcessorFactoryBuilder,
  ProcessorRecord,
} from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";
import { Timesheet } from "../../document-models/timesheet/index.js";
import { processorFactoryBuilders } from "../../processors/switchboard.js";
import { replay, type Replay } from "./model.js";
import { matchesFilter, stubProcessorHost } from "./processor-host.js";

type Entry = { id: string; workDate: string; minutes: number };

export function sheet(id: string, entries: Entry[]) {
  const document = Timesheet.utils.createDocument();
  document.header.id = id;
  return replay(
    document,
    Timesheet.reducer,
    entries.map((entry) => Timesheet.actions.addEntry(entry)),
  );
}

export function history({ document, states }: Replay): OperationWithContext[] {
  return operationsWithContext(document, ["global"]).map(
    ({ operation, context }) => ({
      operation,
      context: {
        ...context,
        resultingState: states.get(`${context.scope}/${operation.index}`),
      },
    }),
  );
}

export function removal(
  documentId: string,
  type: "DELETE_DOCUMENT" | "PURGE_DOCUMENT",
) {
  return testOperation({
    documentId,
    documentType: "project/timesheet",
    scope: "document",
    type,
    input: type === "DELETE_DOCUMENT" ? { documentId } : {},
  });
}

export async function billingHost(
  drives: Record<string, Replay[]>,
  analyticsStore?: unknown,
) {
  const host = stubProcessorHost();
  if (analyticsStore) host.module.analyticsStore = analyticsStore;
  await host.runDrives([], drives);
  const records: ProcessorRecord[] = [];
  for (const build of processorFactoryBuilders as ProcessorFactoryBuilder[]) {
    const factory = await build(host.module);
    for (const id of Object.keys(drives)) {
      const { header } = await host.module.read.get(id);
      records.push(...(await factory(header, "switchboard")));
    }
  }

  const ordinals = new Map<string, number>();
  async function send(batch: OperationWithContext[], replaying = false) {
    const ordered = batch.map(({ operation, context }) => {
      const ordinal = ordinals.get(operation.id) ?? ordinals.size + 1;
      ordinals.set(operation.id, ordinal);
      return { operation, context: { ...context, ordinal } };
    });
    if (replaying)
      ordered.sort((a, b) => a.context.ordinal - b.context.ordinal);
    for (const { processor, filter, replayState, startFrom } of records) {
      if (replaying && startFrom === "current") continue;
      let entries = ordered.filter(({ context }) =>
        matchesFilter(filter, context),
      );
      if (replaying && replayState !== "exact") {
        const latest = new Map(
          entries.map((item) => [item.context.documentId, item]),
        );
        if (replayState === "collapse") {
          entries = entries.filter(
            (item) => latest.get(item.context.documentId) === item,
          );
        }
        entries = entries.map(({ operation, context }) => ({
          operation,
          context: {
            ...context,
            resultingState:
              replayState === "operations"
                ? undefined
                : latest.get(context.documentId)?.context.resultingState,
          },
        }));
      }
      if (entries.length) await processor.onOperations(entries);
    }
  }

  return {
    db: host.module.relationalDb,
    send,
    async rebuild(streams: OperationWithContext[][]) {
      for (const { processor } of records) await processor.clear!();
      await send(streams.flat(), true);
    },
    async close() {
      for (const { processor } of records) await processor.onDisconnect();
      await host.destroy();
    },
  };
}
