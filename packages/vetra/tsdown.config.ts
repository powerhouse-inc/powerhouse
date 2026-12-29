import { defineConfig } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";
export default defineConfig({
  entry: [
    "index.ts",
    "document-models/index.ts",
    "document-models/*/index.ts",
    "editors/index.ts",
    "editors/*/index.ts",
    "drive-layout/index.ts",
  ],
  platform: "neutral",
  outDir: "dist",
  // tsgo emits no dts for JSON entries; ship the manifest as-is for `./manifest`.
  copy: [{ from: "powerhouse.manifest.json", to: "dist" }],
  clean: true,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
});
