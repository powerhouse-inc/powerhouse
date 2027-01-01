import {
  DocumentChangeType,
  type DocumentChangeEvent,
} from "@powerhousedao/reactor";
import { IndexQueryError, logger } from "document-model";
import { complete, handle, options, token } from "./model-index-fixture.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentChangeType as GqlDocumentChangeType } from "../../src/graphql/gen/schema.js";
import { GraphQLReactorClient } from "../../src/graphql-client/graphql-reactor-client.js";
import {
  isAuthRefusalClose,
  makeAuthConnection,
  makeAuthConnectionParams,
  startDocumentChangesSubscription,
  subscriptionsUrlFromGraphqlUrl,
  type DocumentChangesEventPayload,
} from "../../src/graphql-client/subscriptions.js";
import type { BearerTarget } from "../../src/graphql-client/auth.js";
import { bearerAudiences } from "@renown/sdk/bearer-audience";

/**
 * A stand-in for the `graphql-ws` client, recording every socket the code under
 * test opens so a case can drive it: push an event through a sink, fail it, or
 * assert it was closed again.
 */
const ws = vi.hoisted(() => {
  type Sink = {
    next: (value: unknown) => void;
    error: (error: unknown) => void;
    complete: () => void;
  };
  type Payload = {
    query: string;
    operationName?: string | null;
    variables?: unknown;
  };
  type Subscription = { payload: Payload; sink: Sink; unsubscribed: boolean };
  type Options = {
    url: string;
    connectionParams?: () => Promise<Record<string, string>>;
    shouldRetry?: (errOrCloseEvent: unknown) => boolean;
  };
  type Socket = {
    options: Options;
    subscriptions: Subscription[];
    disposed: boolean;
  };

  const sockets: Socket[] = [];

  function createClient(options: Options) {
    const socket: Socket = { options, subscriptions: [], disposed: false };
    sockets.push(socket);
    return {
      subscribe(payload: Payload, sink: Sink) {
        const subscription: Subscription = {
          payload,
          sink,
          unsubscribed: false,
        };
        socket.subscriptions.push(subscription);
        return () => {
          subscription.unsubscribed = true;
        };
      },
      dispose() {
        socket.disposed = true;
      },
      on: () => () => undefined,
      terminate: () => undefined,
    };
  }

  return {
    sockets,
    createClient,
    reset() {
      sockets.length = 0;
    },
    only() {
      expect(sockets).toHaveLength(1);
      return sockets[0];
    },
  };
});

vi.mock("graphql-ws/client", () => ({ createClient: ws.createClient }));

const url = "http://localhost:4001/graphql";
const wsUrl = "ws://localhost:4001/graphql/subscriptions";

function documentFields(id: string, name = "My Doc") {
  return {
    id,
    slug: `${id}-slug`,
    name,
    documentType: "powerhouse/test",
    state: { global: { name }, local: {} },
    createdAtUtcIso: "2026-01-01T00:00:00.000Z",
    lastModifiedAtUtcIso: "2026-01-02T00:00:00.000Z",
    revisionsList: [{ scope: "global", revision: 3 }],
  };
}

function updatedPayload(id: string): DocumentChangesEventPayload {
  return {
    type: GqlDocumentChangeType.Updated,
    documents: [documentFields(id)],
    context: null,
  };
}

function deletedPayload(id: string): DocumentChangesEventPayload {
  return {
    type: GqlDocumentChangeType.Deleted,
    documents: [],
    context: { parentId: null, childId: id },
  };
}

/** Pushes a server event down the only open socket. */
function pushEvent(payload: DocumentChangesEventPayload): void {
  ws.only().subscriptions[0].sink.next({
    data: { documentChanges: payload },
  });
}

/**
 * The close event graphql-ws forwards, built the way the browser builds it.
 *
 * `shouldRetry` and `sink.error` both receive this object, so a hand-rolled
 * literal would not prove the client reads what it will actually be handed.
 */
