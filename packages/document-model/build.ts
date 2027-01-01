import { build } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";

const dts = { generator: "tsgo", tsconfig: "tsconfig.dts.json" } as const;

await build({
  entry: {
    index: "./index.ts",
    mock: "./mock.ts",
    scalars: "./scalars.ts",
    "index-selector-host": "./src/index-selector-host/index.ts",
    "index-selector-worker":
      "./src/index-selector-host/index-selector-worker.ts",
  },
  outDir: "dist",
  platform: "neutral",
  clean: true,
  dts,
  plugins: [dtsExportList()],
  sourcemap: true,
});

await build({
  entry: ["node.mts", "tooling.ts", "index-declarations.ts"],
  outDir: "dist",
  platform: "node",
  clean: false,
  dts,
  plugins: [dtsExportList()],
  sourcemap: true,
});
