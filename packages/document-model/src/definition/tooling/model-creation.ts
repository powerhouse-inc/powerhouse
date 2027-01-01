import {
  type ModelCreation,
  modelCreationScope,
} from "@powerhousedao/shared/definition/internal";
import { AsyncLocalStorage } from "node:async_hooks";

type Observer = (creation: ModelCreation) => void;

/** @experimental Collect only calls made in this source evaluation.
 * Importers enter with no observer when initializing dependencies. */
export async function withModelCreations<T>(
  observe: Observer | undefined,
  work: () => T | Promise<T>,
): Promise<T> {
  const scope = modelCreationScope(
    () => new AsyncLocalStorage<Observer | undefined>(),
  );
  if (!observe) return scope.run(undefined, work);
  try {
    return await scope.run((event) => observe?.(event), work);
  } finally {
    // Detached work must neither retain the journal nor record against a later entry.
    observe = undefined;
  }
}
