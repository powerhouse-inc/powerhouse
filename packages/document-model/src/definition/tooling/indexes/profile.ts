import {
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionCheckReport,
  DefinitionDiagnostic,
} from "@powerhousedao/shared/document-model";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import { PACKAGE_SOURCE } from "./contract.js";
import { indexProfileSchema } from "./schemas.js";
import type { IndexManifest } from "./types.js";

type Requirements = NonNullable<DefinitionCheckReport["indexRequirements"]>;

export function deploymentRequirements(manifest: IndexManifest): Requirements {
  const audiences = new Set<string>();
  const capabilities = new Set<string>();
  const limits: Record<string, number> = {};
  for (const { plan, requiredCapabilities } of manifest.plans) {
    for (const name of requiredCapabilities) capabilities.add(name);
    if (plan.access?.audience) audiences.add(plan.access.audience);
    for (const source of plan.dependencies)
      for (const audience of source.audiences ?? []) audiences.add(audience);
    for (const [name, value] of Object.entries(plan.limits ?? {}))
      limits[name] = Math.max(limits[name] ?? 0, value);
  }
  const publications = manifest.publications.map(
    ({ subgraph, coordinate, binding }) => {
      if (binding.audience) audiences.add(binding.audience);
      return [subgraph, coordinate] as const;
    },
  );
  return {
    audiences: [...audiences].sort(compareCodeUnits),
    capabilities: [...capabilities].sort(compareCodeUnits),
    limits,
    publications,
  };
}

export function checkIndexProfile(
  manifest: IndexManifest,
  requirements: Requirements,
  value: unknown,
) {
  const diagnostics: DefinitionDiagnostic[] = [];
  function refuse(
    code:
      | "PH-DM-INDEX-BINDING"
      | "PH-DM-INDEX-CAPABILITY"
      | "PH-DM-INDEX-LIMIT",
    path: readonly (string | number)[],
    message: string,
    repair: string,
  ) {
    diagnostics.push(
      toolingDiagnostics.create({
        code,
        source: PACKAGE_SOURCE,
        definition: { kind: "package", key: manifest.packageName },
        path: ["indexProfile", ...path],
        message,
        repair,
      }),
    );
  }
  const parsed = indexProfileSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    refuse(
      "PH-DM-INDEX-BINDING",
      issue.path.map((k) => (typeof k === "symbol" ? String(k) : k)),
      `Invalid deployment profile: ${issue.message}`,
      "Provide a data-only format 1 profile with routes, audiences, capabilities and limits.",
    );
    return diagnostics;
  }
  const { indexes, capabilities, limits } = parsed.data;
  for (const audience of requirements.audiences)
    if (!Object.hasOwn(indexes.audiences, audience)) {
      refuse(
        "PH-DM-INDEX-BINDING",
        ["indexes", "audiences", audience],
        `No host policy resolves ${audience}.`,
        "Map the required audience to a policy name and positive revision in the deployment profile.",
      );
    }
  const plans = new Set(
    manifest.plans
      .filter((p) => p.plan.scope === "global")
      .map((p) => canonicalJson(p.id)),
  );
  const fields = new Set(
    requirements.publications.map((p) => canonicalJson(p)),
  );
  const exposed = new Set<string>();
  for (const [i, route] of indexes.routes.entries()) {
    if (route.kind === "graphql") {
      for (const [j, field] of route.fields.entries()) {
        const key = canonicalJson(field);
        if (!fields.has(key))
          refuse(
            "PH-DM-INDEX-BINDING",
            ["indexes", "routes", i, "fields", j],
            `Unknown publication ${key}.`,
            "Choose a checked subgraph and field coordinate.",
          );
        exposed.add(key);
      }
    } else
      for (const [j, id] of route.plans.entries())
        if (!plans.has(canonicalJson(id))) {
          refuse(
            "PH-DM-INDEX-BINDING",
            ["indexes", "routes", i, "plans", j],
            `Unknown or local-only plan ${canonicalJson(id)} on the ${route.kind} route.`,
            "Bind only global logical IDs in the checked package inventory.",
          );
        }
  }
  for (const field of fields)
    if (!exposed.has(field))
      refuse(
        "PH-DM-INDEX-BINDING",
        ["indexes", "routes"],
        `The target does not admit publication ${field}.`,
        "Add the intended field to a GraphQL route or remove that publication.",
      );
  for (const required of requirements.capabilities)
    if (!capabilities.includes(required))
      refuse(
        "PH-DM-INDEX-CAPABILITY",
        ["capabilities"],
        `The target lacks ${required}.`,
        "Install the declared evaluator or select a compatible target.",
      );
  for (const [name, minimum] of Object.entries(requirements.limits))
    if (!Object.hasOwn(limits, name) || limits[name] < minimum)
      refuse(
        "PH-DM-INDEX-LIMIT",
        ["limits", name],
        `The target cannot supply ${name} at ${minimum}.`,
        "Raise the deployment limit or publish a plan that fits the supported budget.",
      );
  return diagnostics;
}
