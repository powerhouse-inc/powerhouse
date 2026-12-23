/**
 * Shared contract test suite for IHttpAdapter implementations.
 *
 * Import this module and call runHttpAdapterContractTests() in your
 * adapter-specific test file to verify that the implementation satisfies
 * the full IHttpAdapter behavioral contract.
 *
 * Usage:
 *
 *   import { runHttpAdapterContractTests } from "./http-adapter-contract.js";
 *
 *   runHttpAdapterContractTests("MyAdapter", async () => {
 *     const adapter = new MyHttpAdapter(...);
 *     adapter.setupMiddleware({});
 *     // start your framework's server on an ephemeral port
 *     return { adapter, url: "http://127.0.0.1:PORT", close, respondWithJson };
 *   });
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IHttpAdapter } from "../../src/graphql/gateway/types.js";
import type { FetchHandler } from "../../src/graphql/gateway/types.js";

// ─── harness type ────────────────────────────────────────────────────────────

export type HttpAdapterHarness = {
  /** The adapter under test, with setupMiddleware already called. */
  adapter: IHttpAdapter;
  /** Base URL of the running test server (e.g. "http://127.0.0.1:PORT"). */
  url: string;
  /** Shut down the server and release the port. */
  close: () => Promise<void>;
};

export type HttpAdapterHarnessFactory = () => Promise<HttpAdapterHarness>;

// ─── shared helpers ──────────────────────────────────────────────────────────

/** A FetchHandler that echoes the matched path and JSON body back to the caller. */
function echoHandler(label: string): FetchHandler {
  return async (req: Request) => {
    let body: unknown = null;
    if (req.method !== "GET" && req.method !== "HEAD") {
      try {
        body = await req.json();
      } catch {
        // empty body
      }
    }
    return Response.json({
      handler: label,
      path: new URL(req.url).pathname,
      body,
    });
  };
}

// ─── contract tests ──────────────────────────────────────────────────────────

