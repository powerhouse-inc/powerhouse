import { PropagationMode, type IReactorClient } from "@powerhousedao/reactor";

export async function discardRound(
  client: IReactorClient,
  roundId: string,
): Promise<void> {
  const deletion = await client.write.deleteDocument(
    roundId,
    PropagationMode.Cascade,
  );
  await deletion.readable;
}
