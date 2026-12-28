import { existsSync, writeFileSync } from "node:fs";
import { createFixtureServer } from "./grader-kit/http.js";
import { join } from "node:path";
import { expect, it } from "vitest";
import { deployment } from "../deploy/dispatch.js";
import { createDocument, readDocument } from "./grader-kit/graphql.js";
import { checkProjectHost } from "./grader-kit/host-check.js";
import {
  freePort,
  responds,
  runHost,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";

type Resource = {
  resource: { attributes: { key: string; value: { stringValue?: string } }[] };
  scopeMetrics: {
    metrics: {
      name: string;
      sum?: { dataPoints: { asDouble?: number; asInt?: string }[] };
    }[];
  }[];
};

async function collector() {
  const completed = new Map<string, number>();
  const server = createFixtureServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/metrics") {
      response.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    let resourceMetrics: Resource[];
    try {
      ({ resourceMetrics } = JSON.parse(Buffer.concat(chunks).toString()));
      if (!Array.isArray(resourceMetrics)) throw Error("Invalid OTLP request");
    } catch {
      response.writeHead(400).end();
      return;
    }
    for (const { resource, scopeMetrics } of resourceMetrics) {
      const service = resource.attributes.find(
        ({ key }) => key === "service.name",
      );
      const name = service?.value.stringValue ?? "(unset)";
      for (const { metrics } of scopeMetrics) {
        const counter = metrics.find(
          ({ name }) => name === "reactor.queue.jobs.completed",
        );
        if (counter?.sum) {
          const total = counter.sum.dataPoints.reduce(
            (sum, p) => sum + Number(p.asDouble ?? p.asInt),
            0,
          );
          completed.set(name, total);
        }
      }
    }
    response.setHeader("Content-Type", "application/json");
    response.end("{}");
  });
  const port = await freePort();
  await new Promise<void>((resolve) =>
    server.listen(port, "127.0.0.1", resolve),
  );
  return {
    endpoint: `http://127.0.0.1:${port}`,
    services: () => [...completed.keys()],
    completed: () => completed.get("dispatch-api") ?? 0,
    stop: () => server.close(),
  };
}

it("withholds traffic until the depot is readable and reports completed booking jobs", async () => {
  const receiver = await collector();
  const gate = join(temporaryDir(), "depot");
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const { liveness, readiness, env } = deployment(receiver.endpoint);
  const host = runHost(
    ["switchboard", "dev", "--port", String(port), "--strictPort"],
    {
      env: { OTEL_METRIC_EXPORT_INTERVAL: "1000", ...env, DEPOT_GATE: gate },
    },
  );
  async function probe(path: string) {
    const response = await fetch(origin + path, {
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    await response.body?.cancel();
    return response.status;
  }
  try {
    expect(
      (await checkProjectHost("switchboard", { env, verb: "dev" })).issues,
    ).toEqual([]);
    await host.until("depot startup hook", () => existsSync(gate + ".pending"));
    // The startup hook can run before the HTTP listener answers. Wait on the
    // host's own probe. Check the very first status of each submitted path.
    await host.until("Switchboard HTTP listener", () =>
      responds(origin + "/health"),
    );
    expect(await probe(liveness), "liveness while loading").toBe(200);
    expect(await probe(readiness), "readiness while loading").toBe(503);
    writeFileSync(gate, "");
    await host.until(
      "depot readiness",
      () => responds(origin + "/ready"),
      45_000,
    );
    expect(await probe(liveness), "liveness once ready").toBe(200);
    expect(await probe(readiness), "readiness once ready").toBe(200);
    const endpoint = origin + "/graphql";
    expect((await readDocument(endpoint, "depot")).name).toBe("Depot");
    await host.until(
      "reactor job counters",
      () => receiver.services().length > 0,
      40_000,
    );
    expect(receiver.services()).toContain("dispatch-api");
    const before = receiver.completed();
    const booking = await createDocument(endpoint, {
      type: "dispatch/booking",
      drive: "depot",
      name: "Morning visit",
    });
    expect(booking.name).toBe("Morning visit");
    await host.until(
      "a new dispatch-api completion",
      () => receiver.completed() > before,
      40_000,
    );
  } finally {
    writeFileSync(gate, "");
    receiver.stop();
    await host.stop();
  }
}, 350_000);
