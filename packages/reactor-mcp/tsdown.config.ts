import { defineConfig } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/cli.ts",
    "src/tools/index.ts",
    "src/admin-tools.ts",
    "src/remote.ts",
  ],
  outDir: "dist",
  platform: "node",
  clean: true,
  dts: { generator: "tsgo", tsconfig: "tsconfig.dts.json" },
  plugins: [dtsExportList()],
  sourcemap: true,
});
