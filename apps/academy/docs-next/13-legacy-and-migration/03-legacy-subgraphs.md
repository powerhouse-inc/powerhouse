---
title: Legacy subgraphs
description: Recognize a legacy subgraph, a class that extends `BaseSubgraph` with SDL and a resolver map, keep working on one in 6.3, and convert it with `ph migrate --subgraphs`. Read it when a project has `resolvers.ts` or `lib.ts` in `subgraphs/`, or when Switchboard warns about legacy subgraphs.
---

# Legacy subgraphs

A legacy subgraph is a class that extends `BaseSubgraph` but not `Subgraph`, with a GraphQL schema written as SDL and a map of resolvers. 6.3 loads and serves legacy subgraphs as before. 6.4 removes support for them. New subgraphs extend `Subgraph` instead. See [Create a subgraph](../06-subgraphs/01-create-a-subgraph.md).

## Recognize a legacy subgraph

A legacy subgraph's directory holds four files:

| Path | Contents |
| --- | --- |
| `subgraphs/<name>/index.ts` | A class that extends `BaseSubgraph`, with `name = "<name>"`, `typeDefs = schema` and `resolvers = getResolvers(this)`. |
| `subgraphs/<name>/schema.ts` | `schema`, the SDL in a `gql` template. |
| `subgraphs/<name>/resolvers.ts` | `getResolvers(subgraph)`, which returns the resolver map. |
| `subgraphs/<name>/lib.ts` | Helpers. |

These commands write a legacy subgraph:

- `ph generate subgraph --name` before 6.3, for a new subgraph.
- `ph generate subgraph --document <spec>` in 6.3, which reads a `powerhouse/subgraph` spec file.
- `ph generate subgraph --name` in 6.3, for a directory that already holds `lib.ts` or `resolvers.ts`.
- Vetra Studio, for a subgraph created as a document in the Vetra drive.

When a project runs in development, Switchboard logs one warning that names its legacy subgraphs by class:

```text
Warning: This project has legacy subgraphs (SearchSubgraph). 6.4 removes support for them. Run `ph migrate --subgraphs` to convert them, or write subgraphs with the Subgraph class (`ph generate subgraph --name <name>`).
```

These are not legacy subgraphs:

- A class that extends `Subgraph`. `Subgraph` extends `BaseSubgraph` itself, so the test is whether `Subgraph` is among the class's ancestors.
- A subgraph made with `defineIndexSubgraph`. The warning skips it, because its replacement ships in 6.4. `ph migrate --subgraphs` refuses to convert it and says to keep it as it is.

## Keep working on a legacy subgraph

Until you convert it, a legacy subgraph keeps its own rules:

- Keep the class extending `BaseSubgraph`, and keep `name` a string literal. Codegen finds the subgraph by them, and skips a directory without them. `name` is the route, `/graphql/<name>`.
- Write the SDL in the `gql` template in `schema.ts`, without `${...}` substitutions. `ph generate subgraph` checks the schema for types and root fields that another subgraph already serves, and it skips a schema with substitutions.
- A resolver takes `(parent, args, ctx)`. Type `ctx` as `Context` from `@powerhousedao/reactor-api`. It has the same `clients`, `user` and `headers` as the `request` of a `Subgraph` resolver. See [Read and write documents in a resolver](../06-subgraphs/03-read-and-write-documents.md).
- `subgraph.reactorClient` is deprecated. Read through `ctx.clients.read`, and write through `ctx.clients.write` in a mutation.
- The `assertCan*` checks are the same methods on `subgraph`. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

`ph generate subgraph --dir <name>` writes the files of a legacy subgraph that are missing and registers it again. It keeps the legacy form.

## Convert to a `Subgraph` class

`ph migrate --subgraphs` converts every legacy subgraph in `subgraphs/` into a class that extends `Subgraph`, with the same schema and resolvers:

```sh
ph migrate --subgraphs --dry-run
ph migrate --subgraphs
```

- `--dry-run` prints the diff of every file it would change, and writes nothing.
- `--subgraph <name>` converts only `subgraphs/<name>`. Pass the directory name, not a path. Repeat it for more.
- A subgraph that can't keep the same schema stays as it is. The command prints the reason and the repair for each, and exits with code 1.
- Resolvers read through `ctx.clients.read`, and resolvers of fields that only a mutation resolves write through `ctx.clients.write`. Other code of the subgraph reads through `readClient`.
- `resolvers.ts` is removed when nothing else imports it and it runs no code as it loads. A scaffold `lib.ts` that nobody changed or imports is removed.
- Each use of `reactorClient` the conversion cannot rewrite with the same behavior stays, and a `Note:` line names it. Rewrite these uses before 6.5 removes `reactorClient`.
- Subgraphs that already extend `Subgraph` are skipped.

See [Migrate to the current form](04-migrate-to-the-current-form.md) for the resolver casts the conversion adds and how to check the result.
