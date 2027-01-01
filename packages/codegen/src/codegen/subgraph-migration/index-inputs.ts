import { z } from "zod";

const name = z.string().min(1);
const names = z.array(name);
const path = name
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !/[\\:\0]/.test(value) &&
      value
        .replace(/^\.\//, "")
        .split("/")
        .every((part) => part && part !== "." && part !== ".."),
    "Use a package-relative path without parent directories.",
  )
  .transform((value) => (value.startsWith("./") ? value : "./" + value));
const edit = z.strictObject({ source: path, candidate: path });
const coordinate = z.string().regex(/^[_a-zA-Z]\w*\.[_a-zA-Z]\w*$/);
const version = z.number().int().positive();
const constant = z.union([z.boolean(), z.string(), z.number()]);
const mapping = z.union([
  z.strictObject({
    coordinate,
    plan: z.union([z.tuple([name, version, name]), z.tuple([name, name])]),
    columns: z.record(name, names.min(1)),
    variants: z
      .array(
        z.strictObject({
          alias: name,
          source: z.enum(["document", "drive-folder"]),
        }),
      )
      .optional(),
  }),
  z.strictObject({ coordinate, public: z.literal(true), constant }),
]);

export const indexMigrationMappings = z.strictObject({
  formatVersion: z.literal(1),
  subgraphs: z
    .array(edit.extend({ fields: z.array(mapping), fixtures: path.optional() }))
    .min(1),
  changes: z.array(edit).optional(),
  against: path.optional(),
});

const policy = z.strictObject({
  drives: names,
  documents: names,
  audiences: names.optional(),
});
const document = z.strictObject({
  header: z.looseObject({ id: name, branch: name, documentType: name }),
  state: z.looseObject({
    document: z.looseObject({ version }),
    global: z.unknown(),
  }),
});
const sources = z
  .strictObject({
    documents: z.array(document),
    membership: z.array(
      z.strictObject({ driveId: name, documentId: name, direct: z.boolean() }),
    ),
    policy: z.record(name, policy),
  })
  .superRefine((input, context) => {
    const ids = new Set(input.documents.map((document) => document.header.id));
    const drives = new Set([
      ...input.membership.map((edge) => edge.driveId),
      ...Object.values(input.policy).flatMap((entry) => entry.drives),
    ]);
    if (
      ids.size !== input.documents.length ||
      [...ids].some((id) => drives.has(id))
    ) {
      context.addIssue({
        code: "custom",
        path: ["documents"],
        message: "Use a distinct synthetic ID for each document and drive.",
      });
    }
    if (input.membership.some((edge) => !ids.has(edge.documentId))) {
      context.addIssue({
        code: "custom",
        path: ["membership"],
        message: "Declare every member document in sources.documents.",
      });
    }
    for (const [caller, permissions] of Object.entries(input.policy)) {
      if (permissions.documents.some((id) => !ids.has(id))) {
        context.addIssue({
          code: "custom",
          path: ["policy", caller, "documents"],
          message: "Grant document access only to declared document IDs.",
        });
      }
    }
  });
const response = z
  .strictObject({
    data: z.record(name, z.unknown()).nullable().optional(),
    errors: z
      .array(
        z.looseObject({
          message: name,
          path: z.array(z.union([name, z.number().int()])).optional(),
        }),
      )
      .min(1)
      .optional(),
    extensions: z.record(name, z.unknown()).optional(),
  })
  .refine((result) => result.data !== undefined || result.errors !== undefined);
export const indexMigrationFixtures = z.strictObject({
  formatVersion: z.literal(1),
  sdl: name,
  producers: z
    .record(
      name,
      z.strictObject({
        namespace: name,
        documentType: name,
        version,
        branch: name,
        traversal: name,
        collation: name,
        nulls: name,
        identity: name,
      }),
    )
    .optional(),
  cases: z.array(
    z
      .strictObject({
        operation: name,
        operationName: name.optional(),
        variables: z.record(name, z.unknown()),
        caller: z.strictObject({ id: name }),
        sources,
        response,
        stricterDenial: z
          .strictObject({ reason: z.string().trim().min(1), response })
          .optional(),
      })
      .refine((item) => Object.hasOwn(item.sources.policy, item.caller.id), {
        path: ["caller"],
        message:
          "Record the synthetic caller's drive and document permissions in sources.policy.",
      }),
  ),
});

export type IndexMigrationMapping = z.infer<
  typeof indexMigrationMappings
>["subgraphs"][number];
export type IndexMigrationFixtures = z.infer<typeof indexMigrationFixtures>;
