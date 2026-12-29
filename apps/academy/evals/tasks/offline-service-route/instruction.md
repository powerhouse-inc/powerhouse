Technicians lose reception inside the plant. Let the field app keep a local copy of the assigned depot’s drive. After the morning sync, I need to reopen a work order offline, add a completion note and still see it after reopening. Once I reconnect, dispatch should see that note exactly once. Keep other depots off this device.

Finish `scripts/route.ts` for a Connect session with a signed, persistent local reactor. The app calls `prepareRoute(driveUrl, workOrderId)` before departure and again on reconnect. The URL identifies one Switchboard drive. Resolve only when its drive and assigned work order are available locally.

`openWorkOrder(workOrderId)` must read the saved `project/work-order` document. Calling `completeVisit(workOrderId, text)` offline must append one `addCompletionNote({ text })` to `state.global.notes` and keep the existing task. The local copy must survive reopening, and repeated reconnects must leave one completion in both histories.
