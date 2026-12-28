After we restarted the billing dashboard, a client’s 7.5 hours showed up as 15. Fix the processor that feeds the `billable_entries` table. It should keep one current row per timesheet entry, even if a batch runs twice or we rebuild from history. Corrections must replace the old minutes. Deleted or purged timesheets must disappear without changing another client’s time.

The dashboard reads each client's drive through `billableEntries` in `dashboard.ts`. Keep its query and the schema in `processors/billing/migrations.ts` intact. A row holds `document_id`, `entry_id` and `minutes`. Entry IDs are unique within a sheet. Two sheets can reuse an ID.

Fix the Switchboard processor in `processors/billing/`. Keep it registered through `processors/switchboard.ts`. The supplied `project/timesheet` model supports `ADD_ENTRY` and `CORRECT_MINUTES`. The dashboard must still work after clearing and replaying the processor.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
