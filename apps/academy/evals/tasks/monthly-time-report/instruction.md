Account managers need a monthly activity report by client. For January’s 90 minutes and February’s 30, February should show 30, even if the analyst opens both client drives. Add `BillableMinutes` to the analytics dashboard, grouped by the work date on each entry. Count each entry once and remove a deleted timesheet’s contribution.

Finish the Switchboard analytics processor in `processors/time-report/`. The factory in `processors/switchboard.ts` runs once per client drive. Each `project/timesheet` belongs to a single drive and records `ADD_ENTRY` actions with `id`, `workDate` and `minutes`. The work date uses `YYYY-MM-DD` in UTC.

Keep the monthly query in `dashboard.ts`. It selects `BillableMinutes` with the `drive` dimension set to `ph/drive/<driveId>`. Both drives share the analytics store. Use the supplied `workDay` helper to convert dates if needed.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
