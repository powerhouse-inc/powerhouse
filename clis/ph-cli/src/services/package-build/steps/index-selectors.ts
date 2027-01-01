import type { SelectorManifest } from "@powerhousedao/codegen/index-selectors";
import { resolve } from "node:path";
import { BuildRefusal } from "../pipeline/steps.js";

export async function indexSelectorPlugins(ctx: {
  readonly projectRoot: string;
  readonly findings: { readonly indexManifest?: SelectorManifest };
}) {
  if (!ctx.findings.indexManifest?.selectors.length) return [];
  const { prepareIndexSelectorSources } =
    await import("@powerhousedao/codegen/index-selectors");
  try {
    const { files } = prepareIndexSelectorSources(
      ctx.projectRoot,
      ctx.findings.indexManifest,
    );
    return [
      {
        name: "ph-index-selectors",
        load(id: string) {
          return files.get(resolve(id)) ?? null;
        },
      },
    ];
  } catch (error) {
    if (error instanceof Error) throw new BuildRefusal(error.message);
    throw error;
  }
}
