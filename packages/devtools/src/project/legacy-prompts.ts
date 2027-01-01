/** What DevTools gives a user to paste into a coding agent. Each prompt was
 * checked sentence by sentence against `ph migrate` and tried by agents in
 * legacy projects: change the wording only with the command's behaviour in
 * hand. `legacy-prompts.node.test.ts` checks that the output they quote
 * still exists. */

const CONTEXT = `Run commands from the project root; without \`ph\` on the PATH, use \`pnpm exec ph-cli\` or \`npx ph-cli\`.`;

export function indexSubgraphPrompt(folder: string, preview: string): string {
  return [
    `Review the removed defineIndexSubgraph usage in \`${folder}/\` and the other index subgraphs in this package. Run \`${preview}\` from the package root.`,
    "Read the fields and diagnostics in the powerhouse.index-migration report. Identify each source, document ID, drive, access rule, order, bound and output column. Keep the exported class names and GraphQL contract.",
    "Use the previous release in isolation to record the canonical SDL and synthetic caller cases, including saved queries and workflow requests. Never use production data or credentials.",
    "Stage reviewed model plans and Subgraph classes using schema.indexQueries outside discovery. Run the preview again with `--index-mappings ./migration/indexes.json`. Explain any missing proof or refusal. A mapping cannot override a failed check.",
    'Show me the diff and the planDigest only for a ready report with schema and operations both passed. Apply only an authorized plan with `ph migrate --subgraphs --json --index-mappings ./migration/indexes.json --expect-plan "$planDigest"`. Verify that a repeat is unchanged and check the release baseline before deploying.',
  ].join("\n\n");
}

const BEFORE = [
  `Steps (don't ask me first; stop only where this prompt says to):`,
  `1. If git shows uncommitted changes, stop and tell me.`,
  `2. Run the type check, the tests and the linter (\`npm run tsc\`, \`npm test\`, \`npm run lint\` in a generated project) and note what already fails. That is not yours to fix.`,
];

const UNEXPECTED = `   - Anything else, such as a non-zero exit after \`converted\`, restored files, or advice to run \`ph migrate <version>\` (it upgrades every Powerhouse package) or to install dependencies: stop and tell me what it printed.`;

const FIX_WHAT_BROKE = `Fix what the conversion broke, including lint and formatting, only in the files it changed. Change a test only where an import or a name moved; if one fails for another reason, tell me rather than changing what it asserts.`;

const REPORT = `Finish when step 4 shows no failure that step 2 did not, or when what remains needs me. Then list: the commands you ran and their results, what each note required, the files you edited by hand, what failed before you started, the decisions you need from me, and what is not proven.`;

export function documentModelPrompt({
  folder,
  type,
  command,
}: {
  folder: string;
  type: string;
  command: string;
}): string {
  return [
    `Use the \`ph\` CLI to convert the legacy document model in \`${folder}/\` (document type \`${type}\`) to one declared with \`defineDocumentModel\`. Stored documents and the code that imports it depend on its state, operations, inputs and errors, so they must stay the same.`,
    "",
    `${CONTEXT} \`ph migrate --help\` says which files the conversion writes and where the names the generated code exported go. Where this project's AGENTS.md or skills describe the legacy layout (\`gen/\`, \`src/reducers/\`, editing the model through reactor-mcp), follow this prompt instead.`,
    "",
    ...BEFORE,
    `3. Run \`${command}\`.`,
    `   - Success is exit 0 with \`converted ... every version keeps its definition\`. Read each \`Note:\` line. Changed stored names of modules and operations are expected, since action types stay the same. An input field that can now be undefined needs a reducer change that keeps behaviour.`,
    `   - \`not converted\`, with a repair line under each reason: apply the repair and run the command again only if it edits this model's code, or a file in this project that imports it, in a way nothing else can observe. Otherwise stop and tell me, for example for a rename, \`--rename-conflicting-types\`, \`ph generate\`, the document model editor, rewriting the model, or leaving it as it is. Stop too if the same refusal returns.`,
    UNEXPECTED,
    `4. Run \`ph model check\` and the checks from step 2 again. ${FIX_WHAT_BROKE}`,
    "",
    `Limits: change only this model, the files that import it and what the command writes; tell me about anything else. A temporary test that runs the same actions through the old reducer, taken from git, and the converted one is welcome; remove it and tell me what it showed. Leave everything uncommitted: no commit, stash or reset.`,
    "",
    `${REPORT} Nothing replays stored documents against the converted model, and the command rewrites imports in this project only, so code outside it that imports a file or a name the conversion moved will break.`,
  ].join("\n");
}

