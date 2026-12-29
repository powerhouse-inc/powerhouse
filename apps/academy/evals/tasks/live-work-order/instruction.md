Technicians keep a work order open while they’re on the road. If dispatch changes the appointment, the new time should appear without a refresh. Finish `watchWorkOrder(id, onChange)` so the screen follows Switchboard’s live updates. Ignore other jobs, stop listening when the screen closes and make sure an old job can’t overwrite the next one. We can’t poll on these connections.

Finish the export in `screen/watch.ts`. The screen in `screen/index.ts` calls it with a document ID. Pass each new `state.global.appointment` string for that work order to `onChange` once. Return a synchronous unsubscribe function. The screen calls it before switching jobs and on close.

Use the shared `graphql-ws` client from `dispatch()` in `screen/connection.ts`. The screen owns the connection. Use a subscription for `project/work-order` changes, including events that carry several documents. Don’t run separate queries or timers.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
