import type { IReactorClient } from "@powerhousedao/reactor";

export function toolbar(_client: IReactorClient, _timesheetId: string) {
  return {
    availability() {
      return Promise.resolve({ canUndo: false, canRedo: false });
    },
    async undo() {},
    async redo() {},
  };
}
