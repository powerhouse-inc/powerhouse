import { print } from "graphql";
import { createClient } from "graphql-ws/client";
import {
  DocumentChangesDocument,
  JobChangesDocument,
  type DocumentChangesSubscription,
  type JobChangesSubscription,
} from "../graphql/gen/schema.js";
import {
  bearerTargetOf,
  retriesWithoutAudience,
  warnIfBearerIgnoresTarget,
  type BearerTarget,
  type BearerTokenProvider,
} from "./auth.js";

/** The `documentChanges` payload, exactly as the Switchboard sends it. */
export type DocumentChangesEventPayload =
  DocumentChangesSubscription["documentChanges"];

/** The connection payload sent with the `ConnectionInit` message. */
export type ConnectionParams = Record<string, string>;

export type DocumentChangesSubscriptionOptions = {
  /** The websocket endpoint, e.g. `ws://localhost:4001/graphql/subscriptions`. */
  wsUrl: string;

  /**
   * Resolves the `ConnectionInit` payload. Called again on every reconnect, so
   * a token that expired while the socket was down is refreshed on the way back
   * up.
   */
  connectionParams?: () => Promise<ConnectionParams>;

  /** Whether an auth refusal is retried once ({@link AuthConnection}). */
  retriesWithoutAudience?: (close: unknown) => boolean;

  /** Called once per server event. */
  onEvent: (event: DocumentChangesEventPayload) => void;

  /**
   * Called when the socket gives up: the retries built into `graphql-ws` are
   * exhausted, or the server rejected the subscription. Realtime is an
   * enhancement, so callers are expected to log and carry on.
   */
  onError: (error: unknown) => void;
};

/**
 * The 4403 close reasons a Switchboard refuses a handshake with.
 *
 * Mirrors `WS_AUTH_CLOSE_REASONS` in `@powerhousedao/reactor-api`
 * (`src/graphql/gateway/types.ts`). This package does not depend on that one,
 * so the strings are duplicated and are a wire contract: change them on both
 * sides or not at all.
 */
const authCloseReasons: readonly string[] = [
  "authentication-required",
  // A pre-F3g host's answer to any bearer it refuses.
  "bearer-rejected",
  // An F3g host's, to a bearer refused for anything but the host it names.
  "bearer-refused",
  "audience-mismatch",
  "audience-missing",
];

/** graphql-ws's own `isLikeCloseEvent`, which it does not export. */
function isLikeCloseEvent(
  value: unknown,
): value is { code: number; reason: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    "reason" in value
  );
}

/**
 * Whether a socket failure is the Switchboard refusing the credentials sent.
 *
 * Keyed on the close reason, not the code: both refusals close 4403, because
 * `connectionParams` is resolved per connect and a reconnect carrying a fresh
 * token genuinely succeeds. What the reason adds is that *this* attempt cannot
 * be fixed by repeating it.
 */
export function isAuthRefusalClose(error: unknown): boolean {
  return isLikeCloseEvent(error) && authCloseReasons.includes(error.reason);
}

/**
 * Opens one `documentChanges` subscription and feeds every event to `onEvent`.
 *
 * The subscription is a firehose: no `search` argument, so the server sends
 * every change the connection is allowed to see and the caller filters. This is
 * the only module that knows about `graphql-ws`.
 *
 * Returns the stop function, which cancels the subscription and closes the
 * socket. It is safe to call more than once.
 */
export function startDocumentChangesSubscription(
  options: DocumentChangesSubscriptionOptions,
): () => void {
  const client = createClient({
    url: options.wsUrl,
    connectionParams: options.connectionParams,
    // An auth refusal is not a transient fault: only a credential change clears
    // it, so decline instead of burning the five default attempts and then
    // reporting the same failure a half-minute later. Everything else - a
    // network drop, a 1006, a server restart - keeps graphql-ws's own default,
    // which retries close events and gives up on anything else. A pre-F3g
    // host's refusal of a bearer that named it is retried once without aud.
    shouldRetry: shouldRetryWith(options.retriesWithoutAudience),
  });

  const unsubscribe = client.subscribe<DocumentChangesSubscription>(
    {
      operationName: "DocumentChanges",
      query: print(DocumentChangesDocument),
    },
    {
      next: (result) => {
        const event = result.data?.documentChanges;
        if (event) {
          options.onEvent(event);
        }
      },
      error: (error) => options.onError(error),
      // The server never completes this subscription of its own accord; a
      // completion means the socket was closed, which needs no handling.
      complete: () => undefined,
    },
  );

  let stopped = false;
  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    unsubscribe();
    void client.dispose();
  };
}

/** The `jobChanges` payload, exactly as the Switchboard sends it. */
export type JobChangesEventPayload = JobChangesSubscription["jobChanges"];

/**
 * One socket carrying `jobChanges` subscriptions, one per watched job. The
 * socket opens on the first watch and closes when nothing is watched.
 */
