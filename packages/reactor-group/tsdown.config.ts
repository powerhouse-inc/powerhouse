import { defineConfig } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";
export default defineConfig({
  entry: ["index.ts", "document-models/index.ts", "document-models/*/index.ts"],
  platform: "neutral",
  outDir: "dist",
  clean: true,
  dts: { generator: "tsgo", tsconfig: "tsconfig.dts.json" },
  plugins: [dtsExportList()],
  sourcemap: true,
});
