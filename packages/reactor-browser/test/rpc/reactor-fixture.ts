import {
  ReactorBuilder,
  ReactorClientBuilder,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { createP256Signer } from "../utils/p256-signer.js";

export type InMemoryReactor = {
  client: IReactorClient;
  dispose: () => Promise<void>;
};

export async function createInMemoryReactorClient(
  models: DocumentModelModule[] = [],
): Promise<InMemoryReactor> {
  const module = await new ReactorClientBuilder()
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([
        driveDocumentModelModule,
        ...models,
      ]),
    )
    .withSigner(await createP256Signer())
    .buildModule();
  return {
    client: module.client,
    dispose: async () => {
      await module.reactor.kill().completed;
    },
  };
}
