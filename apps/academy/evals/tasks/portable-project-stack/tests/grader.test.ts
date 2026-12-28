import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { resolveOriginPlaceholders } from "@powerhousedao/host-core";
import { switchboardOfDrive } from "@powerhousedao/host-core/schema";
import { expect, it } from "vitest";
import { z } from "zod";
import { checkProjectHost, PROJECT_ROOT } from "./grader-kit/host-check.js";
import { followDrive, withStack } from "./grader-kit/host-fixture-stack.js";
import { reservePort } from "./grader-kit/host-fixture-process.js";
import { readDocument } from "./grader-kit/graphql.js";

const gatewayReadFailure = z.object({
  request: z.object({
    variables: z.object({ idOrSlug: z.literal("projects") }),
  }),
  response: z.object({
    status: z.literal(200),
    data: z.object({ document: z.null() }),
    errors: z.tuple([
      z.object({
        message: z.literal("fetch failed"),
        extensions: z.object({ code: z.literal("INTERNAL_SERVER_ERROR") }),
      }),
    ]),
  }),
});

async function openProjects(client: string, id: string) {
  const response = await fetch(client + "/powerhouse.config.json");
  expect(response.ok).toBe(true);
  const { connect } = resolveOriginPlaceholders(await response.json(), client);
  const drive = connect.drives.defaultDrives.find(
    ({ url }: { url?: string }) =>
      url && switchboardOfDrive(url)?.slug === "projects",
  );
  const target = drive?.url && switchboardOfDrive(drive.url);
  if (!target) throw Error("No default Projects link in Connect");

  for (let attempt = 1; ; attempt++) {
    try {
      const result = await followDrive(client, "projects");
      expect(result.graphql).toBe(target.graphql);
      return result;
    } catch (error) {
      // The gateway can return HTTP 200 while its internal subgraph fetch fails.
      // Retry that read only if the same live drive still answers directly.
      if (attempt === 3 || !gatewayReadFailure.safeParse(error).success)
        throw error;
      expect((await readDocument(target.graphql, "projects")).id).toBe(id);
      console.warn(`Retrying the Projects gateway read at ${target.graphql}`);
      await delay(500 * attempt);
    }
  }
}

it("follows the live Projects drive when both the preferred port and the last fallback are taken", async () => {
  expect((await checkProjectHost("demo")).issues).toEqual([]);
  const file = "powerhouse.config.json";
  const original = JSON.parse(
    execFileSync("git", ["show", "refs/ph-evals/start:" + file], {
      encoding: "utf8",
    }),
  );
  const config = JSON.parse(readFileSync(file, "utf8"));
  expect(config.studio.port, "preferred Studio port").toBe(
    original.studio.port,
  );
  expect(config.reactor.port, "preferred Switchboard port").toBe(
    original.reactor.port,
  );
  const preferred = config.reactor.port;
  // The developer may already have started another server. Its port is
  // occupied as requested. Only release sockets the grader acquired.
  const lease = await reservePort(preferred).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EADDRINUSE") throw error;
    },
  );
  const busy = lease ? [lease] : [];
  const ids = new Set<string>();
  try {
    for (let run = 0; run < 2; run++) {
      let bound = 0;
      await withStack(
        "demo",
        [join(PROJECT_ROOT, "node_modules/.bin/ph-cli"), "run", "demo"],
        async ({ server, client }) => {
          bound = Number(new URL(server).port);
          expect(bound).not.toBe(preferred);
          expect(busy.map((lease) => lease.port)).not.toContain(bound);
          const current = await readDocument(server + "/graphql", "projects");
          expect(current.name).toBe("Projects");
          expect(ids.has(current.id)).toBe(false);
          ids.add(current.id);
          // Connect can proxy the drive through its own port. Compare the
          // drive ID from this launch through both routes to Switchboard.
          const { document, connect } = await openProjects(client, current.id);
          expect(document.id).toBe(current.id);
          expect(connect.instance.reactorClient).toBe("remote");
          const address = connect.instance.remoteBackends
            .map(({ url }: { url: string }) => switchboardOfDrive(url))
            .find(
              (server: ReturnType<typeof switchboardOfDrive>) =>
                server?.slug === "projects",
            );
          expect(address, "No Projects backend in Connect").toBeDefined();
          expect((await readDocument(address!.graphql, "projects")).id).toBe(
            current.id,
          );
        },
      );
      if (run === 0) busy.push(await reservePort(bound));
    }
  } finally {
    await Promise.all(busy.map((port) => port.close()));
  }
}, 525_000);
