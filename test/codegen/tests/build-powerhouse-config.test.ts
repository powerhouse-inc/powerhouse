import { buildPowerhouseConfigTemplate } from "@powerhousedao/codegen/templates";
import { deriveProjectPorts } from "@powerhousedao/shared/clis/project-ports";
import {
  connectConfigSchema,
  DEFAULT_CONNECT_CONFIG,
} from "@powerhousedao/shared/connect";
import { DEFAULT_REGISTRY_URL } from "@powerhousedao/shared/registry";
import { describe, expect, test } from "bun:test";

type Plain = Record<string, unknown>;

function isPlainObject(v: unknown): v is Plain {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Walks two objects in lockstep, asserting every leaf in `expected` is also
 * present in `actual` with the same value. Used to verify the scaffolded
 * config carries every DEFAULT_CONNECT_CONFIG field — the "every leaf
 * populated" invariant that `ph dev` and similar dev consumers depend on.
 */
function assertContainsLeaves(
  actual: unknown,
  expected: unknown,
  path: string = "",
): void {
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual)).toBe(true);
    expect(actual).toEqual(expected);
    return;
  }
  if (isPlainObject(expected)) {
    expect(isPlainObject(actual)).toBe(true);
    for (const key of Object.keys(expected)) {
      const childPath = path ? `${path}.${key}` : key;
      expect(
        (actual as Plain)[key],
        `missing/mismatched leaf at ${childPath}`,
      ).not.toBeUndefined();
      assertContainsLeaves((actual as Plain)[key], expected[key], childPath);
    }
    return;
  }
  expect(actual).toEqual(expected);
}

// `name` is required: the scaffolded ports are derived from it, and there is
// no safe fallback — defaulting to the standard 4001 would put every project
// back on one port, which is the collision the per-project assignment exists
// to prevent.
const NAME = "test-project";

describe("buildPowerhouseConfigTemplate", () => {
  test("emits valid JSON", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    expect(typeof out).toBe("string");
    expect(() => {
      JSON.parse(out);
    }).not.toThrow();
  });

  test("scaffolded source carries every leaf from DEFAULT_CONNECT_CONFIG", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as Plain;
    expect(parsed.connect).toBeDefined();
    // Every leaf in DEFAULT_CONNECT_CONFIG must be present at the same path
    // and with the same value inside `connect`. `ph dev` and similar dev
    // consumers read the source file directly (no dist merge), so a missing
    // leaf surfaces as `undefined` at the consumer.
    const {
      instance: _instance,
      app: { cookieBanner: _cookieBanner, ...app } = {},
      ...scaffolded
    } = DEFAULT_CONNECT_CONFIG;
    assertContainsLeaves(parsed.connect, { ...scaffolded, app });
  });

  test("leaves connect.instance out, so ph dev picks Studio's reactor client", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as { connect: Plain };
    expect(parsed.connect).not.toHaveProperty("instance");
  });

  test("lists connect.branding.favicon, null, beside the other branding keys", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as { connect: { branding: Plain } };
    expect(Object.keys(parsed.connect.branding)).toEqual([
      "appName",
      "icon",
      "favicon",
      "loader",
    ]);
    expect(parsed.connect.branding.favicon).toBeNull();
    expect(connectConfigSchema.safeParse(parsed.connect).success).toBe(true);
  });

  test("leaves connect.app.cookieBanner out, so ph dev's Studio has no banner", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as { connect: { app: Plain } };
    expect(parsed.connect.app).not.toHaveProperty("cookieBanner");
  });

  test("leaves connect.app.workflowsEnabled out, so Connect follows workflows.enabled", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as { connect: { app: Plain } };
    expect(parsed.connect.app).not.toHaveProperty("workflowsEnabled");
  });

  test("preserves existing top-level fields", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as Plain;
    expect(parsed.$schema).toContain("source-config.schema.json");
    expect(parsed.documentModelsDir).toBe("./document-models");
    expect(parsed.editorsDir).toBe("./editors");
    expect(parsed.processorsDir).toBe("./processors");
    expect(parsed.subgraphsDir).toBe("./subgraphs");
    expect(parsed.packages).toEqual([]);
    expect(parsed.packageRegistryUrl).toBe(DEFAULT_REGISTRY_URL);
  });

  test("assigns the ports derived from the project name", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as Plain;
    const ports = deriveProjectPorts(NAME);
    expect(parsed.studio).toEqual({ port: ports.studioPort });
    expect(parsed.reactor).toEqual({ port: ports.switchboardPort });
  });

  test("writes the project's Renown for its switchboard and Connect", async () => {
    const A = "https://renown.acme.example";
    const tied = JSON.parse(
      await buildPowerhouseConfigTemplate({ name: "my-app", renownUrl: A }),
    ) as {
      auth?: {
        admins?: unknown;
        enabled?: unknown;
        renown?: { url?: unknown };
      };
      connect: { renown: { url: unknown } };
    };
    expect(tied.auth?.renown?.url).toBe(A);
    expect(tied.auth?.admins).toEqual([]);
    expect(tied.auth && "enabled" in tied.auth).toBe(false);
    expect(tied.connect.renown.url).toBe(A);

    const plain = JSON.parse(
      await buildPowerhouseConfigTemplate({ name: "my-app" }),
    ) as Plain & { connect: { renown: { url: unknown } } };
    expect("auth" in plain).toBe(false);
    expect(plain.connect.renown.url).toBe(DEFAULT_CONNECT_CONFIG.renown?.url);
  });

  test("writes the install's package registry when ph init found one, else the default", async () => {
    const registry = "https://registry.labs.acme.example";
    const found = JSON.parse(
      await buildPowerhouseConfigTemplate({
        name: "my-app",
        renownUrl: "https://renown.acme.example",
        packageRegistryUrl: registry,
      }),
    ) as Plain;
    expect(found.packageRegistryUrl).toBe(registry);

    const plain = JSON.parse(
      await buildPowerhouseConfigTemplate({ name: "my-app" }),
    ) as Plain;
    expect(plain.packageRegistryUrl).toBe(DEFAULT_REGISTRY_URL);
  });

  test("emits the assistant port the assistant host reads", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as Plain;
    expect(parsed.assistant).toEqual({ port: 4910 });
  });

  test("gives two differently named projects different ports", async () => {
    const a = JSON.parse(
      await buildPowerhouseConfigTemplate({ name: "project-a" }),
    ) as { reactor: { port: number } };
    const b = JSON.parse(
      await buildPowerhouseConfigTemplate({ name: "project-b" }),
    ) as { reactor: { port: number } };
    expect(a.reactor.port).not.toBe(b.reactor.port);
  });

  test("emits no `vetra` key", async () => {
    const out = await buildPowerhouseConfigTemplate({ name: NAME });
    const parsed = JSON.parse(out) as Plain;
    expect(parsed).not.toHaveProperty("vetra");
  });

  test("emits the drive url, and nothing beside it, when remoteDrive is provided", async () => {
    const remoteDrive = "https://reactor.example.com/d/vetra-abc123";
    const out = await buildPowerhouseConfigTemplate({
      name: NAME,
      remoteDrive,
    });
    const parsed = JSON.parse(out) as Plain;
    expect(parsed.vetra).toEqual({ driveUrl: remoteDrive });
  });
});
