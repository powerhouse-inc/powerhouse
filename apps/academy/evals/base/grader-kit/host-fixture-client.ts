import { GraphQLReactorClient } from "@powerhousedao/reactor-browser/graphql-client";
import { openSession } from "@renown/sdk/identity";
import type { Action, DocumentModelModule } from "document-model";
import { temporaryDir } from "./host-fixture-process.js";

export function localSession(url: string, home = temporaryDir()) {
  return openSession({
    label: "Depot",
    place: "home",
    interactive: false,
    dataDir: home,
    env: { HOME: home, PH_IDENTITY_HOME: home },
    target: { url: new URL(url).origin },
  });
}

export async function createInDrive(
  url: string,
  drive: string,
  name: string,
  model: DocumentModelModule,
  action: Action,
) {
  const session = await localSession(url);
  const client = new GraphQLReactorClient({
    url,
    realtime: false,
    signer: session.actionSigner,
    tokenProvider: (target) =>
      session.bearer(target ? { aud: target.aud } : {}),
    documentModels: [model],
  });
  try {
    const fresh = await client.newDocument(model.documentModel.global.id, {
      name,
      parentIdentifier: drive,
    });
    const { header } = await client.create(fresh, drive);
    await client.execute(header.id, "main", [action]);
    return await client.get(header.id);
  } finally {
    client.dispose();
  }
}
