import type { IReactorClient } from "@powerhousedao/reactor";

type PacketDrive = Pick<IReactorClient["read"]["drives"], "listNodes">;

export function packetBuilder(drives: PacketDrive) {
  return {
    async listProposalIds(driveId: string): Promise<string[]> {
      const ids = new Set<string>();
      let cursor: string | undefined = "";
      while (cursor !== undefined) {
        const page = await drives.listNodes(driveId, undefined, {
          cursor,
          limit: 20,
        });
        for (const node of page.results) {
          if (
            node.kind === "file" &&
            "documentType" in node &&
            node.documentType === "project/proposal"
          ) {
            ids.add(node.id);
          }
        }
        cursor = page.nextCursor;
      }
      return [...ids];
    },
  };
}