export function runHttpAdapterContractTests(
  adapterName: string,
  createHarness: HttpAdapterHarnessFactory,
): void {
  // ── getRoute() ─────────────────────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – getRoute()`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    it("serves a GET request registered with getRoute()", async () => {
      h.adapter.getRoute("/health", () => new Response("OK", { status: 200 }));

      const res = await fetch(`${h.url}/health`);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("OK");
    });

    it("passes query-string parameters through to the handler", async () => {
      h.adapter.getRoute("/search", (req) => {
        const q = new URL(req.url).searchParams.get("q") ?? "";
        return new Response(q, { status: 200 });
      });

      const res = await fetch(`${h.url}/search?q=hello`);
      expect(await res.text()).toBe("hello");
    });

    it("writes handler response headers to the HTTP response", async () => {
      h.adapter.getRoute(
        "/meta",
        () => new Response("ok", { headers: { "x-test": "value" } }),
      );

      const res = await fetch(`${h.url}/meta`);
      expect(res.headers.get("x-test")).toBe("value");
    });
  });

  // ── routing ────────────────────────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – routing`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    it("routes a path to its registered handler", async () => {
      h.adapter.mount("/graphql", echoHandler("gateway"));

      const res = await fetch(`${h.url}/graphql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ __typename }" }),
      });
      const data = (await res.json()) as { handler: string };
      expect(data.handler).toBe("gateway");
    });

    it("routes a sub-path to its own handler, not the parent handler", async () => {
      // Critical regression: if the parent path uses prefix matching, every
      // request to /graphql/sub would be handled by the gateway instead of the
      // subgraph server, causing an infinite routing loop and OOM crash.
      h.adapter.mount("/graphql", echoHandler("gateway"));
      h.adapter.mount("/graphql/sub", echoHandler("sub"));

      const res = await fetch(`${h.url}/graphql/sub`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ __typename }" }),
      });
      const data = (await res.json()) as { handler: string };
      expect(data.handler).toBe("sub");
    });

    it("does not confuse a query string with the path when routing", async () => {
      h.adapter.mount("/graphql", echoHandler("gateway"));

      const res = await fetch(`${h.url}/graphql?query=%7B__typename%7D`);
      const data = (await res.json()) as { handler: string };
      expect(data.handler).toBe("gateway");
    });

    it("returns 404 when no handler matches the path", async () => {
      h.adapter.mount("/graphql", echoHandler("gateway"));

      const res = await fetch(`${h.url}/unknown`);
      expect(res.status).toBe(404);
    });

    it("last-mounted handler wins when the same path is mounted twice", async () => {
      h.adapter.mount("/graphql", echoHandler("first"));
      h.adapter.mount("/graphql", echoHandler("second"));

      const res = await fetch(`${h.url}/graphql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { handler: string };
      expect(data.handler).toBe("second");
    });

    it("routes all paths correctly when gateway is registered before subgraphs", async () => {
      // Mirrors production order: the supergraph gateway is mounted first in
      // #createSupergraphGateway(), then per-subgraph handlers in _updateRouter().
      h.adapter.mount("/graphql", echoHandler("gateway"));
      h.adapter.mount("/graphql/document-model", echoHandler("document-model"));
      h.adapter.mount("/graphql/document-drive", echoHandler("document-drive"));

      const post = (path: string) =>
        fetch(`${h.url}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });

      const [gatewayRes, modelRes, driveRes] = await Promise.all([
        post("/graphql"),
        post("/graphql/document-model"),
        post("/graphql/document-drive"),
      ]);

      expect(((await gatewayRes.json()) as { handler: string }).handler).toBe(
        "gateway",
      );
      expect(((await modelRes.json()) as { handler: string }).handler).toBe(
        "document-model",
      );
      expect(((await driveRes.json()) as { handler: string }).handler).toBe(
        "document-drive",
      );
    });
  });

  // ── route removal ─────────────────────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – route removal`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    const post = (path: string) =>
      fetch(`${h.url}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });

    it("removes a route registered with mount()", async () => {
      const handle = h.adapter.mount("/temp", echoHandler("temp"));
      expect((await fetch(`${h.url}/temp`)).status).toBe(200);

      handle.dispose();

      expect((await post("/temp")).status).toBe(404);
    });

    it("removes a route registered with getRoute()", async () => {
      const handle = h.adapter.getRoute("/health", () => new Response("OK"));
      expect((await fetch(`${h.url}/health`)).status).toBe(200);

      handle.dispose();

      expect((await fetch(`${h.url}/health`)).status).toBe(404);
    });

    it("removes a route registered with mountNodeRoute()", async () => {
      const handle = h.adapter.mountNodeRoute("POST", "/node", (req, res) => {
        req.resume();
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("node-ok");
      });
      const before = await post("/node");
      expect(before.status).toBe(200);

      handle.dispose();

      expect((await post("/node")).status).toBe(404);
    });

    it("removes a prefix mount together with its sub-paths", async () => {
      const handle = h.adapter.mount("/sse", echoHandler("sse"), {
        exact: true,
      });

      // exact: true is a prefix route: sub-paths are served too.
      expect((await fetch(`${h.url}/sse/child`)).status).toBe(200);

      handle.dispose();

      expect((await post("/sse")).status).toBe(404);
      expect((await fetch(`${h.url}/sse/child`)).status).toBe(404);
    });

    it("disposing a replaced route's stale handle is a no-op", async () => {
      const first = h.adapter.mount("/temp", echoHandler("first"));
      const second = h.adapter.mount("/temp", echoHandler("second"));

      // Re-mounting replaces the entry; the old handle is dead.
      first.dispose();
      first.dispose(); // idempotent

      const res = await post("/temp");
      expect(res.status).toBe(200);
      expect(((await res.json()) as { handler: string }).handler).toBe(
        "second",
      );

      second.dispose();
      expect((await post("/temp")).status).toBe(404);
    });

    it("a double dispose cannot take back a later registration", async () => {
      // Why a handle is an object rather than an id: it closes over its own
      // entry, so it cannot name another. An id drawn from a counter could be
      // reused, and a double dispose would then free somebody else's route.
      const stale = h.adapter.mount("/slot", echoHandler("first"));
      stale.dispose();

      h.adapter.mount("/slot", echoHandler("second"));
      stale.dispose();

      const res = await post("/slot");
      expect(res.status).toBe(200);
      expect(((await res.json()) as { handler: string }).handler).toBe(
        "second",
      );
    });
  });

  // ── request / response conversion ─────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – request/response conversion`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    it("passes incoming request headers to the Fetch Request", async () => {
      let capturedHeaders: Record<string, string> = {};

      h.adapter.mount("/api", (req) => {
        req.headers.forEach((value, key) => {
          capturedHeaders[key] = value;
        });
        return Promise.resolve(new Response("ok"));
      });

      await fetch(`${h.url}/api`, {
        headers: {
          "x-custom-header": "test-value",
          authorization: "Bearer token",
        },
      });

      expect(capturedHeaders["x-custom-header"]).toBe("test-value");
      expect(capturedHeaders["authorization"]).toBe("Bearer token");
    });

    it("passes the POST JSON body to the Fetch Request", async () => {
      let capturedBody: unknown;

      h.adapter.mount("/api", async (req) => {
        capturedBody = await req.json();
        return new Response("ok");
      });

      await fetch(`${h.url}/api`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hello: "world", nested: { value: 42 } }),
      });

      expect(capturedBody).toEqual({ hello: "world", nested: { value: 42 } });
    });

    it("GET requests arrive with no body consumed", async () => {
      let bodyUsed = false;

      h.adapter.mount("/api", (req) => {
        bodyUsed = req.bodyUsed;
        return Promise.resolve(new Response("ok"));
      });

      await fetch(`${h.url}/api`);
      expect(bodyUsed).toBe(false);
    });

    it("writes the handler response status to the HTTP response", async () => {
      h.adapter.mount("/api", () =>
        Promise.resolve(new Response("not found", { status: 404 })),
      );

      const res = await fetch(`${h.url}/api`);
      expect(res.status).toBe(404);
    });

    it("writes handler response headers to the HTTP response", async () => {
      h.adapter.mount("/api", () =>
        Promise.resolve(
          new Response("ok", {
            headers: { "x-custom": "my-value", "content-type": "text/plain" },
          }),
        ),
      );

      const res = await fetch(`${h.url}/api`);
      expect(res.headers.get("x-custom")).toBe("my-value");
    });

    it("writes the handler response body to the HTTP response", async () => {
      h.adapter.mount("/api", () =>
        Promise.resolve(Response.json({ message: "hello from handler" })),
      );

      const res = await fetch(`${h.url}/api`);
      const data = (await res.json()) as { message: string };
      expect(data.message).toBe("hello from handler");
    });

    it("returns 500 when the handler throws", async () => {
      h.adapter.mount("/api", () => {
        throw new Error("handler error");
      });

      const res = await fetch(`${h.url}/api`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(res.status).toBe(500);
    });
  });

  // ── mountNodeRoute() ───────────────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – mountNodeRoute()`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    it("invokes the POST handler with req, res, and parsed body", async () => {
      let capturedBody: unknown;

      h.adapter.mountNodeRoute(
        "POST",
        "/mcp",
        (_req: IncomingMessage, res: ServerResponse, body?: unknown) => {
          capturedBody = body;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        },
      );

      const res = await fetch(`${h.url}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "ping", id: 1 }),
      });

      expect(res.status).toBe(200);
      expect(capturedBody).toEqual({ jsonrpc: "2.0", method: "ping", id: 1 });
    });

    it("invokes the GET handler with req and res", async () => {
      h.adapter.mountNodeRoute(
        "GET",
        "/mcp",
        (_req: IncomingMessage, res: ServerResponse) => {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method Not Allowed" }));
        },
      );

      const res = await fetch(`${h.url}/mcp`);
      expect(res.status).toBe(405);
    });

    it("invokes the DELETE handler with req and res", async () => {
      h.adapter.mountNodeRoute(
        "DELETE",
        "/mcp",
        (_req: IncomingMessage, res: ServerResponse) => {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method Not Allowed" }));
        },
      );

      const res = await fetch(`${h.url}/mcp`, { method: "DELETE" });
      expect(res.status).toBe(405);
    });

    it("POST mountNodeRoute does not match GET requests to the same path", async () => {
      const postHandler = vi.fn(
        (_req: IncomingMessage, res: ServerResponse) => {
          res.writeHead(200).end("ok");
        },
      );

      h.adapter.mountNodeRoute("POST", "/mcp-post-only", postHandler);

      // A GET to this path should not invoke the POST handler
      const res = await fetch(`${h.url}/mcp-post-only`);
      expect(postHandler).not.toHaveBeenCalled();
      expect(res.status).not.toBe(200);
    });

    it("dispatches a parameterised path and exposes params on req", async () => {
      let capturedParams: Record<string, string | string[]> | undefined;

      h.adapter.mountNodeRoute(
        "GET",
        "/things/:id",
        (req: IncomingMessage, res: ServerResponse) => {
          capturedParams = (
            req as IncomingMessage & {
              params?: Record<string, string | string[]>;
            }
          ).params;
          res.writeHead(200).end("ok");
        },
      );

      const res = await fetch(`${h.url}/things/abc-123`);
      expect(res.status).toBe(200);
      expect(capturedParams).toEqual({ id: "abc-123" });
    });

    it("dispatches multi-segment parameterised paths to the right handler", async () => {
      const reservation = vi.fn((req: IncomingMessage, res: ServerResponse) => {
        const params = (
          req as IncomingMessage & {
            params?: Record<string, string | string[]>;
          }
        ).params;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ which: "reservation", params }));
      });
      const hashRoute = vi.fn((req: IncomingMessage, res: ServerResponse) => {
        const params = (
          req as IncomingMessage & {
            params?: Record<string, string | string[]>;
          }
        ).params;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ which: "hash", params }));
      });

      h.adapter.mountNodeRoute(
        "GET",
        "/attachments/reservations/:reservationId",
        reservation,
      );
      h.adapter.mountNodeRoute("GET", "/attachments/:hash", hashRoute);

      const r1 = await fetch(`${h.url}/attachments/reservations/abc`);
      expect(await r1.json()).toEqual({
        which: "reservation",
        params: { reservationId: "abc" },
      });

      const r2 = await fetch(`${h.url}/attachments/deadbeef`);
      expect(await r2.json()).toEqual({
        which: "hash",
        params: { hash: "deadbeef" },
      });
    });
  });

  // ── mountNodeRoute() failures ──────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – mountNodeRoute() failures`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
      h.adapter.mountNodeRoute("GET", "/alive", (_req, res) => {
        res.writeHead(200).end("ok");
      });
    });
    afterEach(async () => {
      await h.close();
    });

    async function expectStillServing(): Promise<void> {
      const res = await fetch(`${h.url}/alive`);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("ok");
    }

    it("answers 500 when a node handler throws synchronously", async () => {
      h.adapter.mountNodeRoute("GET", "/throws", () => {
        throw new Error("boom");
      });

      const res = await fetch(`${h.url}/throws`);
      expect(res.status).toBe(500);
      await expectStillServing();
    });

    it("answers 500 when a node handler rejects", async () => {
      h.adapter.mountNodeRoute("GET", "/rejects", async () => {
        await Promise.resolve();
        throw new Error("boom");
      });

      const res = await fetch(`${h.url}/rejects`);
      expect(res.status).toBe(500);
      await expectStillServing();
    });

    it("answers 500 when a raw-body node handler rejects", async () => {
      h.adapter.mountNodeRoute(
        "PUT",
        "/rejects-raw",
        async () => {
          await Promise.resolve();
          throw new Error("boom");
        },
        { rawBody: true },
      );

      const res = await fetch(`${h.url}/rejects-raw`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array([1, 2, 3]),
      });
      expect(res.status).toBe(500);
      await expectStillServing();
    });

    it("closes the response when a node handler rejects after sending headers", async () => {
      h.adapter.mountNodeRoute("GET", "/rejects-late", async (_req, res) => {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.write("partial");
        await Promise.resolve();
        throw new Error("boom");
      });

      const res = await fetch(`${h.url}/rejects-late`);
      expect(res.status).toBe(200);
      await expect(res.text()).rejects.toThrow();
      await expectStillServing();
    });
  });

  // ── streaming ─────────────────────────────────────────────────────────────

  describe(`IHttpAdapter contract (${adapterName}) – streaming`, () => {
    let h: HttpAdapterHarness;

    beforeEach(async () => {
      h = await createHarness();
    });
    afterEach(async () => {
      await h.close();
    });

    it("delivers the first streamed chunk before the stream closes", async () => {
      // Mirrors a live subscription (e.g. graphql-sse): a body that only
      // completes ~200ms after the first chunk is enqueued. An adapter
      // that buffers the whole body (await response.text()) can only
      // deliver the first byte once the stream has closed, so the first
      // chunk must arrive well before that.
      const delay = (ms: number) => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, ms);
        return promise;
      };

      const encoder = new TextEncoder();
      const chunks = ["chunk-0|", "chunk-1|", "chunk-2|"];
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          for (let i = 0; i < chunks.length; i++) {
            controller.enqueue(encoder.encode(chunks[i]));
            if (i < chunks.length - 1) {
              await delay(100);
            }
          }
          controller.close();
        },
      });

      h.adapter.mount("/streamed", () =>
        Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: { "content-type": "text/plain" },
          }),
        ),
      );

      const startAt = Date.now();
      const res = await fetch(`${h.url}/streamed`);
      expect(res.status).toBe(200);

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      const parts: string[] = [];
      let firstChunkAt = 0;
      let closeAt: number;

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (firstChunkAt === 0) {
            firstChunkAt = Date.now();
          }
          parts.push(decoder.decode(value, { stream: true }));
        }
        // The done-read just resolved, so the close time is now.
        closeAt = Date.now();
      } finally {
        reader.releaseLock();
      }

      // The stream closes at least 200ms after the first enqueue (timers
      // never fire early), so a buffering implementation cannot deliver
      // the first chunk before startAt + 200; a streaming one delivers it
      // within a few ms of the handshake.
      expect(firstChunkAt).toBeLessThan(startAt + 100);
      expect(closeAt).toBeGreaterThan(firstChunkAt);
      expect(parts.join("")).toBe("chunk-0|chunk-1|chunk-2|");
    });
  });
}
