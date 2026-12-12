/**
 * `packages.modelsOnly`: a package the switchboard loads for its document
 * models alone. The fixture ships a document model and the subgraphs the
 * mixed-subgraphs fixture serves when `packages.list` names it
 * (served-schemas-mixed-package.test.ts): under `modelsOnly` its model is
 * registered and its subgraphs are not served. The control boots the same
 * fixture under `packages.list`, where the same subgraph is served.
 */
import type { ILogger } from "document-model";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { startSwitchboard } from "../src/server.mjs";
import { bootSwitchboard } from "./boot-helpers.js";

const FIXTURE = fileURLToPath(
  new URL("./fixtures/models-only-package", import.meta.url),
);

function stubLogger(): ILogger {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger;
}

describe.each([
  ["packages.modelsOnly", "modelsOnly", false],
  ["packages.list (the control)", "list", true],
] as const)("a package in %s", (_label, key, servesSubgraphs) => {
  let tempRoot: string;
  let switchboard: Awaited<ReturnType<typeof startSwitchboard>> | undefined;

  beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), `switchboard-${key}-`));
    const configFile = join(tempRoot, "powerhouse.config.json");
    await writeFile(configFile, "{}");
    switchboard = await bootSwitchboard(
      {
        server: { port: 0 },
        storage: {
          reactor: { url: join(tempRoot, "reactor") },
          readModel: { url: join(tempRoot, "read-model") },
          userDataDir: tempRoot,
        },
        // The fixture's model copies document-model's; no generated subgraph.
        features: {
          workflows: false,
          mcp: false,
          documentModelSubgraphs: false,
        },
        packages:
          key === "list"
            ? { disableLocal: true, list: [FIXTURE] }
            : { disableLocal: true, modelsOnly: [FIXTURE] },
        identity: { keypairPath: join(tempRoot, "identity.json") },
        configFile,
      },
      { logger: stubLogger() },
      {},
    );
  }, 120_000);

  afterAll(async () => {
    try {
      await switchboard?.shutdown();
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("registers its document models", async () => {
    const module = await switchboard!.reactor.getDocumentModelModule(
      "test/models-only-fixture",
    );
    expect(module.documentModel.global.name).toBe("ModelsOnlyFixture");
  });

  it(
    servesSubgraphs ? "serves its subgraphs" : "does not serve its subgraphs",
    async () => {
      const response = await fetch(
        `http://127.0.0.1:${switchboard!.port}/graphql`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: '{ greeting(to: "Ada") }' }),
        },
      );
      const body = (await response.json()) as {
        data?: unknown;
        errors?: { message: string }[];
      };

      if (servesSubgraphs) {
        expect(body).toEqual({ data: { greeting: "Hello, Ada" } });
      } else {
        expect(body.data ?? null).toBeNull();
        expect(body.errors?.[0]?.message).toContain("greeting");
      }
    },
  );
});
