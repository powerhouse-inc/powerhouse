import type { IReactorClient } from "@powerhousedao/reactor";

type PacketDrive = Pick<IReactorClient["read"]["drives"], "listNodes">;

export function packetBuilder(drives: PacketDrive) {
  return {
    async listProposalIds(driveId: string): Promise<string[]> {
      const page = await drives.listNodes(driveId, null, {
        cursor: "",
        limit: 20,
      });
      return page.results
        .filter(
          (node) =>
            node.kind === "file" &&
            "documentType" in node &&
            node.documentType === "project/proposal",
        )
        .map((node) => node.id);
    },
  };
}