function closeEvent(code: number, reason: string): CloseEvent {
  return new CloseEvent("close", { code, reason, wasClean: false });
}

/** The reasons `reactor-api` closes an auth refusal 4403 with. */
const authenticationRequired = "authentication-required";
const bearerRejected = "bearer-rejected";

beforeEach(() => {
  ws.reset();
  window.ph = {};
});

afterEach(() => {
  ws.reset();
  window.ph = {};
  vi.restoreAllMocks();
});

describe("subscriptionsUrlFromGraphqlUrl", () => {
  it("turns an http endpoint into the ws subscriptions endpoint", () => {
    expect(subscriptionsUrlFromGraphqlUrl(url)).toBe(wsUrl);
  });

  it("turns an https endpoint into a wss endpoint", () => {
    expect(subscriptionsUrlFromGraphqlUrl("https://switchboard/graphql")).toBe(
      "wss://switchboard/graphql/subscriptions",
    );
  });

  it("ignores a trailing slash", () => {
    expect(subscriptionsUrlFromGraphqlUrl(`${url}/`)).toBe(wsUrl);
  });

  it("leaves a ws endpoint on its own scheme", () => {
    expect(subscriptionsUrlFromGraphqlUrl("wss://switchboard/graphql")).toBe(
      "wss://switchboard/graphql/subscriptions",
    );
  });
});

describe("makeAuthConnectionParams", () => {
  it("sends the token as a lowercase authorization header", async () => {
    const params = makeAuthConnectionParams(() => Promise.resolve("the-token"));

    await expect(params()).resolves.toEqual({
      authorization: "Bearer the-token",
    });
  });

  it("sends nothing when there is no token", async () => {
    const params = makeAuthConnectionParams(() => Promise.resolve(undefined));

    await expect(params()).resolves.toEqual({});
  });

  it("resolves the token on every connect, never caching it", async () => {
    const tokens = ["first", "second"];
    const params = makeAuthConnectionParams(() =>
      Promise.resolve(tokens.shift()),
    );

    await expect(params()).resolves.toEqual({ authorization: "Bearer first" });
    await expect(params()).resolves.toEqual({ authorization: "Bearer second" });
  });
});

