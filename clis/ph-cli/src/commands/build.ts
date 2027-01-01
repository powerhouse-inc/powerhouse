import { buildArgs } from "@powerhousedao/shared/clis/args";
import { command } from "cmd-ts";

export const build = command({
  name: "build",
  description: `
Build a Powerhouse package for publishing: a browser bundle and a node bundle of its
document models, scalars, editors, subgraphs and processors, type declarations, and its
stylesheet.

Managed index releases require --release --against <file> and a release
authority history selected by PH_INDEX_RELEASE_HISTORY. Supply --index-profile
<file> with --release to check the intended deployment.

Pieces under pieces/ are built too, each into its own self-contained module under
dist/node/pieces/<name>, with a descriptor.json and package.json written beside it and
the piece listed in dist/powerhouse.manifest.json. A piece takes the package's version: an
entry in pieces/index.ts that declares version fails the build. A package that ships only
pieces is an ordinary package: it carries the same boilerplate, and every step above runs
for it too.

tsc runs first. If it reports type errors the build asks whether to go ahead, and stops
where it can't ask. --ignore-type-errors builds without asking; a package built that way
can load and still fail at runtime, so don't publish it.`,
  args: buildArgs,
  handler: async (args) => {
    if (args.debug) {
      console.log(args);
    }
    try {
      const { runBuild } = await import("../services/build.js");
      await runBuild(args, { checkDefinitions: true, ownsProcess: true });
    } catch (error) {
      // The message includes its cause; --debug adds the stack and the cause again.
      console.error(
        args.debug || !(error instanceof Error) ? error : error.message,
      );
      process.exit(1);
    }
  },
});
