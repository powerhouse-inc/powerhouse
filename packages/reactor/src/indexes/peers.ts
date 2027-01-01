import { PLATFORM_RELEASE } from "../storage/migration-floor.js";

function share<T extends object>(scope: string, create: () => T): T {
  const key = Symbol.for(`powerhouse.indexes.v1.${PLATFORM_RELEASE}.${scope}`);
  const realm = globalThis as { [key: symbol]: T | undefined };
  const current = realm[key];
  if (current) return current;
  const value = create();
  if (Object.isExtensible(realm)) Object.defineProperty(realm, key, { value });
  return value;
}

// pnpm and package loaders can instantiate one release more than once.
// Forward public operations to the owning module. Keep the store, policy,
// principals and cursor state inside that module.
export function indexOwners<Methods extends object>(
  scope: "readers" | "hosts" | "barrier-databases",
  methods: Methods,
) {
  const owners = share(scope, () => new WeakMap<object, Methods>());
  Object.freeze(methods);
  return {
    register<T extends object>(receiver: T): T {
      owners.set(receiver, methods);
      return receiver;
    },
    for(receiver: object): Methods {
      return owners.get(receiver) ?? methods;
    },
  };
}

// Serialized receipts have an opaque reference instead of an object identity.
// Do not publish a list of receipts or keep unloaded copies of Reactor alive.
export function indexReferences<
  Methods extends { owns(reference: string): boolean },
>(methods: Methods) {
  const peers = share("barrier-issuers", () => new Set<WeakRef<Methods>>());
  Object.freeze(methods);
  for (const peer of peers) if (!peer.deref()) peers.delete(peer);
  peers.add(new WeakRef(methods));
  return (reference: string) => {
    if (!methods.owns(reference)) {
      for (const peer of peers) {
        const other = peer.deref();
        if (!other) peers.delete(peer);
        else if (other !== methods && other.owns(reference)) return other;
      }
    }
    return methods;
  };
}
