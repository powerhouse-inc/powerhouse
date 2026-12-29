import type { IReactorClient } from "@powerhousedao/reactor";

export async function startFromTemplate(
  client: IReactorClient,
  driveId: string,
  templateId: string,
  destinationId: string,
  _clientName: string,
): Promise<void> {
  const template = await client.read.drives.getNode(driveId, templateId);
  const folder = await client.write.drives.addFolder(
    driveId,
    template.name,
    destinationId,
  );
  await folder.readable;
}
