Applicants keep landing in the internal review workspace. Ship an applicant portal at `/apply` and a staff portal at `/review` from the same package. Give each the supplied branding and navigation. Only the staff app should load the scoring tools and route. Preserve proposal deep links under both base paths and keep the existing server permission checks in place.

The existing `apply` and `review` profiles run on ports 3821 and 3822. Keep both runnable together with `ph run <host> dev` and give each build its own output directory. Each profile has its own supplied routes folder and a favicon at `hosts/<host>/icon.svg`.

- **Grant applications** at `/apply` should list **My proposals**.
- **Grant review** at `/review` should list **Review queue** and **Scoring**.

In both portals, a proposal link opens `/proposals/<id>` under that portal's base path. Keep the supplied pages, with the core Connect header. The staff tools use the built-in `@powerhousedao/connect/plugins/workflows` plugin and the provided `/scoring` page. Both must be absent from the applicant app, even on a direct visit. Keep the access check in `server/scores.ts` intact.
