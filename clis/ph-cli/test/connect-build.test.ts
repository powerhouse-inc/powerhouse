// Focused tests for `runConnectBuild` guard logic. We don't actually invoke
// vite here — the goal is to verify the positional-arity guard fires before
// any heavy build work runs.

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanDistExcept,
  isVendorEnabled,
  CONNECT_OWN_VENDOR_DEPS,
  productionVendorInclude,
  runConnectBuild,
  vendorImportMapEntries,
} from "../src/services/connect-build.js";
import type * as BuilderTools from "@powerhousedao/builder-tools";
import type * as Vite from "vite";
import type { ConnectBuildArgs } from "../src/types.js";
import { runBuild } from "../src/services/build.js";
import { UNSAFE_BUILD_WARNING } from "../src/services/package-build/steps/typecheck.js";

// Stops runConnectBuild at its package build, before vite.
const PACKAGE_BUILD_REACHED = new Error("package build reached");
vi.mock("../src/services/build.js", () => ({
  runBuild: vi.fn(),
}));
// Only the test that runs a whole Connect build reaches these.
vi.mock("vite", async (importOriginal) => ({
  ...(await importOriginal<typeof Vite>()),
  build: vi.fn(),
}));
vi.mock("@powerhousedao/builder-tools", async (importOriginal) => ({
  ...(await importOriginal<typeof BuilderTools>()),
  getConnectBaseViteConfig: vi.fn(() => ({})),
}));

function mk(partial: Partial<ConnectBuildArgs>): ConnectBuildArgs {
  return {
    outDir: "dist",
    json: undefined,
    renownUrl: undefined,
    renownNetworkId: undefined,
    renownChainId: undefined,
    allowAddDrive: undefined,
    externalPackages: undefined,
    remoteDrivesEnabled: undefined,
    remoteDrivesAllowAdd: undefined,
    remoteDrivesAllowDelete: undefined,
    localDrivesEnabled: undefined,
    localDrivesAllowAdd: undefined,
    localDrivesAllowDelete: undefined,
    packagesRegistry: undefined,
    appName: undefined,
    homeBackground: undefined,
    sentryDsn: undefined,
    sentryEnv: undefined,
    sentryTracingEnabled: undefined,
    keyPositional: undefined,
    valuePositional: undefined,
    connectBasePath: "/",
    logLevel: "info",
    defaultDrivesUrl: "",
    drivesPreserveStrategy: "preserve-by-url-and-detach",
    ignoreTypeErrors: false,
    ...partial,
  } as ConnectBuildArgs;
}

describe("runConnectBuild positional guard", () => {
  it("throws an actionable error when only <key> is passed (no <value>)", async () => {
    await expect(
      runConnectBuild(mk({ keyPositional: "connect.renown.url" })),
    ).rejects.toThrow(/positional override requires both <key> and <value>/);
  });
  it("error message points users at `ph connect config <key>` for reads", async () => {
    await expect(
      runConnectBuild(mk({ keyPositional: "connect.renown.url" })),
    ).rejects.toThrow(/use `ph connect config <key>`/);
  });
});

describe("runConnectBuild's package build", () => {
  it.each([[true], [false]])(
    "type-checks unless --ignore-type-errors was passed (ignoreTypeErrors: %s)",
    async (ignoreTypeErrors) => {
      vi.mocked(runBuild).mockReset().mockRejectedValue(PACKAGE_BUILD_REACHED);
      await expect(runConnectBuild(mk({ ignoreTypeErrors }))).rejects.toBe(
        PACKAGE_BUILD_REACHED,
      );
      expect(vi.mocked(runBuild).mock.calls[0][0]).toMatchObject({
        outDir: "dist",
        ignoreTypeErrors,
      });
    },
  );

  it.each([[false], [true]])(
    "repeats the type-error warning last when the package built despite them (typesOk: %s)",
    async (typesOk) => {
      const outDir = mkdtempSync(join(tmpdir(), "ph-connect-build-"));
      vi.stubEnv("PH_CONNECT_VENDOR", "0");
      vi.stubEnv("PH_CONNECT_REACTOR_WORKER", "0");
      vi.stubEnv("PH_CONNECT_PRECOMPRESS", "0");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        vi.mocked(runBuild).mockReset().mockResolvedValue({ typesOk });
        await runConnectBuild(mk({ outDir, ignoreTypeErrors: true }));
        expect(warn.mock.calls.at(-1)).toEqual(
          typesOk ? undefined : [`\n${UNSAFE_BUILD_WARNING}`],
        );
      } finally {
        warn.mockRestore();
        vi.unstubAllEnvs();
        rmSync(outDir, { recursive: true, force: true });
      }
    },
  );
});

describe("isVendorEnabled", () => {
  it("defaults to enabled when the env var is unset", () => {
    expect(isVendorEnabled({})).toBe(true);
  });

  it("disables on 0", () => {
    expect(isVendorEnabled({ PH_CONNECT_VENDOR: "0" })).toBe(false);
  });

  it("disables on false", () => {
    expect(isVendorEnabled({ PH_CONNECT_VENDOR: "false" })).toBe(false);
  });

  it("stays enabled on 1 / true / other values", () => {
    expect(isVendorEnabled({ PH_CONNECT_VENDOR: "1" })).toBe(true);
    expect(isVendorEnabled({ PH_CONNECT_VENDOR: "true" })).toBe(true);
    expect(isVendorEnabled({ PH_CONNECT_VENDOR: "yes" })).toBe(true);
  });
});

