An unassigned reviewer can read a private summary if a colleague forwards the email link. The dashboard already blocks them. The email uses the proposal’s short name, and the dashboard uses its ID. Fix the existing `proposal(idOrSlug)` GraphQL query so both links enforce the same read access. Return `FORBIDDEN` before fetching private details for a denied caller. Keep both links working for assigned reviewers and admins.

The resolver lives in `subgraphs/proposals/index.ts`. Keep it registered in `subgraphs/index.ts`. Both clients call `proposal(idOrSlug: String!) { id title summary }` and expect the canonical document ID. The host provides the caller and document permissions. You can resolve an identifier before checking access, but a denial must leave the proposal unread.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
