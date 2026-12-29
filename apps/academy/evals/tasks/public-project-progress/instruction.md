The client website can fetch JSON but doesn’t use GraphQL. Add `GET progress/:projectId` to the project package’s HTTP API. Return `completed` and `total` for the project’s published milestones only. The website runs behind a path prefix, and updates to the package must leave the endpoint working. Never include internal milestone names or notes.

Add the route to `ProgressSubgraph` in `subgraphs/progress/index.ts`. Use the supplied `milestones` view in `subgraphs/progress/milestones.ts`. Each row has one `projectId`, a publication flag and a completion flag.

Visitors have no bearer token, even when Switchboard authentication is enabled. Respond with JSON and HTTP 200. Return exactly `{ "completed": 0, "total": 0 }` for a project with no published rows. Keep the same URL when the package reloads with new data.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
