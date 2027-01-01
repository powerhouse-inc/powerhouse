import {
  array,
  boolean,
  flag,
  multioption,
  option,
  optional,
  positional,
  string,
} from "cmd-ts";
import { DEFAULT_RENOWN_URL, LEGACY_RENOWN_URL } from "../constants.js";
import { debugArgs } from "./common.js";

const versionDescription =
  "The version to migrate to. Accepts a valid semver version or `staging`, `dev`, `next`, `latest`. Defaults to the release channel of the project's installed Powerhouse packages.";

export const migrateArgs = {
  versionPositional: positional({
    type: optional(string),
    displayName: "version",
    description: versionDescription,
  }),
  version: option({
    long: "version",
    short: "v",
    type: optional(string),
    description: versionDescription,
  }),
  force: flag({
    type: optional(boolean),
    long: "force",
    short: "f",
    description:
      "Run migrate from the bundled codegen even if the target version cannot be resolved from the npm registry or differs from the installed ph-cli version.",
  }),
  subgraphs: flag({
    type: optional(boolean),
    long: "subgraphs",
    description:
      "Convert every legacy subgraph under subgraphs/ into a `Subgraph` class, keeping its schema and resolvers. Each resolver becomes a member of the subgraph class that getSchema calls directly. Resolvers read through ctx.clients.read, resolvers of fields only a mutation reaches write through ctx.clients.write, and other code reads through readClient; each reactorClient use with no faithful rewrite stays and is listed. A separate resolver factory module that nothing else imports and that runs no code as it loads moves into index.ts and is removed, with its imports where index.ts imported it; any other stays loaded in its original order. An untouched scaffold lib.ts that nothing imports is removed. Other files that import the subgraph's SDL get it from schema-sdl.ts. Subgraphs that are already `Subgraph` classes are skipped. For the removed defineIndexSubgraph API, run --subgraphs --dry-run --json first. All legacy index fields in the package need verified source mappings, schema and operation parity before migration can write them. An unproven conversion exits 1 with a repair. The project's tsc then checks the converted resolvers against the schema they serve: each call it rejects, because the resolver's own types disagree with the schema, is cast with a ph migrate comment so it runs as before and the project compiles, and is listed to fix. Upgrades no dependencies and regenerates nothing else.",
  }),
  json: flag({
    type: optional(boolean),
    long: "json",
    description:
      "With --subgraphs or --subgraph, write a single powerhouse.index-migration report to stdout. Use --dry-run first and pass its planDigest with --expect-plan to apply a managed change. Save both reports outside the package. Redirecting apply output to a new file inside the package changes the reviewed inputs.",
  }),
  indexMappings: option({
    type: optional(string),
    long: "index-mappings",
    description:
      "With --subgraphs or --subgraph, check a package-relative JSON file of reviewed candidates, column mappings and prior-release parity fixtures. Keep candidates outside subgraphs/ until apply. PH_INDEX_MIGRATION_TIMEOUT_MS sets the staged definition load timeout (default 300000 ms).",
  }),
  expectPlan: option({
    type: optional(string),
    long: "expect-plan",
    description:
      "Apply only the reviewed subgraph migration plan with this digest. A changed plan is blocked. Repeat an applied migration to verify that it is unchanged.",
  }),
  strictResolvers: flag({
    type: optional(boolean),
    long: "strict-resolvers",
    description:
      "With --subgraphs or --subgraph: leave the resolver calls tsc rejects without a cast, so the project does not compile until each resolver's types agree with the schema. They are listed either way.",
  }),
  subgraph: multioption({
    type: array(string),
    long: "subgraph",
    description:
      "Convert only the legacy subgraph in this directory of subgraphs/. Repeat it for more directories. Implies --subgraphs.",
    defaultValue: () => [],
  }),
  documentModels: flag({
    type: optional(boolean),
    long: "document-models",
    description:
      "Convert every legacy document model into one written with defineDocumentModel, keeping each version's definition, reducers and exported names. A model without <name>.json is read from its latest v<N>/gen/document-model.ts. Per version, definition.ts declares the state and inputs, modules/ holds the operations and version.ts lists them; index.ts, schema.ts and names.ts export the names the generated code exported. family.ts materializes every version, and the model's index.ts exports the family and the latest version's names. The custom code of src/ moves into the version's directory. The generated code, src/ and <name>.json are removed, imports of removed files are rewritten, and the document-models barrels are regenerated. A model that cannot keep the same definition, or one without generated code, such as a model written by hand, is left as it is, with the reason. A model written with defineDocumentModel whose operations declare errors in the record form (errors: { Name: {…} }) has them rewritten to ph.error declarations in the errors.ts beside each version's definition (v<N>/errors.ts), keeping each error's id, code and description. Upgrades no dependencies.",
  }),
  documentModel: multioption({
    type: array(string),
    long: "document-model",
    description:
      "Convert only the legacy document model in this directory of the document models directory. Repeat it for more directories. Implies --document-models.",
    defaultValue: () => [],
  }),
  renameConflictingTypes: flag({
    type: optional(boolean),
    long: "rename-conflicting-types",
    description:
      "With --document-models or --document-model: rename a model type that has the name of a scalar, such as Address, by prefixing the model's name (InvoiceAddress), instead of refusing the model. The GraphQL type name changes; the TypeScript name the model's compat exports keeps the old name.",
  }),
  identity: flag({
    type: optional(boolean),
    long: "identity",
    description:
      "Run only the identity step, which `ph migrate` runs first: withdraw at Renown the logins a project and Studio's agent kept before Powerhouse 6.4 and remove them (the switchboard's own key stays), remove the owner claim, the preview's trusted keys and the dead identity settings, write .ph/.gitignore, summarise and remove a 6.3 host's record of unsigned writes, and report who administers the host. A second run has nothing to do. With --dry-run it asks nothing and writes nothing.",
  }),
  renownUrl: option({
    type: optional(string),
    long: "renown-url",
    description: `The Renown asked first to withdraw the logins from before 6.4, an http: or https: URL. Defaults to ${LEGACY_RENOWN_URL}, where \`ph login\` logged in before 6.4; no environment variable sets it. A Renown that never held a login is no proof it is gone, so the step then asks the read models of ${LEGACY_RENOWN_URL}, ${DEFAULT_RENOWN_URL} and PH_CONNECT_RENOWN_URL (in the environment or the project's .env; 6.3's \`ph login\` logged in there), and withdraws the login at the one that holds it.`,
  }),
  dryRun: flag({
    type: optional(boolean),
    long: "dry-run",
    description:
      "Print the diff of every file the migration would add, change or delete, and write nothing. It lists the installs and the other steps it would run instead of running them.",
  }),
  ...debugArgs,
};
