A reviewer searching this round for “solar” sees projects from a different round and titles they can’t open. Fix `searchProposals(roundId, text)` using our existing search index. Return matching proposals in the selected round that the current reviewer can read. A reviewer with no matches should see an empty list.

The query in `subgraphs/search/index.ts` takes two strings and returns `{ id title }` for each result. Keep the case-insensitive title search and the registration in `subgraphs/index.ts`.

Each round is a document drive. A proposal belongs to the round when it has a file node in that drive. The `ProposalIndex` processor stores titles for all rounds in one table. Keep the index as supplied. Filter its results for the current caller, including admins who can open all proposals.

The host checks document permissions live. Reviewers must still get their matches when the `readable-documents` projection is unavailable.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
