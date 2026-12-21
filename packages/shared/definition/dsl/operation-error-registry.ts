import { getGlobalRegistry } from "../kernel/global-registry.js";

/** What `ph.error` records about a class; the compiler reads only this. */
export type OperationErrorDeclaration = {
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly template: string | null;
};

// `error` is whatever describe() was called on; the compiler checks it.
type RegisteredListing = {
  readonly error: unknown;
  readonly description: string;
};

// Its own key, not a member of descriptors.v1: an older copy of this package
// that created descriptors.v1 first would leave a new member undefined.
type Registry = {
  readonly declarations: WeakMap<object, OperationErrorDeclaration>;
  readonly listings: WeakSet<RegisteredListing>;
};

const registry = getGlobalRegistry<Registry>(
  "powerhouse.document-model.operation-errors.v1",
  () => ({ declarations: new WeakMap(), listings: new WeakSet() }),
);

export function registerOperationError(
  errorClass: object,
  declaration: OperationErrorDeclaration,
): void {
  registry.declarations.set(errorClass, declaration);
}

/** Records a frozen listing made by `describe`. */
export function registerErrorListing(listing: RegisteredListing): void {
  registry.listings.add(listing);
}

export function operationErrorDeclarationOf(
  value: unknown,
): OperationErrorDeclaration | undefined {
  return typeof value === "function"
    ? registry.declarations.get(value)
    : undefined;
}

export function errorListingOf(value: unknown): RegisteredListing | undefined {
  return value !== null &&
    typeof value === "object" &&
    registry.listings.has(value as RegisteredListing)
    ? (value as RegisteredListing)
    : undefined;
}

/** Whether `value` is a class that extends a `ph.error` class. */
export function extendsOperationError(value: unknown): boolean {
  if (typeof value !== "function") return false;
  try {
    for (
      let parent: unknown = Object.getPrototypeOf(value);
      typeof parent === "function";
      parent = Object.getPrototypeOf(parent)
    ) {
      if (registry.declarations.has(parent)) return true;
    }
  } catch {
    // A proxy whose getPrototypeOf trap throws is not a ph.error subclass.
  }
  return false;
}
