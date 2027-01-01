import { build } from "tsdown";
import { dtsExportList } from "../../tsdown.dts.mjs";

await build({
  entry: [
    "index.ts",
    "constants.ts",
    "analytics/index.ts",
    "connect/index.ts",
    // Config loader + single JSON adapter. node:fs is dynamically imported
    // inside the adapter's read/write methods so neither file appears in the
    // browser bundle's static import graph.
    "connect/config-loader.ts",
    "connect/json-adapter.ts",
    // Image refs (node:fs): the Connect build and host-core drives resolve
    // project image paths with it; not part of the browser barrel.
    "connect/image-ref.ts",
    "document-model/index.ts",
    "document-model/utils.ts",
    "document-model/mock.ts",
    // Dependency-free deep entries for the reactor RPC client, which runs in
    // piece workers and must not load the document-model barrel (zod, crypto).
    "document-model/version.ts",
    "document-model/errors.ts",
    "document-model/action-id.ts",
    // Its own declaration file, so editors' `dispatch` type is readable by name.
    "document-model/dispatch.ts",
    "document-drive/index.ts",
    // The authoring kernel, which document-model re-exports.
    "definition/index.ts",
    "scalars/index.ts",
    // Kernel pieces for document-model's tooling.
    "definition/kernel.ts",
    "definition/internal.ts",
    "definition/selector-runtime.ts",
    "processors/index.ts",
    // Test helpers; their PGlite peers are optional.
    "processors/testing.ts",
    // Test signer: WebCrypto only, for node and browser suites.
    "testing/index.ts",
    "registry/index.ts",
    // Browser-safe deep entries: Connect and the design system import these
    // directly so they don't pull the registry barrel's node:fs helpers into
    // the browser bundle.
    "registry/manifest-slim.ts",
    "registry/urls.ts",
    "registry/updates.ts",
    // Zod-only Connect config schema: host-core's neutral entries and the
    // connect runner import it without the connect barrel.
    "connect/connect-config-schema.ts",
    // Dependency-free: the `${origin}` placeholder a proxied Connect's config
    // carries. Connect resolves it in the browser; host-core, the connect
    // runner and the portle plugin write and route by it.
    "connect/origin-placeholder.ts",
    // Node only: serving a built Connect swaps its shell, with no bundler around.
    "connect/app-shell.ts",
    // Output tokens (zod only): host-core re-exports them, and the Connect
    // config schema's declared form makes its URL fields token-able.
    "host-tokens/index.ts",
  ],
  outDir: "dist",
  platform: "neutral",
  clean: true,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
  deps: {
    neverBundle: [/^node:.*/],
  },
});

await build({
  entry: ["clis/index.mts"],
  outDir: "dist/clis",
  platform: "node",
  clean: false,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
});

// Sub-paths so cli.ts and command files can import only what they need
// without pulling the full clis bundle on the cold path.
await build({
  entry: ["clis/args/*.ts", "!clis/args/*.test.ts"],
  outDir: "dist/clis/args",
  platform: "node",
  clean: false,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
});

await build({
  entry: [
    "clis/constants.ts",
    "clis/definition-sources.ts",
    "clis/project-ports.ts",
    "clis/project-env.ts",
    "clis/ph-dir.ts",
    "clis/owner-only.ts",
    "clis/identity.ts",
    "clis/credential-records.ts",
    "clis/sessions.ts",
    "clis/app-identity.ts",
    "clis/host-sessions.ts",
    "clis/local-sign-in.ts",
    "clis/real-paths.ts",
    "clis/utils.ts",
    "clis/command-names.ts",
    "clis/retired-flags.ts",
    "clis/unsigned-writes.ts",
    "clis/migrate-options.ts",
    "clis/deprecations.ts",
    "clis/services/telemetry.ts",
    "clis/build-config.mts",
    "clis/build-pieces.mts",
    "clis/package-style.ts",
  ],
  outDir: "dist/clis",
  platform: "node",
  clean: false,
  dts: { generator: "tsgo" },
  plugins: [dtsExportList()],
  sourcemap: true,
});
