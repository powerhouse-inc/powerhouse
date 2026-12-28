An import can report “done” even when one invoice line was rejected. Fix the GraphQL import summary. While Switchboard is working, show Pending. When it finishes, show the outcome for each CSV row in order, including the reason for a rejection. If the whole job fails, show the job error and don’t claim any line was saved.

Fix `importSummary(endpoint, jobId)` in `summary.ts`. The billing screen calls it once per refresh. The endpoint is Switchboard’s reactor GraphQL URL (`/graphql/r`). Keep the `ImportSummary` return type and return the current status without waiting for a later one.

The signed importer in `importer.ts` submits one action per parsed CSV row in a single job. Use the job’s original rejection messages and job error. Leave the importer and invoice model unchanged.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
