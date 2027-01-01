import type {
  IndexHandle,
  IndexSelectorLimits,
  IndexSelectorProgram,
  ModelIndexSelector,
} from "@powerhousedao/shared/definition";

export interface SelectorRequest {
  readonly selector: ModelIndexSelector;
  readonly handle: IndexHandle;
  readonly program: IndexSelectorProgram;
  readonly limits: IndexSelectorLimits;
  readonly encoded: string;
}

export type SelectorReply =
  | { readonly ready: true }
  | { readonly ok: true; readonly value: unknown }
  | {
      readonly ok: false;
      readonly issue:
        | "LIMIT"
        | "INPUT"
        | "REVISION"
        | "CAPABILITY"
        | "SELECTOR";
    };

export function isSelectorReply(value: unknown): value is SelectorReply {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const count = Object.keys(value).length;
  if ("ready" in value) return value.ready === true && count === 1;
  if (!("ok" in value) || count !== 2) return false;
  if (value.ok === true) return "value" in value;
  if (value.ok !== false || !("issue" in value)) return false;
  return (
    value.issue === "LIMIT" ||
    value.issue === "INPUT" ||
    value.issue === "REVISION" ||
    value.issue === "CAPABILITY" ||
    value.issue === "SELECTOR"
  );
}