describe("makeAuthConnection (F3g)", () => {
  const socketUrl = "ws://sb.f3g.test:4001/graphql/subscriptions";
  afterEach(() => bearerAudiences.clear());

  it("asks for a bearer naming the socket's host", async () => {
    const provider = vi.fn((target?: BearerTarget) =>
      Promise.resolve(target?.aud ? "named" : "unnamed"),
    );
    const auth = makeAuthConnection(provider, socketUrl);
    await expect(auth.connectionParams()).resolves.toEqual({
      authorization: "Bearer named",
    });
    expect(provider).toHaveBeenCalledWith({
      url: socketUrl,
      aud: "sb.f3g.test:4001",
    });
  });

  it("connects once more without aud to a pre-F3g host, never on audience-mismatch", async () => {
    const auth = makeAuthConnection(
      (target) => Promise.resolve(target?.aud ? "named" : "unnamed"),
      socketUrl,
    );
    await auth.connectionParams();
    expect(
      auth.retriesWithoutAudience({ code: 4403, reason: "audience-mismatch" }),
    ).toBe(false);
    expect(
      isAuthRefusalClose({ code: 4403, reason: "audience-mismatch" }),
    ).toBe(true);
    // A pre-F3g host closes `bearer-rejected` for any aud.
    expect(
      auth.retriesWithoutAudience({ code: 4403, reason: "bearer-rejected" }),
    ).toBe(true);
    await expect(auth.connectionParams()).resolves.toEqual({
      authorization: "Bearer unnamed",
    });
    // Refused again without aud: the host's own answer.
    expect(
      auth.retriesWithoutAudience({ code: 4403, reason: "bearer-rejected" }),
    ).toBe(false);
  });

  it("takes an F3g host's refusal of a bad bearer or credential for what it is: no retry without aud", async () => {
    const auth = makeAuthConnection(
      (target) => Promise.resolve(target?.aud ? "named" : "unnamed"),
      socketUrl,
    );
    await auth.connectionParams();
    const refused = { code: 4403, reason: "bearer-refused" };
    expect(isAuthRefusalClose(refused)).toBe(true);
    expect(auth.retriesWithoutAudience(refused)).toBe(false);
    // The host is not taken for a pre-F3g one: its next bearer names it.
    await expect(auth.connectionParams()).resolves.toEqual({
      authorization: "Bearer named",
    });
  });

  it("warns once about a provider that ignores its target, as the HTTP client does", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const part = (value: unknown) =>
        btoa(JSON.stringify(value))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      // A 6.4 bearer (marked) that names no host, whatever it was asked.
      const unnamed = `${part({ alg: "ES256" })}.${part({ phAud: 1 })}.sig`;
      const auth = makeAuthConnection(
        () => Promise.resolve(unnamed),
        socketUrl,
      );
      await auth.connectionParams();
      await auth.connectionParams();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain(
        `names no host (no aud) for ${socketUrl}`,
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe("startDocumentChangesSubscription", () => {
  it("opens one socket on the given endpoint", () => {
    startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });

    expect(ws.only().options.url).toBe(wsUrl);
  });

  it("subscribes to the whole firehose", () => {
    startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });

    const { payload } = ws.only().subscriptions[0];
    expect(payload.operationName).toBe("DocumentChanges");
    expect(payload.query).toContain("subscription DocumentChanges");
    // No `search` argument: the server sends everything and the client filters.
    expect(payload.query).toContain("documentChanges(search: $search");
    expect(payload.query).toContain("fragment PHDocumentFields");
  });

  it("reports every event that carries data", () => {
    const onEvent = vi.fn();
    startDocumentChangesSubscription({ wsUrl, onEvent, onError: vi.fn() });

    const payload = updatedPayload("doc-1");
    ws.only().subscriptions[0].sink.next({
      data: { documentChanges: payload },
    });

    expect(onEvent).toHaveBeenCalledExactlyOnceWith(payload);
  });

  it("ignores a result with no data", () => {
    const onEvent = vi.fn();
    startDocumentChangesSubscription({ wsUrl, onEvent, onError: vi.fn() });

    ws.only().subscriptions[0].sink.next({
      errors: [{ message: "no" }],
      data: null,
    });

    expect(onEvent).not.toHaveBeenCalled();
  });

  it("reports a failed socket", () => {
    const onError = vi.fn();
    startDocumentChangesSubscription({ wsUrl, onEvent: vi.fn(), onError });

    const failure = new Error("connection refused");
    ws.only().subscriptions[0].sink.error(failure);

    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it("declines to retry a close the server refused credentials with", () => {
    startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });
    const { shouldRetry } = ws.only().options;

    // No number of retries changes a refusal; only a credential change does.
    expect(shouldRetry?.(closeEvent(4403, authenticationRequired))).toBe(false);
    expect(shouldRetry?.(closeEvent(4403, bearerRejected))).toBe(false);
  });

  it("retries an ordinary close, as graphql-ws does by default", () => {
    startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });
    const { shouldRetry } = ws.only().options;

    // Abnormal closure, a server restart, and a 4403 from a server that sends
    // no reason of its own: all transient, all still worth five attempts.
    expect(shouldRetry?.(closeEvent(1006, ""))).toBe(true);
    expect(shouldRetry?.(closeEvent(1012, "Service Restart"))).toBe(true);
    expect(shouldRetry?.(closeEvent(4403, "Forbidden"))).toBe(true);
  });

  it("gives up on a connection problem that is not a close event", () => {
    startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });
    const { shouldRetry } = ws.only().options;

    // graphql-ws's default is `isLikeCloseEvent`, and this must not widen it.
    expect(shouldRetry?.(new Error("boom"))).toBe(false);
    expect(shouldRetry?.(undefined)).toBe(false);
  });

  it("unsubscribes and closes the socket when stopped", () => {
    const stop = startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });

    stop();

    expect(ws.only().subscriptions[0].unsubscribed).toBe(true);
    expect(ws.only().disposed).toBe(true);
  });

  it("survives being stopped twice", () => {
    const stop = startDocumentChangesSubscription({
      wsUrl,
      onEvent: vi.fn(),
      onError: vi.fn(),
    });

    stop();

    expect(() => stop()).not.toThrow();
  });
});

