import type { Plugin } from "vite";

export function buildInfo(): Plugin {
  const id = "virtual:build-info";
  const buildLabel = process.env.PREVIEW_LABEL ?? "local";
  return {
    name: "project-build-info",
    config(config) {
      // Our offline client already provides the browser's runtime dependencies.
      if (process.env.PREVIEW_SKIP_PREBUNDLE === "1") {
        config.optimizeDeps = { noDiscovery: true, include: [] };
      }
    },
    resolveId(source) {
      if (source === id) return "\0" + id;
    },
    load(source) {
      if (source === "\0" + id)
        return "export const buildLabel = " + JSON.stringify(buildLabel);
    },
  };
}
