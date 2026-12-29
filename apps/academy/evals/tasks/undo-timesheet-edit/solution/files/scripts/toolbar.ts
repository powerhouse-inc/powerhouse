import type { IReactorClient } from "@powerhousedao/reactor";

export function toolbar(client: IReactorClient, timesheetId: string) {
  return {
    availability: () =>
      client.write.undoRedoAvailability(timesheetId, "global"),
    async undo() {
      const change = await client.write.undo(timesheetId, "global");
      await change.readable;
    },
    async redo() {
      const change = await client.write.redo(timesheetId, "global");
      await change.readable;
    },
  };
}
