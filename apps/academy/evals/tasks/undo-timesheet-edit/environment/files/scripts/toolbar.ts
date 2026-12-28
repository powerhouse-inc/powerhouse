import type { IReactorClient } from "@powerhousedao/reactor";

export function toolbar(client: IReactorClient, timesheetId: string) {
  return {
    async availability() {
      return { canUndo: false, canRedo: false };
    },
    async undo() {},
    async redo() {},
  };
}
