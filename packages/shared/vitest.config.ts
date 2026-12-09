import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve the package's own tsconfig "paths" (e.g. "document-model" ->
    // ./document-model) so tests don't need a workspace dependency on the
    // document-model package, which would create a circular project reference.
    tsconfigPaths: true,
    alias: {
      // `document-model` is a thin re-export of this package's own
      // ./document-model. Alias it to the local source so document-drive tests
      // resolve at runtime without a workspace dependency on the document-model
      // package — that dependency would form a circular project graph (TS6202).
      "document-model": fileURLToPath(
        new URL("./document-model/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    globals: true,
    environment: "node",
    // Scoped include: the schema/connect suites plus the document-drive tests.
    // Other shared test suites (clis/tests/* hit the npm registry, etc.) have
    // their own runners / environment requirements; folding them in is a
    // separate effort.
    include: [
      "document-model/set-slug.test.ts",
      "document-model/config-entry-schema.test.ts",
      "constants.test.ts",
      "clis/build-config.test.ts",
      "clis/build-pieces.test.ts",
      "clis/package-style.test.ts",
      "clis/services/use-local.test.ts",
      "clis/services/linked-router-types.test.ts",
      "clis/source-config-schema.test.ts",
      "clis/definition-sources.test.ts",
      "clis/project-ports.test.ts",
      "clis/project-env.test.ts",
      "clis/ph-dir.test.ts",
      "clis/owner-only.test.ts",
      "clis/owner-only-unrestricted.test.ts",
      "clis/identity.test.ts",
      "clis/credential-records.test.ts",
      "clis/sessions.test.ts",
      "clis/host-sessions.test.ts",
      "clis/local-sign-in.test.ts",
      "clis/real-paths.test.ts",
      "clis/retired-flags.test.ts",
      "clis/unsigned-writes.test.ts",
      "clis/deprecations.test.ts",
      "clis/args/vetra-ports.test.ts",
      "clis/file-system/dependencies.test.ts",
      "clis/file-system/spawn-async.test.ts",
      "clis/file-system/package-manager.test.ts",
      "clis/file-system/write-layer.test.ts",
      "connect/background.test.ts",
      "connect/config-loader.test.ts",
      "connect/env-config.test.ts",
      "connect/image-ref.test.ts",
      "connect/entrypoint-seed.test.ts",
      "connect/nginx-template.test.ts",
      "connect/pwa-config.test.ts",
      "connect/pwa-manifest.test.ts",
      "connect/shared-deps.test.ts",
      "connect/connect-config-schema.test.ts",
      "connect/origin-placeholder.test.ts",
      "host-tokens/host-tokens.test.ts",
      "host-tokens/drive-address.test.ts",
      "host-tokens/host-session-grant.test.ts",
      "document-drive/**/*.test.ts",
      "document-model/action-id.test.ts",
      "document-model/action-order.test.ts",
      "document-model/action-signature.test.ts",
      "document-model/action-timestamp.test.ts",
      "document-model/action-transport.test.ts",
      "document-model/base-reducer-protocol.test.ts",
      "document-model/base-reducer-version.test.ts",
      "document-model/create-base-reducer.test.ts",
      "document-model/definition-types.test.ts",
      "document-model/subgraph-definition-types.test.ts",
      "document-model/files.test.ts",
      "document-model/mock.test.ts",
      "document-model/create-document.test.ts",
      "document-model/peer-agreement.test.ts",
      "document-model/purge.test.ts",
      "document-model/reducer-errors.test.ts",
      "document-model/purge-replay.test.ts",
      "document-model/reducer-rewind.test.ts",
      "document-model/retraction.test.ts",
      "document-model/retraction.property.test.ts",
      "document-model/retraction-replay.test.ts",
      "document-model/retraction-advance.test.ts",
      "document-model/retraction-tail.property.test.ts",
      "document-model/signature-policy.test.ts",
      "document-model/undo-redo-batch.test.ts",
      "document-model/undo-redo-plan.test.ts",
      "document-model/undo-operation-replay.test.ts",
      "document-model/signature-transport.test.ts",
      "document-model/upgrades.test.ts",
      "document-model/utils.test.ts",
      "processors/**/*.test.ts",
      "registry/manifest-slim.test.ts",
      "registry/updates.test.ts",
      "testing/*.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