export function subgraphPrompt({
  folder,
  command,
}: {
  folder: string;
  command: string;
}): string {
  return [
    `Use the \`ph\` CLI to convert the legacy subgraph in \`${folder}/\` to a class that extends \`Subgraph\` from \`@powerhousedao/reactor-api\` and declares its schema in \`static getSchema\`. Clients depend on its name, its GraphQL schema and what each resolver returns, so they must stay the same.`,
    "",
    `${CONTEXT} \`ph migrate --help\` says which files the conversion writes. Where this project's AGENTS.md or skills say to keep the class extending \`BaseSubgraph\`, or never to write a subgraph by hand, follow this prompt instead.`,
    "",
    ...BEFORE,
    `3. Run \`${command}\`.`,
    `   - Success is exit 0 with \`converted ... it serves the same schema\`, compared sorted, so the order of fields may change. Read each \`Note:\` line. The resolvers are now members of the class in \`index.ts\`. If they came from another file, usually \`resolvers.ts\`, the old map stays there and \`index.ts\` still imports it: leave that file and edit the class.`,
    `   - Resolver calls whose types disagree with the schema are cast under a \`// ph migrate:\` comment and listed. Remove a cast and its comment only when correcting the declared types makes the call compile; an added \`!\` or \`as\` is still a cast, and one fix can reveal another error at the same call. If it needs a change in what runs or in the schema, leave the cast.`,
    `   - \`not converted\`, with a repair line under each reason: apply the repair and run the command again only if it edits this subgraph's code in a way no client can observe. Otherwise stop and tell me, for example for a renamed type or field, a changed route, or a repair that says to convert it by hand or to leave it as it is. Stop too if the same refusal returns.`,
    UNEXPECTED,
    `4. Run \`ph model check\`, which should now list the subgraph by name, and the checks from step 2 again. ${FIX_WHAT_BROKE} If the tests still call the old resolver map, they prove nothing about the class: tell me rather than rewriting them.`,
    "",
    `Limits: change only this subgraph, the files that import it and what the command writes; tell me about anything else. A temporary test that runs the same queries through the old resolver map, taken from git if the conversion removed it, and the class is welcome (\`new <Class>({} as never)\` gives an instance with \`typeDefs\` and \`resolvers\`); remove it and tell me what it showed. Leave everything uncommitted: no commit, stash or reset.`,
    "",
    `${REPORT} Also list the casts you removed and the ones you left. The command never calls a resolver, so only tests show that the results are the same.`,
  ].join("\n");
}

/** For a subgraph that is an object with `typeDefs` and `resolvers`, which
 * `ph migrate` refuses: the agent writes the class by hand. */
export function plainObjectSubgraphPrompt({
  folder,
}: {
  folder: string;
}): string {
  return [
    `Convert the legacy subgraph in \`${folder}/\`, an object with \`typeDefs\` and \`resolvers\`, to a class that extends \`Subgraph\` from \`@powerhousedao/reactor-api\` and declares its schema in \`static getSchema\`. Clients depend on its name, its GraphQL schema and what each resolver returns, so they must stay the same.`,
    "",
    `${CONTEXT} \`ph migrate\` converts only classes and refuses this directory with \`index.ts exports no subgraph class\`, so write the class by hand. Where this project's AGENTS.md or skills say never to write a subgraph by hand, follow this prompt instead.`,
    "",
    ...BEFORE,
    `3. If anything in the project passes the object to \`registerSubgraphInstance\`, stop and tell me: that has no conversion yet. Otherwise write the class in place of the object, from the example in the JSDoc of \`Subgraph\` in \`node_modules/@powerhousedao/reactor-api/dist/index.d.mts\`: the same name in \`static subgraphName\`; types built with \`ph\` from \`document-model\` (\`ph.object\`, \`ph.input\`, \`ph.enum\`, \`ph.ref\`, \`ph.list\`, \`{ required: true }\` for \`!\`), descriptions included; one \`schema.query\`, \`schema.mutation\` or \`schema.field\` per field, whose \`resolve\` receives \`{ parent, args, request, info, subgraph }\` (\`request\` was \`context\`) and calls the existing resolver function. If part of the old schema has no counterpart, stop and tell me. Then show with a temporary test that the class's schema equals the old \`typeDefs\` when both are printed sorted, and tell me that a host serves the subgraph once \`subgraphs/index.ts\` exports its directory.`,
    `4. Run \`ph model check\`, which should now list the subgraph by name, and the checks from step 2 again. ${FIX_WHAT_BROKE}`,
    "",
    `Limits: change only this subgraph and the files that import it; tell me about anything else. A temporary test that runs the same queries through the old resolver map and the class is welcome; remove it and tell me what it showed. Leave everything uncommitted: no commit, stash or reset.`,
    "",
    `${REPORT} Only tests show that the results are the same.`,
  ].join("\n");
}
