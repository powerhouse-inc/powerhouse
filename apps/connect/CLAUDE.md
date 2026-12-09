# Connect

## Runtime configuration
Connect reads all its runtime settings from a single `powerhouse.config.json`
(fetched once at boot, no env vars in the SPA). To **add or change a
`connect.*` config field**, follow "Runtime config fields" in
[`CUSTOMIZING.md`](./CUSTOMIZING.md#runtime-config-fields) — the TS
types/defaults and the two committed `*.schema.json` files must stay in
lockstep, which means rebuilding `@powerhousedao/shared` +
`@powerhousedao/builder-tools` and running `pnpm tsx scripts/emit-schemas.ts`.
The operator-facing side, including the ways to set a value and the
deploy-time env, is
[Connect runtime config](../academy/docs-next/08-connect/09-runtime-config.md).
How the built file is merged and how Connect reads it at boot is in
[`RUNTIME-CONFIG.md`](./RUNTIME-CONFIG.md).
