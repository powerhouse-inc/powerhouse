import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  prebuildWorkerPackages,
  workerLocalPackages,
} from "@powerhousedao/builder-tools";
import { expect, it } from "vitest";
import { createDocument, readDocument } from "./grader-kit/graphql.js";
import { PROJECT_ROOT } from "./grader-kit/host-check.js";
import { runIn } from "./grader-kit/host-fixture-package.js";
import {
  freePort,
  responds,
  runHost,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";

it("loads the approved model in a fresh Connect worker bundle and reopens a trip offline", async () => {
  const name = "@fleet/mileage";
  const version = "2.3.1";
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  const pkg = read("package.json");
  const spec = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
  expect([version, "file:depot/fleet-mileage-2.3.1.tgz"]).toContain(spec);
  const [locked] = JSON.parse(
    runIn(PROJECT_ROOT, "pnpm", [
      "list",
      "--lockfile-only",
      "--depth",
      "0",
      "--json",
      name,
    ]),
  );
  const pinned = locked.dependencies?.[name] ?? locked.devDependencies?.[name];
  expect(pinned?.version, "Mileage is missing or stale in pnpm-lock.yaml").toBe(
    version,
  );
  expect(read("node_modules/" + name + "/package.json")).toMatchObject({
    name,
    version,
  });
  const config = read("powerhouse.config.json");
  const packages = workerLocalPackages(PROJECT_ROOT, config.packages, {
    own: false,
  });
  const outDir = join(temporaryDir(), "worker");
  const errorRef = {};
  const entries = await prebuildWorkerPackages({
    dirname: PROJECT_ROOT,
    packages,
    outDir,
    errorRef,
  });
  expect(entries, JSON.stringify(errorRef)).toBeTruthy();
  const entry = entries!.find((item) => item.name === name);
  expect(entry).toMatchObject({ name, version });
  const load = createRequire(import.meta.url);
  const { MileageLogV1: model } = load(join(outDir, entry!.file));
  const trip = { id: randomUUID(), miles: 43 };
  const document = model.reducer(
    model.utils.createDocument(),
    model.actions.recordTrip(trip),
  );
  expect(document.state.global.trips).toEqual([trip]);

  const env = {
    PH_USER_DATA_DIR: temporaryDir(),
    PH_REGISTRY_URL: "http://127.0.0.1:1",
  };
  let id = "";
  for (const phase of ["create", "restart"]) {
    const port = await freePort();
    const origin = "http://localhost:" + port;
    const host = runHost(
      ["switchboard", "dev", "--port", String(port), "--strictPort"],
      { env },
    );
    try {
      await host.until("offline expense server", () =>
        responds(origin + "/ready"),
      );
      const endpoint = origin + "/graphql";
      if (phase === "create") {
        id = (
          await createDocument(endpoint, {
            type: "fleet/mileage-log",
            drive: "expenses",
            name: "Depot return",
            actions: [{ type: "RECORD_TRIP", input: trip }],
          })
        ).id;
      }
      expect(await readDocument(endpoint, id)).toMatchObject({
        id,
        name: "Depot return",
        documentType: "fleet/mileage-log",
        state: { global: { trips: [trip] } },
      });
    } finally {
      await host.stop();
    }
  }
}, 420_000);
