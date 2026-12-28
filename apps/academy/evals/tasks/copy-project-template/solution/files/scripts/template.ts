import type { IReactorClient } from "@powerhousedao/reactor";

export async function startFromTemplate(
  client: IReactorClient,
  driveId: string,
  templateId: string,
  destinationId: string,
  clientName: string,
): Promise<void> {
  const { drives } = client.read;
  const template = await drives.getNode(driveId, templateId);
  const copy = await client.write.drives.copyNode(
    driveId,
    templateId,
    destinationId,
  );
  await copy.readable;

  async function child(parent: string, name: string) {
    let cursor: string | undefined = "";
    while (cursor !== undefined) {
      const page = await drives.listNodes(driveId, parent, {
        cursor,
        limit: 100,
      });
      const match = page.results.find((node) => node.name === name);
      if (match) return match.id;
      cursor = page.nextCursor;
    }
    throw new Error(`Missing ${name} under ${parent}`);
  }

  const folder = await child(destinationId, template.name);
  const brief = await child(folder, "Kickoff brief");
  const name = `${clientName} kickoff`;
  const rename = await client.write.drives.renameNode(driveId, brief, name);
  await rename.readable;
}
