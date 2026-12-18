// Model only: run actions through a document model's reducer, and read the
// state, each operation's error, and the resultingState the reactor would send
// with each operation. No host, no reactor.
import type { Action, PHDocument } from "document-model";

type Reducer<D extends PHDocument> = (document: D, action: Action) => D;
type ModelModule<D extends PHDocument> = {
  reducer: Reducer<D>;
  utils: { createDocument: () => D };
};

export type Replay<D extends PHDocument = PHDocument> = {
  document: D;
  /** resultingState by `<scope>/<index>`: the state after it, with its header. */
  states: Map<string, string>;
};

/** Applies the actions in order, keeping the state each operation leaves. */
export function replay<D extends PHDocument>(
  initial: D,
  reducer: Reducer<D>,
  actions: Action[],
): Replay<D> {
  let document = initial;
  const states = new Map<string, string>();
  for (const action of actions) {
    document = reducer(document, action);
    const operation = document.operations[action.scope]!.at(-1)!;
    states.set(
      `${action.scope}/${operation.index}`,
      JSON.stringify({ ...document.state, header: document.header }),
    );
  }
  return { document, states };
}

/** A new document of the model with the actions applied. */
export function apply<D extends PHDocument>(
  model: ModelModule<D>,
  actions: Action[],
): D {
  return replay(model.utils.createDocument(), model.reducer, actions).document;
}

/** Each operation's error in a scope, or null where it succeeded. */
export function operationErrors(
  document: PHDocument,
  scope = "global",
): (string | null)[] {
  return (document.operations[scope] ?? []).map(
    (operation) => operation.error ?? null,
  );
}
