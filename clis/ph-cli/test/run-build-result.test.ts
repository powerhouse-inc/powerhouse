// `runBuild` hands its callers what the package build found: a Connect build
// repeats the type-error warning last only when it learns of the errors.

import { describe, expect, it, vi } from "vitest";
import { runBuild } from "../src/services/build.js";
import { buildPackage } from "../src/services/package-build/run-build.js";
import type { BuildArgs } from "../src/types.js";

vi.mock("../src/services/package-build/run-build.js", () => ({
  buildPackage: vi.fn(),
}));

const args = {
  outDir: "dist",
  noSharedDeps: false,
  ignoreTypeErrors: true,
  release: false,
  debug: undefined,
} as BuildArgs;

describe("runBuild", () => {
  it.each([[true], [false]])(
    "returns whether the types were ok (typesOk: %s)",
    async (typesOk) => {
      vi.mocked(buildPackage).mockResolvedValue({ typesOk });
      expect(await runBuild(args)).toEqual({ typesOk });
    },
  );
});
