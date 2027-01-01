// @vitest-environment happy-dom

import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const painted: ReactNode[] = [];

// The boot painted its skeleton; the app graph is Connect's, minus the heavy app.
vi.mock(import("../src/boot.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  bootConnect: () =>
    Promise.resolve({ render: (node: ReactNode) => painted.push(node) }),
}));
vi.mock("../src/components/index.js", () => ({
  loadLocalPackage: (pkg: unknown) => pkg,
  AppLoader: () => null,
}));

describe("startConnect", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    painted.length = 0;
  });

  it("reports a rejected live selector edit without interrupting the next save", async () => {
    const { startConnect } = await import("../start-connect.js");
    const pkg = { [Symbol.toStringTag]: "Module" } as const;
    const update = vi.fn().mockImplementationOnce(() => {
      throw Object.assign(new Error("private diagnostic text"), {
        code: "PH-DM-INDEX-REVISION",
        path: ["library/book", 1, "byRisk", "select", 2],
      });
    });
    const toast = vi.fn();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("ph", {
      vetraPackageManager: { updateLocalPackage: update },
      toast,
    });
    const { updateLocalPackage } = startConnect(() => Promise.resolve(pkg));
    updateLocalPackage(pkg);
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(
        /library\/book@1\.byRisk.*revision 2.*higher revision/i,
      ),
      expect.objectContaining({ type: "connect-warning" }),
    );
    expect(toast.mock.calls[0][0]).not.toContain("private diagnostic text");
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("PH-DM-INDEX-REVISION"),
      expect.any(Error),
    );
    updateLocalPackage(pkg);
    expect(update).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledOnce();
  });

  it("keeps unexpected package callback errors visible", async () => {
    const { startConnect } = await import("../start-connect.js");
    const pkg = { [Symbol.toStringTag]: "Module" } as const;
    vi.stubGlobal("ph", {
      vetraPackageManager: {
        updateLocalPackage() {
          throw new Error("Unrelated failure");
        },
      },
    });
    const { updateLocalPackage } = startConnect(() => Promise.resolve(pkg));
    expect(() => updateLocalPackage(pkg)).toThrow("Unrelated failure");
  });
  it("renders the app into the painted root", async () => {
    const { startConnect } = await import("../start-connect.js");

    const pkg = { [Symbol.toStringTag]: "Module" } as const;
    startConnect(() => Promise.resolve(pkg));

    expect(painted).toHaveLength(1);
  });
});