describe("cleanDistExcept", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function mkDist(entries: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "ph-clean-dist-"));
    dirs.push(dir);
    for (const e of entries) {
      const p = join(dir, e);
      writeFileSync(p, "x");
    }
    return dir;
  }

  it("keeps the named entries and removes the rest", () => {
    const dir = mkDist([
      "assets",
      "index.html",
      "build-hash.json",
      "__vendor__",
    ]);
    const removed = cleanDistExcept(dir, ["__vendor__"]);
    expect(removed).toBe(3);
    expect(existsSync(join(dir, "__vendor__"))).toBe(true);
    expect(existsSync(join(dir, "assets"))).toBe(false);
    expect(existsSync(join(dir, "index.html"))).toBe(false);
  });

  it("returns 0 for a missing dist", () => {
    expect(
      cleanDistExcept(join(tmpdir(), "does-not-exist-12345"), ["__vendor__"]),
    ).toBe(0);
  });
});

describe("productionVendorInclude", () => {
  const include = productionVendorInclude();

  // Regression: `@powerhousedao/connect` is in DEFAULT_VENDOR_INCLUDE (the
  // dev-server heavy set). Vendoring it for production bundles Connect's dist
  // for the browser, which drags in its node-only `@powerhousedao/config/node`
  // import -> read-pkg -> unicorn-magic's browser entry (no `toPath`) and
  // fails the whole vendor build, and with it `ph connect build`.
  it("omits the Connect app itself", () => {
    expect(include).not.toContain("@powerhousedao/connect");
  });

  // The app build never externalizes Connect (SHARED_DEP_SPECIFIERS omits it),
  // so an import-map entry for it would be dead weight even if it did build.
  it("omits every @powerhousedao/connect subpath", () => {
    expect(
      include.some(
        (s) =>
          s === "@powerhousedao/connect" ||
          s.startsWith("@powerhousedao/connect/"),
      ),
    ).toBe(false);
  });

  // One core and one router for Connect and the packages it loads.
  it("vendors connect-core and the router", () => {
    expect(include).toContain("@powerhousedao/connect-core");
    expect(include).toContain("@tanstack/react-router");
  });

  // The bare root's barrel reaches node-only modules; only its browser-safe
  // subpaths are vendorable.
  it("omits the bare @powerhousedao/shared root but keeps its subpaths", () => {
    expect(include).not.toContain("@powerhousedao/shared");
    expect(include).toContain("@powerhousedao/shared/connect");
    expect(include).toContain("@powerhousedao/shared/registry/urls");
  });

  it("still vendors the heavy shared libraries", () => {
    expect(include).toContain("document-model");
    expect(include).toContain("@powerhousedao/reactor-browser");
    expect(include).toContain("@powerhousedao/design-system/connect");
    expect(include).toContain("zod");
  });

  // Connect imports these roots directly; unvendored, the app bundle duplicates
  // the design-system icon chunk and the reactor already inside the vendor.
  it("vendors the roots Connect imports alongside the vendored subpaths", () => {
    expect(include).toContain("@powerhousedao/design-system");
    expect(include).toContain("@powerhousedao/reactor");
  });

  it("has no duplicates", () => {
    expect(include.length).toBe(new Set(include).size);
  });
});

describe("CONNECT_OWN_VENDOR_DEPS", () => {
  // Projects don't install connect-core, so its subpaths resolve from Connect.
  it("lists connect-core's shared subpaths, not its route tree or boot config", () => {
    expect(CONNECT_OWN_VENDOR_DEPS).toEqual(
      expect.arrayContaining([
        "@powerhousedao/connect-core",
        "@powerhousedao/connect-core/router",
        "@powerhousedao/connect-core/views",
        "@tanstack/react-router",
      ]),
    );
    expect(CONNECT_OWN_VENDOR_DEPS).not.toContain(
      "@powerhousedao/connect-core/route-tree",
    );
    expect(CONNECT_OWN_VENDOR_DEPS).not.toContain(
      "@powerhousedao/connect-core/runtime-config",
    );
  });
});

describe("vendorImportMapEntries", () => {
  const raw = {
    "document-model": "/__vendor__/document_model.js",
    "@powerhousedao/reactor-browser": "/__vendor__/_powerhousedao_rb.js",
  };

  // An import map *address* must be a URL or start with "/", "./" or "../".
  // Anything else is a bare specifier, which the browser rejects: the entry is
  // dropped, the specifier resolves to null, and every shared import fails
  // with "blocked by a null value". Stripping the leading slash produced
  // exactly that, so the whole vendor mechanism was inert in the browser.
  const isValidAddress = (v: string) =>
    v.startsWith("/") ||
    v.startsWith("./") ||
    v.startsWith("../") ||
    v.includes("://");

  it("emits addresses the browser accepts at a root base", () => {
    const out = vendorImportMapEntries(raw, "/");
    expect(Object.values(out).every(isValidAddress)).toBe(true);
    expect(out["document-model"]).toBe("/__vendor__/document_model.js");
  });

  it("prefixes the deploy base so a subpath deploy resolves", () => {
    const out = vendorImportMapEntries(raw, "/connect/");
    expect(Object.values(out).every(isValidAddress)).toBe(true);
    expect(out["document-model"]).toBe("/connect/__vendor__/document_model.js");
  });

  it("keeps the dynamic-base placeholder for the proxy to substitute", () => {
    const out = vendorImportMapEntries(raw, "/__PH_DYNAMIC_BASE__/");
    expect(out["document-model"]).toBe(
      "/__PH_DYNAMIC_BASE__/__vendor__/document_model.js",
    );
    expect(Object.values(out).every(isValidAddress)).toBe(true);
  });

  it("never collapses a base and path into a doubled slash", () => {
    expect(
      Object.values(vendorImportMapEntries(raw, "/connect/")),
    ).not.toContain("/connect//__vendor__/document_model.js");
  });
});
