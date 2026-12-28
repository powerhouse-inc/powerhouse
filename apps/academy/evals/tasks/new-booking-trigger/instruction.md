Our scheduling vendor repeats the last few bookings on every poll. Add a “New booking” trigger to the scheduling piece. A booking should start dispatch once, even when several bookings overlap the previous page or the worker restarts. New bookings must still come through. Include a test that reproduces the repeat delivery.

The package already registers `@dispatch/piece-scheduling` in `pieces/index.ts`. Finish `pieces/scheduling/new-booking.ts` and register the polling trigger in `pieces/scheduling/index.ts`. Use trigger name `new-booking`, display name `New booking`, and one required `feedUrl` text field.

Each call to `readBookings(feedUrl)` returns a local vendor page in ascending `sequence` order. A sequence is a positive integer unique to a booking. IDs are opaque. A page may be empty or repeat any number of earlier rows. Every unseen booking has a higher sequence than all earlier bookings. Return each new `{ id, sequence, address }` once, in order. Each workflow has its own persistent store. A worker can restart between completed polls.

Use `testing/polling.ts` to try consecutive polls with the same store. Add a Vitest test under `pieces/scheduling/` that calls the trigger's `run` method twice and detects a forgotten cursor on the second poll. The package must still build with `pnpm build`.
