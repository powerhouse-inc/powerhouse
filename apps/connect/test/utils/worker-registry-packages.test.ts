import { describe, expect, it, vi } from "vitest";
import {
  registryPackageSpec,
  subscribeRegistryPackageChanges,
} from "../../src/utils/worker-registry-packages.js";

type RegistryPackage = { name: string; version: string | undefined };

function fakeManager(packages: RegistryPackage[]) {
  const handlers = new Set<() => void>();
  return {
    packages,
    getRegistryPackages() {
      return this.packages;
    },
    subscribe(handler: () => void) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    notify() {
      for (const handler of handlers) handler();
    },
  };
}

describe("registryPackageSpec", () => {
  it("pins the version when known", () => {
    expect(registryPackageSpec({ name: "@s/p", version: "1.2.3" })).toBe(
      "@s/p@1.2.3",
    );
    expect(registryPackageSpec({ name: "p", version: undefined })).toBe("p");
  });
});

describe("subscribeRegistryPackageChanges", () => {
  it("skips the packages present when it subscribed", () => {
    const manager = fakeManager([{ name: "boot", version: "1.0.0" }]);
    const onChange = vi.fn();
    subscribeRegistryPackageChanges(manager, onChange);

    manager.notify();

    expect(onChange).not.toHaveBeenCalled();
  });

  it("withdraws a registry package once and sends its unchanged version on reinstall", () => {
    const item = { name: "@app/reports", version: "1.0.0" };
    const manager = fakeManager([item]);
    const added = vi.fn();
    const removed = vi.fn();
    subscribeRegistryPackageChanges(manager, added, removed);
    manager.packages = [];
    manager.notify();
    manager.notify();
    manager.packages = [item];
    manager.notify();
    expect(removed.mock.calls).toEqual([[["@app/reports"]]]);
    expect(added.mock.calls).toEqual([[["@app/reports@1.0.0"]]]);
  });

  it("reports a package added after boot, and each later version once", () => {
    const manager = fakeManager([{ name: "boot", version: "1.0.0" }]);
    const onChange = vi.fn();
    subscribeRegistryPackageChanges(manager, onChange);

    manager.packages = [
      ...manager.packages,
      { name: "late", version: "1.0.0" },
    ];
    manager.notify();
    manager.notify();
    manager.packages = [
      { name: "boot", version: "2.0.0" },
      { name: "late", version: "1.0.0" },
    ];
    manager.notify();

    expect(onChange.mock.calls).toEqual([[["late@1.0.0"]], [["boot@2.0.0"]]]);
  });
});
