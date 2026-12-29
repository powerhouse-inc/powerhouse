import type * as DocumentModel from "document-model";
import { vi } from "vitest";

vi.mock("document-model", async (importOriginal) => {
  const { appendFileSync } = await import("node:fs");
  const original = await importOriginal<typeof DocumentModel>();
  const mutant = process.env.REDUCER_MUTANT ?? "none";
  const log = process.env.REDUCER_MUTANT_LOG;

  const breakReducer =
    (reduce: (...args: any[]) => any) =>
    (
      state: unknown,
      input: { amountCents?: number } | undefined,
      ...rest: unknown[]
    ) => {
      const amount = input?.amountCents;
      if (
        typeof amount === "number" &&
        ((mutant === "wrong-total" && amount > 0) ||
          (mutant === "accepted-invalid" && amount <= 0))
      ) {
        if (log) appendFileSync(log, mutant + "\n");
        return reduce(
          state,
          { ...input, amountCents: amount > 0 ? amount + 1 : 1 },
          ...rest,
        );
      }
      return reduce(state, input, ...rest);
    };

  type Operation = { reduce: (...args: unknown[]) => unknown };
  type Builders = Record<"global" | "local", (operation: Operation) => unknown>;
  const breakBuilders = (builders: Builders): Builders => ({
    global: (operation) =>
      builders.global({ ...operation, reduce: breakReducer(operation.reduce) }),
    local: (operation) =>
      builders.local({ ...operation, reduce: breakReducer(operation.reduce) }),
  });

  const defineDocumentModel: typeof original.defineDocumentModel = (config) => {
    const context = original.defineDocumentModel(config);
    return {
      ...context,
      module: (key, moduleConfig) =>
        context.module(key, {
          ...moduleConfig,
          operations: (builders: Builders) =>
            (moduleConfig.operations as (builders: Builders) => never)(
              breakBuilders(builders),
            ),
        } as typeof moduleConfig),
    };
  };

  return { ...original, defineDocumentModel };
});