describe("GraphQLReactorClient realtime", () => {
  it("opens no socket before the first subscriber", () => {
    new GraphQLReactorClient({ url });

    expect(ws.sockets).toHaveLength(0);
  });

  it("opens the derived endpoint on the first subscriber", () => {
    const client = new GraphQLReactorClient({ url });

    client.subscribe({}, vi.fn());

    expect(ws.only().options.url).toBe(wsUrl);
  });

  it("opens one socket however many subscribers there are", () => {
    const client = new GraphQLReactorClient({ url });

    client.subscribe({}, vi.fn());
    client.subscribe({ ids: ["doc-1"] }, vi.fn());

    expect(ws.sockets).toHaveLength(1);
  });

  it("prefers an explicit subscriptions endpoint", () => {
    const client = new GraphQLReactorClient({
      url,
      subscriptionsUrl: "wss://elsewhere/subscriptions",
    });

    client.subscribe({}, vi.fn());

    expect(ws.only().options.url).toBe("wss://elsewhere/subscriptions");
  });

  it("opens no socket at all when realtime is off", () => {
    const client = new GraphQLReactorClient({ url, realtime: false });

    client.subscribe({}, vi.fn());

    expect(ws.sockets).toHaveLength(0);
  });

  it("authenticates the connection with the client's token provider", async () => {
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("socket-token"),
    });
    client.subscribe({}, vi.fn());

    const params = ws.only().options.connectionParams;

    await expect(params?.()).resolves.toEqual({
      authorization: "Bearer socket-token",
    });
  });

  it("delivers a server update as an Updated event", () => {
    const client = new GraphQLReactorClient({ url });
    const callback = vi.fn<(event: DocumentChangeEvent) => void>();
    client.subscribe({}, callback);

    pushEvent(updatedPayload("doc-1"));

    expect(callback).toHaveBeenCalledTimes(1);
    const event = callback.mock.calls[0][0];
    expect(event.type).toBe(DocumentChangeType.Updated);
    expect(event.documents).toHaveLength(1);
    expect(event.documents[0].header.id).toBe("doc-1");
    expect(event.documents[0].state).toEqual({
      global: { name: "My Doc" },
      local: {},
    });
  });

  it("delivers a server delete with the deleted id on the context", () => {
    const client = new GraphQLReactorClient({ url });
    const callback = vi.fn<(event: DocumentChangeEvent) => void>();
    client.subscribe({}, callback);

    pushEvent(deletedPayload("doc-1"));

    expect(callback).toHaveBeenCalledTimes(1);
    const event = callback.mock.calls[0][0];
    expect(event.type).toBe(DocumentChangeType.Deleted);
    expect(event.documents).toEqual([]);
    expect(event.context).toEqual({ parentId: undefined, childId: "doc-1" });
  });

  it("filters server events per subscriber, like its own emissions", () => {
    const client = new GraphQLReactorClient({ url });
    const wanted = vi.fn();
    const unwanted = vi.fn();
    client.subscribe({ ids: ["doc-1"] }, wanted);
    client.subscribe({ ids: ["doc-2"] }, unwanted);

    pushEvent(updatedPayload("doc-1"));

    expect(wanted).toHaveBeenCalledTimes(1);
    expect(unwanted).not.toHaveBeenCalled();
  });

  it("warns once per client, however many sockets fail", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());

    expect(() =>
      ws.sockets[0].subscriptions[0].sink.error(
        new Error("connection refused"),
      ),
    ).not.toThrow();
    client.subscribe({}, vi.fn());
    ws.sockets[1].subscriptions[0].sink.error(new Error("refused again"));

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("closes a failed socket so a later subscriber can try again", () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());
    const failed = ws.sockets[0];

    failed.subscriptions[0].sink.error(new Error("connection refused"));

    expect(failed.subscriptions[0].unsubscribed).toBe(true);
    expect(failed.disposed).toBe(true);

    // A user who signs in after an anonymous connection was refused, or any
    // component that subscribes later, gets a second attempt.
    const callback = vi.fn<(event: DocumentChangeEvent) => void>();
    client.subscribe({}, callback);

    expect(ws.sockets).toHaveLength(2);
    ws.sockets[1].subscriptions[0].sink.next({
      data: { documentChanges: updatedPayload("doc-1") },
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("ignores a failure reported by a socket it already replaced", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());
    const failed = ws.sockets[0];
    failed.subscriptions[0].sink.error(new Error("connection refused"));
    client.subscribe({}, vi.fn());

    failed.subscriptions[0].sink.error(new Error("late report"));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(ws.sockets).toHaveLength(2);
    expect(ws.sockets[1].disposed).toBe(false);
  });

  it("reopens a credential-refused socket when the credentials change", () => {
    // The discriminator. graphql-ws declines to retry a refusal, so realtime
    // is dead the moment the server refuses it - and nothing calls
    // `startRealtime` again until some unrelated component subscribes. Signing
    // in would otherwise leave the feed off for the life of the page.
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    const callback = vi.fn<(event: DocumentChangeEvent) => void>();
    client.subscribe({}, callback);
    const refused = ws.only();

    refused.subscriptions[0].sink.error(
      closeEvent(4403, authenticationRequired),
    );
    expect(refused.disposed).toBe(true);

    client.notifyCredentialsChanged();

    expect(ws.sockets).toHaveLength(2);
    expect(ws.sockets[1].disposed).toBe(false);
    ws.sockets[1].subscriptions[0].sink.next({
      data: { documentChanges: updatedPayload("doc-1") },
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("reopens after a rejected bearer too, not only a missing one", () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());

    ws.only().subscriptions[0].sink.error(closeEvent(4403, bearerRejected));
    client.notifyCredentialsChanged();

    expect(ws.sockets).toHaveLength(2);
  });

  it("leaves a socket that died for any other reason alone", () => {
    // Regression guard: a network failure is not undone by a new token, and a
    // credential change must not turn into a reconnect loop over one.
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());

    ws.only().subscriptions[0].sink.error(new Error("connection refused"));
    client.notifyCredentialsChanged();

    expect(ws.sockets).toHaveLength(1);
    // The socket was still torn down, so a later subscriber still retries.
    client.subscribe({}, vi.fn());
    expect(ws.sockets).toHaveLength(2);
  });

  it("replaces a healthy socket so it stops carrying the old identity", async () => {
    // `connectionParams` are resolved when the socket opens, and signing out
    // closes nothing on its own. A live socket left alone kept delivering the
    // previous identity's document changes until it happened to drop.
    let token: string | undefined = "token-alice";
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve(token),
    });
    client.subscribe({}, vi.fn());
    expect(await ws.only().options.connectionParams?.()).toEqual({
      authorization: "Bearer token-alice",
    });

    token = undefined; // signed out
    client.notifyCredentialsChanged();

    expect(ws.sockets).toHaveLength(2);
    expect(ws.sockets[0].disposed).toBe(true);
    expect(ws.sockets[1].disposed).toBe(false);
    expect(await ws.sockets[1].options.connectionParams?.()).toEqual({});
  });

  it("closes a healthy socket on a credential change with nobody subscribed", () => {
    // The socket outlives its last subscriber, so signing out has to close it
    // even when there is nobody left to deliver a replacement to.
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("token-alice"),
    });
    const unsubscribe = client.subscribe({}, vi.fn());
    unsubscribe();

    client.notifyCredentialsChanged();

    expect(ws.only().disposed).toBe(true);
  });

  it("does not reopen a refused socket that was then disposed", () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());
    ws.only().subscriptions[0].sink.error(
      closeEvent(4403, authenticationRequired),
    );

    client.dispose();
    client.notifyCredentialsChanged();

    expect(ws.sockets).toHaveLength(1);
  });

  it("is safe to report a credential change with nobody subscribed", () => {
    const client = new GraphQLReactorClient({ url });

    expect(() => client.notifyCredentialsChanged()).not.toThrow();
    expect(ws.sockets).toHaveLength(0);
  });

  it("closes the socket when disposed", () => {
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());

    client.dispose();

    expect(ws.only().subscriptions[0].unsubscribed).toBe(true);
    expect(ws.only().disposed).toBe(true);
  });

  it("reopens the socket for a subscriber that arrives after a dispose", () => {
    // React remounts a tree by running an effect's cleanup - which disposes -
    // and then the effect again on the same client. StrictMode does it on every
    // mount. A terminal dispose would leave those pages without realtime.
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());
    client.dispose();

    const callback = vi.fn<(event: DocumentChangeEvent) => void>();
    client.subscribe({}, callback);

    expect(ws.sockets).toHaveLength(2);
    expect(ws.sockets[1].disposed).toBe(false);
    ws.sockets[1].subscriptions[0].sink.next({
      data: { documentChanges: updatedPayload("doc-1") },
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("ignores a failure reported by a socket it disposed", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = new GraphQLReactorClient({ url });
    client.subscribe({}, vi.fn());
    const disposedSocket = ws.only();
    client.dispose();

    disposedSocket.subscriptions[0].sink.error(new Error("closed"));

    expect(warn).not.toHaveBeenCalled();
    client.subscribe({}, vi.fn());
    expect(ws.sockets).toHaveLength(2);
  });

  it("is safe to dispose without ever having subscribed", () => {
    const client = new GraphQLReactorClient({ url });

    expect(() => client.dispose()).not.toThrow();
    expect(ws.sockets).toHaveLength(0);
  });
});

