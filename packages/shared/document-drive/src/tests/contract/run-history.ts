import type {
  Action,
  PHDocument,
  Reducer,
  Signal,
} from "../../../../document-model/index.js";
import type { DocumentDrivePHState } from "../../../types.js";
import { OPERATION_SCOPES, type History, type Step } from "./histories.js";

type DriveUnderTest = {
  readonly reducer: Reducer<DocumentDrivePHState>;
  readonly utils: {
    createDocument(): PHDocument<DocumentDrivePHState>;
  };
};

const BASE_REDUCER_VERSIONS = [1, 2, 3] as const;

const CREATION_ACTIONS = new Set(["CREATE_DOCUMENT", "UPGRADE_DOCUMENT"]);

function actionOf({ scope, ...step }: Step, index: number): Action {
  return {
    id: `action-${index}`,
    timestampUtcMs: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    scope: scope ?? OPERATION_SCOPES[step.type] ?? "global",
    ...step,
  };
}

function newDocument(
  { utils }: DriveUnderTest,
  baseReducer: number,
): PHDocument<DocumentDrivePHState> {
  const document = utils.createDocument();
  return {
    ...document,
    header: {
      ...document.header,
      protocolVersions: {
        ...document.header.protocolVersions,
        "base-reducer": baseReducer,
      },
    },
  };
}

export function runHistory(
  drive: DriveUnderTest,
  baseReducer: number,
  { steps }: History,
) {
  const signals: Signal[] = [];
  const thrown: string[] = [];
  let document = newDocument(drive, baseReducer);
  steps.forEach((step, index) => {
    try {
      document = drive.reducer(document, actionOf(step, index), (signal) => {
        signals.push(signal);
      });
    } catch (error) {
      thrown.push(
        `${step.type} throws ${String(error).replaceAll(document.header.id, "<id>")}`,
      );
    }
  });
  return { document, signals, thrown };
}

function describeResult({
  document,
  signals,
  thrown,
}: ReturnType<typeof runHistory>): string {
  const rows = ["global", "local", "document"].flatMap((scope) =>
    (document.operations[scope] ?? [])
      .filter(({ action }) => !CREATION_ACTIONS.has(action.type))
      .map(({ action, index, skip, hash, error }) =>
        [
          `${scope} ${index} skip ${skip} ${action.type}`,
          hash,
          ...(error === undefined ? [] : [`error ${JSON.stringify(error)}`]),
        ].join(" "),
      ),
  );
  return [
    ...rows,
    ...thrown,
    `state.global ${JSON.stringify(document.state.global)}`,
    `state.local ${JSON.stringify(document.state.local)}`,
    // Drives started at version 0 when the goldens were recorded.
    `state.document ${JSON.stringify({ ...document.state.document, version: undefined })}`,
    ...signals.map((signal) => `signal ${JSON.stringify(signal)}`),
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
