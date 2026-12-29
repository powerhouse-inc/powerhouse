import { describe, expect, it } from "vitest";
import { LOG_LEVELS } from "./constants.js";
import { supersededConfigKeys } from "./deprecations.js";
import { sourceConfigSchema } from "./source-config-schema.js";

// Drift guard: ensures the JSON Schema in source-config-schema.ts stays in
// sync with the PowerhouseConfig TS type in types.ts. Whenever someone adds,
// renames, or removes a field on PowerhouseConfig, this test forces a
// matching schema update — otherwise editor tooltips lie.
//
// Strategy: hardcode the expected top-level field set + their required-vs-
// optional split + the enums/structures we care about, and assert against
// the schema. The expected lists are derived by reading types.ts; updating
// types.ts forces updating both this test and the schema, surfacing drift.

// No field is strictly required on disk — the CLI merges DEFAULT_CONFIG
// (constants.ts) into whatever the file contains. Schema describes what
// fields are *recognised*, not what must be present.
const EXPECTED_PROPERTIES = [
  "$schema",
  "logLevel",
  "documentModelsDir",
  "editorsDir",
  "processorsDir",
  "subgraphsDir",
  "importScriptsDir",
  "skipFormat",
  "interactive",
  "watch",
  "reactor",
  "auth",
  "switchboard",
  "studio",
  "packages",
  "vetra",
  "assistant",
  "workflows",
  "agentsMd",
  "app",
  "packageRegistryUrl",
  "connect",
] as const;

describe("source-config schema", () => {
  it("declares no top-level required fields (CLI merges DEFAULT_CONFIG)", () => {
    expect(
      (sourceConfigSchema as { required?: readonly string[] }).required,
    ).toBeUndefined();
  });

  it("declares the full set of properties PowerhouseConfig recognises", () => {
    const schemaProps = Object.keys(sourceConfigSchema.properties).sort();
    expect(schemaProps).toEqual([...EXPECTED_PROPERTIES].sort());
  });

  it("rejects unknown top-level fields (additionalProperties: false)", () => {
    expect(sourceConfigSchema.additionalProperties).toBe(false);
  });

  it("logLevel enum stays in sync with the LOG_LEVELS constant", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      { enum?: readonly string[] }
    >;
    expect(props.logLevel.enum).toEqual([...LOG_LEVELS]);
  });

  it("packages references the shared PowerhousePackage shape (has packageName)", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      { items?: { properties?: Record<string, unknown> } }
    >;
    expect(props.packages.items?.properties).toHaveProperty("packageName");
  });

  it("connect references the shared PHConnectRuntimeConfig shape (covers every documented section)", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      { properties?: Record<string, unknown> }
    >;
    expect(props.connect.properties).toHaveProperty("branding");
    expect(props.connect.properties).toHaveProperty("app");
    expect(props.connect.properties).toHaveProperty("packages");
    expect(props.connect.properties).toHaveProperty("drives");
    expect(props.connect.properties).toHaveProperty("renown");
    expect(props.connect.properties).toHaveProperty("sentry");
  });

  it("connect.drives.sections collapses public+cloud into a single 'remote'", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      {
        properties?: Record<
          string,
          {
            properties?: Record<
              string,
              { properties?: Record<string, unknown> }
            >;
          }
        >;
      }
    >;
    const sections = props.connect.properties?.drives.properties?.sections;
    expect(sections?.properties).toHaveProperty("remote");
    expect(sections?.properties).toHaveProperty("local");
    expect(sections?.properties).not.toHaveProperty("public");
    expect(sections?.properties).not.toHaveProperty("cloud");
  });

  it("connect schema uses affirmative naming only (no `disable*` fields)", () => {
    // Recursively collect every property name under `connect.*` and reject
    // any that starts with `disable`. Catches regressions where the legacy
    // `disable*` field shape leaks back into the JSON schema.
    const collected: string[] = [];
    function walk(node: unknown): void {
      if (!node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if (obj.properties && typeof obj.properties === "object") {
        for (const [key, child] of Object.entries(
          obj.properties as Record<string, unknown>,
        )) {
          collected.push(key);
          walk(child);
        }
      }
      if (obj.items) walk(obj.items);
      for (const key of ["oneOf", "anyOf"] as const) {
        const variants = obj[key];
        if (Array.isArray(variants)) for (const v of variants) walk(v);
      }
    }
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      unknown
    >;
    walk(props.connect);
    const offenders = collected.filter((k) => /^disable/i.test(k));
    expect(offenders).toEqual([]);
  });

  it("declares none of the keys the host files supersede", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      { required?: readonly string[]; properties?: Record<string, unknown> }
    >;
    for (const key of Object.keys(supersededConfigKeys)) {
      const [section, field] = key.split(".");
      expect(props[section].properties?.[field], key).toBeUndefined();
    }
    expect(props.studio.required).toBeUndefined();
    expect(props.reactor.properties?.port).toBeDefined();
    expect(props.switchboard.properties?.port).toBeDefined();
  });

  it("vetra recognises connectPort and requires no field", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      {
        required?: readonly string[];
        properties?: Record<string, { type?: string }>;
      }
    >;
    // A project with no remote drive still needs somewhere to carry its
    // assigned Connect port, so driveUrl cannot be required.
    expect(props.vetra.required).toBeUndefined();
    expect(props.vetra.properties?.connectPort.type).toBe("integer");
    expect(props.vetra.properties?.driveId).toBeUndefined();
    expect(props.vetra.properties?.driveUrl.type).toBe("string");
    expect(props.vetra.properties?.previewDrive.type).toBe("object");
  });

  it("assistant recognises port and requires no field", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      {
        required?: readonly string[];
        additionalProperties?: boolean;
        properties?: Record<string, { type?: string }>;
      }
    >;
    expect(props.assistant.required).toBeUndefined();
    expect(props.assistant.additionalProperties).toBe(false);
    expect(Object.keys(props.assistant.properties ?? {})).toEqual(["port"]);
    expect(props.assistant.properties?.port.type).toBe("integer");
  });

  it("agentsMd recognises autoUpdate and requires no field", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      {
        required?: readonly string[];
        additionalProperties?: boolean;
        properties?: Record<string, { type?: string }>;
      }
    >;
    expect(props.agentsMd.required).toBeUndefined();
    expect(props.agentsMd.additionalProperties).toBe(false);
    expect(Object.keys(props.agentsMd.properties ?? {})).toEqual([
      "autoUpdate",
    ]);
    expect(props.agentsMd.properties?.autoUpdate.type).toBe("boolean");
  });

  it("app declares `did` and refuses any other field (app.other)", () => {
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      {
        additionalProperties?: boolean;
        properties?: Record<string, { type?: string; pattern?: string }>;
      }
    >;
    expect(props.app.additionalProperties).toBe(false);
    expect(Object.keys(props.app.properties ?? {})).toEqual(["did"]);
    expect(props.app.properties?.did.type).toBe("string");
    expect(
      new RegExp(props.app.properties?.did.pattern ?? "").test("did:key:zDn"),
    ).toBe(true);
  });
});
