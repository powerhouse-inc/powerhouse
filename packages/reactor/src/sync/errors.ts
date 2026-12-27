import type { ChannelErrorSource, SyncOperationErrorType } from "./types.js";

export type GraphQLRequestErrorCategory =
  | "network"
  | "http"
  | "parse"
  | "graphql"
  | "missing-data"
  | "timeout";

export class GraphQLRequestError extends Error {
  readonly statusCode: number | undefined;
  readonly category: GraphQLRequestErrorCategory;
  /**
   * One entry per error the response carried, in order, holding its
   * `extensions.code` - undefined where it declared none. Kept per error rather
   * than as a set, because a response that mixes a classified error with an
   * unclassified one must not be read as if only the classified one arrived.
   */
  readonly codes: readonly (string | undefined)[];
  /** The request went out without a token although the caller can have one. */
  readonly unsigned: boolean;

  constructor(
    message: string,
    category: GraphQLRequestErrorCategory,
    statusCode?: number,
    codes: readonly (string | undefined)[] = [],
    unsigned = false,
  ) {
    super(message);
    this.name = "GraphQLRequestError";
    this.category = category;
    this.statusCode = statusCode;
    this.codes = codes;
    this.unsigned = unsigned;
  }
}

/**
 * Extension codes a remote uses to say a failure is worth polling through.
 *
 * Shared with reactor-api so the server throws what this check reads and the two
 * cannot drift. A `graphql` category error is otherwise permanent: it stops the
 * poll timer, and nothing restarts it, so a code that lands here is the
 * difference between a channel that recovers and one that is dead for the
 * process lifetime.
 */
export const RECOVERABLE_GRAPHQL_ERROR_CODES = {
  /**
   * A stored operation cannot be represented in the schema - an action with no
   * id, say. The document holding it needs repairing, but the channel serves
   * every other document, and a peer that stopped polling would stop receiving
   * those too.
   */
  malformedStoredOperation: "MALFORMED_STORED_OPERATION",
  /**
   * The poll's marker refusals could not be recorded, so nothing was served.
   * The client keeps them pending and reports them on its next poll.
   */
  refusalNotRecorded: "REFUSAL_NOT_RECORDED",
} as const;

const RECOVERABLE_CODES: ReadonlySet<string> = new Set(
  Object.values(RECOVERABLE_GRAPHQL_ERROR_CODES),
);

/**
 * True when every error the response carried named a recoverable code.
 *
 * Unanimity is the requirement: one unclassified error alongside a recoverable
 * one means something else also went wrong, and polling through that would be
 * guessing.
 */
export function isRecoverableGraphQLError(error: GraphQLRequestError): boolean {
  return (
    error.codes.length > 0 &&
    error.codes.every(
      (code) => code !== undefined && RECOVERABLE_CODES.has(code),
    )
  );
}

/** Auth-rejection message fragments the switchboard emits. Shared with
 * reactor-api so server throws and this client check can't drift. */
export const DRIVE_AUTH_ERROR_MESSAGES = {
  forbidden: "Forbidden: insufficient permissions",
  authenticationRequired: "Forbidden: authentication required",
} as const;

/**
 * A non-GraphQL HTTP failure against a drive endpoint.
 *
 * Drive discovery (`GET <base>/d/:drive`) is REST, not GraphQL, so its
 * failures cannot be a `GraphQLRequestError` without the name lying about
 * what was called. It carries the status for the same reason that one does:
 * `isDriveAuthError` is what decides whether a failure prompts a login, and a
 * bare `Error` tells it nothing.
 */
export class DriveRequestError extends Error {
  readonly statusCode: number | undefined;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "DriveRequestError";
    this.statusCode = statusCode;
  }
}

/** True when the remote rejected the caller as unauthenticated/unauthorized:
 * an HTTP 401/403, or a Forbidden/Unauthorized GraphQL error.
 *
 * 403 and 401 only — NOT 404. The drive info endpoint answers a drive the
 * caller may not read with the same 404 it gives a drive that does not exist,
 * so that an unauthorized caller cannot enumerate drives by probing slugs.
 * That is deliberate, and it costs exactly this: a protected drive is
 * indistinguishable from a typo, and prompting for a login on every 404 would
 * fire on every mistyped URL. See the `WWW-Authenticate` note on the endpoint
 * for the signal that would let a client tell the two apart. */
export function isDriveAuthError(error: unknown): boolean {
  if (error instanceof DriveRequestError) {
    return error.statusCode === 401 || error.statusCode === 403;
  }
  if (!(error instanceof GraphQLRequestError)) {
    return false;
  }
  if (error.category === "http") {
    return error.statusCode === 401 || error.statusCode === 403;
  }
  if (error.category === "graphql") {
    return Object.values(DRIVE_AUTH_ERROR_MESSAGES).some((m) =>
      error.message.includes(m),
    );
  }
  return false;
}

/**
 * True when the remote refused the caller for not knowing who they are, rather
 * than for what they may do: a 401, a login demand, or any refusal of a request
 * sent while signed out. The same request can pass with a fresh token or after
 * a sign-in.
 */
export function isUnidentifiedCallerError(error: unknown): boolean {
  if (!(error instanceof GraphQLRequestError) || !isDriveAuthError(error)) {
    return false;
  }
  return (
    error.unsigned ||
    error.statusCode === 401 ||
    error.message.includes(DRIVE_AUTH_ERROR_MESSAGES.authenticationRequired)
  );
}

/**
 * A drive that was deleted in this reactor before. Connecting it to its remote
 * again would send that deletion, and the remote would delete the drive too.
 */
export class DriveRemovedHereError extends Error {
  constructor(readonly driveId: string) {
    super(`Drive ${driveId} was removed here and cannot be added again`);
    this.name = "DriveRemovedHereError";
  }
}

/** By name, and by message where only that crossed from a worker. */
export function isDriveRemovedHereError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "DriveRemovedHereError" ||
      error.message.includes("was removed here and cannot be added again"))
  );
}

/** A repair lever declined a request it cannot carry out safely. */
export class SyncRepairRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncRepairRefusedError";
  }
}

/** A dead-letter page cursor that is not a row offset. */
export class InvalidDeadLetterCursorError extends Error {
  constructor(readonly cursor: string) {
    super(`Invalid dead-letter cursor: ${JSON.stringify(cursor)}`);
    this.name = "InvalidDeadLetterCursorError";
  }
}

export class PollingChannelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PollingChannelError";
  }
}

export class ChannelError extends Error {
  source: ChannelErrorSource;
  error: Error;
  /**
   * The classification when something other than the error carries it. Absent
   * means derive it from `error.name`; a dead letter mirrored from a peer sets it,
   * because only the message crosses the wire.
   */
  readonly errorType?: SyncOperationErrorType;

  constructor(
    source: ChannelErrorSource,
    error: Error,
    errorType?: SyncOperationErrorType,
  ) {
    super(`ChannelError[${source}]: ${error.message}`);
    this.name = "ChannelError";
    this.source = source;
    this.error = error;
    this.errorType = errorType;
  }
}