export interface IJobChangesSocket {
  /**
   * Watches one job. `onEvent` is called per status change the Switchboard
   * reports; `onError` once if the subscription fails. Returns the stop
   * function, safe to call more than once.
   */
  watch(
    jobId: string,
    onEvent: (event: JobChangesEventPayload) => void,
    onError: (error: unknown) => void,
  ): () => void;
  /** Closes the socket; a later watch opens a new one. */
  dispose(): void;
}

export type JobChangesSocketOptions = {
  /** The websocket endpoint, e.g. `ws://localhost:4001/graphql/subscriptions`. */
  wsUrl: string;
  /** Resolves the `ConnectionInit` payload, per connect. */
  connectionParams?: () => Promise<ConnectionParams>;
  /** Whether an auth refusal is retried once ({@link AuthConnection}). */
  retriesWithoutAudience?: (close: unknown) => boolean;
};

/**
 * Opens the socket write handles wait on. `graphql-ws` multiplexes every
 * watched job over it and closes it once the last watch stops.
 */
export function createJobChangesSocket(
  options: JobChangesSocketOptions,
): IJobChangesSocket {
  let client: ReturnType<typeof createClient> | undefined;
  const clientOf = () =>
    (client ??= createClient({
      url: options.wsUrl,
      connectionParams: options.connectionParams,
      shouldRetry: shouldRetryWith(options.retriesWithoutAudience),
    }));
  return {
    watch(jobId, onEvent, onError) {
      const unsubscribe = clientOf().subscribe<JobChangesSubscription>(
        {
          operationName: "JobChanges",
          query: print(JobChangesDocument),
          variables: { jobId },
        },
        {
          next: (result) => {
            const event = result.data?.jobChanges;
            if (event) {
              onEvent(event);
            }
          },
          error: (error) => onError(error),
          complete: () => undefined,
        },
      );
      let stopped = false;
      return () => {
        if (stopped) {
          return;
        }
        stopped = true;
        unsubscribe();
      };
    },
    dispose() {
      const current = client;
      client = undefined;
      void current?.dispose();
    },
  };
}

/**
 * Derives the websocket endpoint from the GraphQL http endpoint.
 *
 * `http://host/graphql` becomes `ws://host/graphql/subscriptions`, which is
 * where the Switchboard mounts its websocket server (`packages/reactor-api`
 * `startServer`). A URL that already speaks `ws`/`wss` only gets the path.
 */
export function subscriptionsUrlFromGraphqlUrl(url: string): string {
  const trimmed = url.replace(/\/+$/, "");
  const wsUrl = trimmed.startsWith("https://")
    ? `wss://${trimmed.slice("https://".length)}`
    : trimmed.startsWith("http://")
      ? `ws://${trimmed.slice("http://".length)}`
      : trimmed;
  return `${wsUrl}/subscriptions`;
}

/**
 * Turns a bearer token provider into `connectionParams`, its bearer naming
 * the host at `wsUrl` (F3g).
 *
 * The header key is the lowercase `authorization` the Switchboard's websocket
 * context factory reads. Without a token the payload is empty: an open
 * Switchboard serves anonymous subscribers.
 */
export function makeAuthConnectionParams(
  tokenProvider: BearerTokenProvider,
  wsUrl?: string,
): () => Promise<ConnectionParams> {
  return makeAuthConnection(tokenProvider, wsUrl).connectionParams;
}

/** `connectionParams`, and whether a refusal of them is retried. */
export type AuthConnection = {
  connectionParams: () => Promise<ConnectionParams>;
  /**
   * Whether a close is a pre-F3g host refusing a bearer that named it
   * (`bearer-rejected`, which such a host closes with for any `aud`): the
   * socket connects once more, with a bearer that names no host.
   */
  retriesWithoutAudience: (close: unknown) => boolean;
};

export function makeAuthConnection(
  tokenProvider: BearerTokenProvider,
  wsUrl?: string,
): AuthConnection {
  let sent: BearerTarget | undefined;
  return {
    async connectionParams(): Promise<ConnectionParams> {
      const target = bearerTargetOf(wsUrl);
      const token = await tokenProvider(target);
      // As the HTTP client does: a provider used only for subscriptions
      // that ignores its target is named once too.
      warnIfBearerIgnoresTarget(target, token);
      sent = token ? target : undefined;
      if (!token) {
        return {};
      }
      return { authorization: `Bearer ${token}` };
    },
    retriesWithoutAudience: (close) =>
      isLikeCloseEvent(close) &&
      close.reason === "bearer-rejected" &&
      retriesWithoutAudience(sent, { status: 401 }),
  };
}

/** graphql-ws's `shouldRetry`: transient closes, and the one audience retry. */
function shouldRetryWith(
  retriesWithoutAudience: ((close: unknown) => boolean) | undefined,
): (errOrCloseEvent: unknown) => boolean {
  return (errOrCloseEvent) =>
    isLikeCloseEvent(errOrCloseEvent) &&
    (!isAuthRefusalClose(errOrCloseEvent) ||
      retriesWithoutAudience?.(errOrCloseEvent) === true);
}
