type RegistryPackage = { name: string; version: string | undefined };

/** The spec the worker loads a registry package by: `name@version`, or the bare name. */
export function registryPackageSpec(pkg: RegistryPackage): string {
  return pkg.version ? `${pkg.name}@${pkg.version}` : pkg.name;
}

/** Report registry additions, version changes and removals exactly once per change. */
export function subscribeRegistryPackageChanges(
  manager: {
    getRegistryPackages(): RegistryPackage[];
    subscribe(handler: () => void): () => void;
  },
  onChange: (specs: string[]) => void,
  onRemove?: (names: string[]) => void,
): () => void {
  const sent = new Map(
    manager.getRegistryPackages().map((pkg) => [pkg.name, pkg.version]),
  );
  return manager.subscribe(() => {
    const packages = manager.getRegistryPackages();
    const active = new Set(packages.map((pkg) => pkg.name));
    const removed = [...sent.keys()].filter((name) => !active.has(name));
    const changed = packages.filter(
      (pkg) => !sent.has(pkg.name) || sent.get(pkg.name) !== pkg.version,
    );
    for (const name of removed) sent.delete(name);
    for (const pkg of changed) sent.set(pkg.name, pkg.version);
    if (removed.length) onRemove?.(removed);
    if (changed.length) onChange(changed.map(registryPackageSpec));
  });
}
