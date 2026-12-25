import type {
  Action,
  PHDocument,
  Reducer,
} from "@powerhousedao/shared/document-model";
import type { ReactorDrivePHState } from "../../src/types.js";
import type { History, Step } from "./histories.js";

type DriveUnderTest = {
  readonly reducer: Reducer<ReactorDrivePHState>;
  readonly utils: { createDocument(): PHDocument<ReactorDrivePHState> };
};

const BASE_REDUCER_VERSIONS = [1, 2, 3] as const;

const CREATION_ACTIONS = new Set(["CREATE_DOCUMENT", "UPGRADE_DOCUMENT"]);

function actionOf(step: Step, index: number): Action {
  return {
    ...step,
    id: `action-${index}`,
    timestampUtcMs: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
  };
}

export function runHistory(
  drive: DriveUnderTest,
  baseReducer: number,
  { steps }: Pick<History, "steps">,
) {
  const thrown: string[] = [];
  const created = drive.utils.createDocument();
  let document: PHDocument<ReactorDrivePHState> = {
    ...created,
    header: {
      ...created.header,
      protocolVersions: {
        ...created.header.protocolVersions,
        "base-reducer": baseReducer,
      },
    },
  };
  steps.forEach((step, index) => {
    try {
      document = drive.reducer(document, actionOf(step, index));
    } catch (error) {
      thrown.push(
        `${step.type} throws ${String(error).replaceAll(document.header.id, "<id>")}`,
      );
    }
  });
  return { document, thrown };
}

/** JSON that shows a key holding `undefined`, which plain JSON leaves out. */
const show = (value: unknown) =>
  JSON.stringify(value, (_, entry: unknown) =>
    entry === undefined ? "<undefined>" : entry,
  );

function describeResult({
  document,
  thrown,
}: ReturnType<typeof runHistory>): string {
  const rows = ["global", "local", "document"].flatMap((scope) =>
    (document.operations[scope] ?? [])
      .filter(({ action }) => !CREATION_ACTIONS.has(action.type))
      .map(({ action, index, skip, hash, error }) =>
        [
          `${scope} ${index} skip ${skip} ${action.type}`,
          show(action.input),
          hash,
          ...(error === undefined ? [] : [`error ${JSON.stringify(error)}`]),
        ].join(" "),
      ),
  );
  return [
    ...rows,
    ...thrown,
    `state.global ${show(document.state.global)}`,
    `state.local ${show(document.state.local)}`,
    `state.document ${JSON.stringify(document.state.document)}`,
  ].join("\n");
}

/** What each history does at every base-reducer version, as readable text. */
export function describeHistories(
  drive: DriveUnderTest,
  histories: readonly History[],
): string {
  return histories
    .map((history) => {
      const versionsByResult = new Map<string, number[]>();
      for (const version of BASE_REDUCER_VERSIONS) {
        const result = describeResult(runHistory(drive, version, history));
        versionsByResult.set(result, [
          ...(versionsByResult.get(result) ?? []),
          version,
        ]);
      }
      return [...versionsByResult]
        .map(
          ([result, versions]) =>
            `## ${history.name}, base-reducer ${versions.join(", ")}\n${result}\n`,
        )
        .join("\n");
    })
    .join("\n");
}
