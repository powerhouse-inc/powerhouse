import type { ProjectDocumentModel, ProjectSubgraph } from "../api.js";
import {
  documentModelPrompt,
  indexSubgraphPrompt,
  plainObjectSubgraphPrompt,
  subgraphPrompt,
} from "./legacy-prompts.js";

type ModuleOfAnyKind =
  | { kind: "document-model"; module: ProjectDocumentModel }
  | { kind: "subgraph"; module: ProjectSubgraph }
  | { kind: "editor" | "app" | "processor" };

/** What DevTools offers for a legacy module: a `ph migrate` command and a
 * prompt for an agent that runs it, a prompt for converting it by hand, or
 * nothing. */
export type LegacyOffer =
  | {
      kind: "command";
      command: (options?: { dryRun: boolean }) => string;
      previewOnly?: true;
      agentPrompt: string;
    }
  | { kind: "by-hand"; agentPrompt: string }
  | { kind: "none" };

export type Legacy = {
  title: "Legacy document model" | "Legacy subgraph";
  /** The sentence under the title. */
  note: string;
  offer: LegacyOffer;
};

const CONVERT_NOTE =
  "Powerhouse 6.4 is planned to stop loading packages that have one. This notice goes away when DevTools reads the converted files.";

const INDEX_PREVIEW = "ph migrate --subgraphs --dry-run --json";

const directoryName = (folder: string) =>
  folder.slice(folder.lastIndexOf("/") + 1);

function commandOffer(
  flag: string,
  folder: string,
  prompt: (command: string) => string,
): LegacyOffer {
  const base = `ph migrate ${flag} ${directoryName(folder)}`;
  return {
    kind: "command",
    command: (options) => (options?.dryRun ? `${base} --dry-run` : base),
    agentPrompt: prompt(base),
  };
}

function subgraphLegacy(subgraph: ProjectSubgraph): Legacy | undefined {
  if (subgraph.authoring !== "legacy") return undefined;
  const title = "Legacy subgraph";
  const { folder } = subgraph;
  switch (subgraph.legacyKind) {
    case "class":
      return {
        title,
        note: CONVERT_NOTE,
        offer: commandOffer("--subgraph", folder, (command) =>
          subgraphPrompt({ folder, command }),
        ),
      };
    case "plain-object":
      return {
        title,
        note: CONVERT_NOTE,
        offer: {
          kind: "by-hand",
          agentPrompt: plainObjectSubgraphPrompt({ folder }),
        },
      };
    case "index-subgraph":
      return {
        title,
        note: "This host rejects defineIndexSubgraph. Preview the whole package to find missing source mappings and check schema and operation parity.",
        offer: {
          kind: "command",
          previewOnly: true,
          command: () => INDEX_PREVIEW,
          agentPrompt: indexSubgraphPrompt(folder, INDEX_PREVIEW),
        },
      };
    default:
      return subgraph.legacyKind satisfies never;
  }
}

function legacyDocumentModel(
  model: Extract<ProjectDocumentModel, { authoring: "legacy" }>,
): Legacy {
  const title = "Legacy document model";
  switch (model.legacyLayout) {
    case "stored":
    case "generated":
      return {
        title,
        note: CONVERT_NOTE,
        offer: commandOffer("--document-model", model.folder, (command) =>
          documentModelPrompt({
            folder: model.folder,
            type: model.documentType,
            command,
          }),
        ),
      };
    case "hand-written":
      return {
        title,
        note: `ph migrate cannot convert this model, because it has no ${directoryName(model.folder)}.json and no generated code. Write it with defineDocumentModel, keeping its document type, state and operations, or upgrade the package it comes from.`,
        offer: { kind: "none" },
      };
    default:
      return model.legacyLayout satisfies never;
  }
}

export function legacyOf(entry: ModuleOfAnyKind): Legacy | undefined {
  if (entry.kind === "document-model" && entry.module.authoring === "legacy") {
    return legacyDocumentModel(entry.module);
  }
  if (entry.kind === "subgraph") return subgraphLegacy(entry.module);
  return undefined;
}

export const countLegacy = (entries: readonly ModuleOfAnyKind[]) =>
  entries.filter((entry) => legacyOf(entry) !== undefined).length;
