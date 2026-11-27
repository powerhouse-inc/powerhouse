import type { TraceFiles } from "@powerhousedao/shared/build-pieces";
import { resolve } from "node:path";
import { nodeFileTrace } from "@vercel/nft";

// nft reports paths relative to its base; from "/" that is every path minus its root.
// One cache per build: the traces of a project's packages share most files.
export function createTraceFiles(): TraceFiles {
  const cache = {};
  return (file) => traceFile(file, cache);
}

export const traceFiles: TraceFiles = createTraceFiles();

/**
 * System folders, relative to base "/". Package code can name a system file
 * by its absolute path: pieces-framework's vendored `is_chromium_installed`
 * calls `fs.existsSync("/usr/bin/chromium")`. nft keeps the assets of a
 * package under node_modules to that package's folder, but a linked workspace
 * package resolves outside node_modules, and from base "/" nothing is outside
 * the base, so nft took the binary for an asset, read it as a module, and
 * failed on one of 512 MiB or more. No file a build carries lives here.
 */
const SYSTEM_DIRS = /^(?:s?bin|usr\/(?:local\/)?s?bin|proc|sys|dev)\//;

async function traceFile(file: string, cache: object) {
  const { fileList, reasons } = await nodeFileTrace([file], {
    base: "/",
    cache,
    ignore: (path) => SYSTEM_DIRS.test(path),
  });
  const absolute = (p: string) => resolve("/", p);
  return {
    fileList: new Set([...fileList].map(absolute)),
    reasons: new Map(
      [...reasons].map(([p, reason]) => [
        absolute(p),
        { parents: new Set([...reason.parents].map(absolute)) },
      ]),
    ),
  };
}
