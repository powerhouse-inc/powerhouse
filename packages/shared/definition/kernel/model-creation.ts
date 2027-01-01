import { getGlobalRegistry } from "./global-registry.js";

export type ModelCreation = {
  readonly id: string;
  readonly version: number;
  /** The component references at materialization, before the project receives them. */
  readonly module?: object;
  /** Opaque identity shared by materializations of the same compiled version. */
  readonly materializedFrom?: object;
  /** A standalone version cannot supply a multi-version upgrade path. */
  readonly upgradeFamily?: object;
};

type Observer = (creation: ModelCreation) => void;
type Scope = {
  getStore(): Observer | undefined;
  run<T>(observer: Observer | undefined, work: () => T): T;
};

// The tooling and project may resolve separate copies of the kernel.
// Only tooling installs an async scope. No module or observer is global.
const registry = getGlobalRegistry<{ scope?: Scope }>(
  "powerhouse.document-model.creation-scope.v1",
  () => ({}),
);

export function modelCreationScope(create: () => Scope): Scope {
  return (registry.scope ??= create());
}

export function currentModelObserver() {
  return registry.scope?.getStore();
}
