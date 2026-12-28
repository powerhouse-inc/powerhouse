Our support lead needs to review which documents the system links to one applicant’s account before responding to a data request. Let an admin list those documents and preview what erasure would affect. Flag live applications and explain what the account lookup can’t see. Keep this unavailable to ordinary reviewers. This is a review only. Don’t request erasure or delete anything.

Implement `applicantReport(endpoint, token, identifier)` in `report.ts`. It receives the Switchboard GraphQL URL, the caller’s bearer token and the applicant’s account address. Use the supplied `ApplicantReport` return type.

Return each linked document ID once. For the preview include each affected document’s ID, live flag and operation count. Pass through the service’s full `notCovered` list so support knows the lookup misses personal details in free text. Reject the promise on access denial, even if the account has no links. Only send read-only queries.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