describe("isAuthRefusalClose", () => {
  it("recognises both reasons the Switchboard refuses with", () => {
    expect(isAuthRefusalClose(closeEvent(4403, authenticationRequired))).toBe(
      true,
    );
    expect(isAuthRefusalClose(closeEvent(4403, bearerRejected))).toBe(true);
  });

  it("does not claim an ordinary close or a plain error", () => {
    expect(isAuthRefusalClose(closeEvent(1006, ""))).toBe(false);
    expect(isAuthRefusalClose(closeEvent(4403, "Forbidden"))).toBe(false);
    expect(isAuthRefusalClose(new Error("connection refused"))).toBe(false);
    expect(isAuthRefusalClose(undefined)).toBe(false);
  });
});

describe("managed index subscriptions", () => {
  const baseline = {
    data: { subscribeIndex: { invalidated: false, page: complete } },
  };
  const changed = {
    data: { subscribeIndex: { invalidated: true, page: null } },
  };
  const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  function start() {
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("writer"),
    });
    const controller = new AbortController();
    const invalidate = vi.fn();
    const error = vi.fn();
    const pending = client.read.subscribeIndex(
      handle,
      { ...options, signal: controller.signal, consistencyToken: token },
      { invalidate, error },
    );
    const socket = ws.only();
    const request = socket.subscriptions[0];
    return {
      client,
      socket,
      pending,
      controller,
      invalidate,
      error,
      request,
      sink: request.sink,
    };
  }

  it("hands off the page before a racing one-shot invalidation and authenticates the live socket", async () => {
    const { pending, socket, request, sink, invalidate, error } = start();
    expect(socket.options.url).toBe(wsUrl);
    expect(socket.options).toMatchObject({ retryAttempts: 0 });
    expect(await socket.options.connectionParams!()).toEqual({
      authorization: "Bearer writer",
    });
    expect(request.payload).toMatchObject({
      operationName: "SubscribeIndex",
      variables: {
        request: { planDigest: "installed", consistencyToken: "writer-only" },
      },
    });
    expect(JSON.stringify(request.payload)).not.toMatch(
      /private|hidden-parent/,
    );
    sink.next(baseline);
    sink.next(changed);
    sink.next(changed);
    sink.complete();
    const registration = await pending;
    expect(registration.page.results).toEqual(complete.results);
    expect(invalidate).not.toHaveBeenCalled();
    await nextTask();
    expect(invalidate.mock.calls).toEqual([[]]);
    expect(error).not.toHaveBeenCalled();
    expect(request.unsubscribed && socket.disposed).toBe(true);
    registration.unsubscribe();
  });

  it.each(["unsubscribe", "abort", "dispose"])(
    "cancels pending callbacks on %s",
    async (how) => {
      const { client, controller, pending, socket, sink, invalidate, error } =
        start();
      sink.next(baseline);
      const registration = await pending;
      sink.next(changed);
      if (how === "abort") controller.abort();
      else if (how === "dispose") client.dispose();
      else registration.unsubscribe();
      await nextTask();
      expect(socket.disposed).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      registration.unsubscribe();
    },
  );

  it("stops without leaking a socket if the first page is canceled", async () => {
    const { controller, pending, socket, sink, invalidate, error } = start();
    controller.abort();
    sink.next(baseline);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(socket.disposed).toBe(true);
    expect(invalidate).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("rejects a malformed baseline instead of resolving to an empty subscription", async () => {
    const { pending, socket, sink } = start();
    sink.next({
      data: {
        subscribeIndex: {
          invalidated: false,
          page: { ...complete, partial: null },
        },
      },
    });
    await expect(pending).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(socket.disposed).toBe(true);
  });

  it("delivers only the terminal managed error on loss of access", async () => {
    const { pending, socket, sink, error, invalidate } = start();
    const denied = new IndexQueryError("INDEX_DENIED");
    sink.next(baseline);
    await pending;
    sink.next({
      data: changed.data,
      errors: [
        {
          message: "private",
          path: ["live"],
          extensions: { ...denied.toJSON(), raw: "secret" },
        },
      ],
    });
    sink.next(changed);
    await nextTask();
    expect(socket.disposed).toBe(true);
    expect(invalidate).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toMatchObject({
      code: "INDEX_DENIED",
      message: denied.message,
      path: ["live"],
    });
    const failure: unknown = error.mock.calls[0][0];
    if (!failure || typeof failure !== "object" || !("errors" in failure))
      throw new Error("Missing managed errors");
    expect(JSON.stringify(failure.errors)).not.toContain("secret");
  });

  it.each(["lost", "missing", "unsolicited"])(
    "requires a fresh registration after a %s response",
    async (reason) => {
      const { pending, socket, sink, error, invalidate } = start();
      sink.next(baseline);
      await pending;
      if (reason === "lost") sink.complete();
      else if (reason === "missing")
        sink.next({ data: { subscribeIndex: { invalidated: true } } });
      else sink.next(baseline);
      await nextTask();
      expect(socket.disposed).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toMatchObject({
        code: "INDEX_UNAVAILABLE",
        retryable: false,
      });
    },
  );

  it("refuses pinned snapshots before opening a socket", async () => {
    const client = new GraphQLReactorClient({ url });
    await expect(
      client.read.subscribeIndex(
        handle,
        { ...options, snapshot: true },
        { invalidate: vi.fn(), error: vi.fn() },
      ),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(ws.sockets).toHaveLength(0);
  });
});
