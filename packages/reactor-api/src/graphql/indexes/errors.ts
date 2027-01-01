import {
  IndexQueryError,
  indexFailure,
  isIndexErrorCode,
  type IndexErrorCode,
} from "document-model";
import { GraphQLError } from "graphql";

export type QueryIssue = {
  message: string;
  path?: readonly (string | number)[];
  extensions?: Readonly<Record<string, unknown>>;
};

export function graphIndexError(error: unknown, fallback?: IndexErrorCode) {
  const { message, code, repair, retryable } = indexFailure(error, fallback);
  return new GraphQLError(message, { extensions: { code, repair, retryable } });
}

export function checkedIssue(issue: QueryIssue): QueryIssue {
  const code = issue.extensions?.code;
  if (!isIndexErrorCode(code)) return { message: issue.message };
  const { message, extensions } = graphIndexError(
    new IndexQueryError(code, issue.extensions?.repair === "checkOutcome"),
  );
  return {
    message,
    extensions,
    ...(Array.isArray(issue.path) &&
      issue.path.length > 0 &&
      issue.path.every(
        (segment) =>
          typeof segment === "string" || Number.isSafeInteger(segment),
      ) && { path: issue.path }),
  };
}

export class SubgraphQueryError extends Error {
  readonly errors: readonly QueryIssue[];
  readonly code?: IndexErrorCode;

  constructor(errors: readonly QueryIssue[]) {
    const checked = errors.map(checkedIssue);
    super(checked.map((error) => error.message).join("; "));
    this.errors = checked;
    const code = checked[0]?.extensions?.code;
    if (isIndexErrorCode(code)) this.code = code;
  }
}
