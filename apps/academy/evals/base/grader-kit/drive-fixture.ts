import { createRequire } from "node:module";
import {
  ReactorBuilder,
  ReactorClientBuilder,
  type IReactorClient,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { ISigner } from "@powerhousedao/shared/document-model";
import { documentModels } from "../../document-models/document-models.js";

export async function createDriveSigner(): Promise<ISigner> {
  const project = createRequire(import.meta.url);
  const cli = createRequire(
    project.resolve("@powerhousedao/ph-cli/package.json"),
  );
  const { MemoryKeyStorage, RenownCryptoBuilder, RenownCryptoSigner } =
    await import(cli.resolve("@renown/sdk/crypto"));
  const identity = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();

  return new RenownCryptoSigner(identity, "drive-evals");
}

export async function startDriveReactor(
  builder = new ReactorBuilder(),
  signer?: ISigner,
) {
  return new ReactorClientBuilder()
    .withReactorBuilder(
      builder.withDocumentModelSources([
        driveDocumentModelModule,
        ...documentModels,
      ]),
    )
    .withSigner(signer ?? (await createDriveSigner()))
    .buildModule();
}

export async function createDrive(client: IReactorClient, name: string) {
  const drive = await client.write.drives.create({ global: { name } });
  await drive.readable;
  return drive.documentId;
}

export async function addFolder(
  client: IReactorClient,
  driveId: string,
  name: string,
  parent?: string,
) {
  const folder = await client.write.drives.addFolder(driveId, name, parent);
  await folder.readable;
  return folder.nodeId;
}

export async function addFile(
  client: IReactorClient,
  driveId: string,
  type: string,
  name: string,
  parent?: string,
) {
  const document = await client.read.newDocument(type, { name });
  const file = await client.write.drives.addFile(driveId, document, parent);
  await file.readable;
  return file.documentId;
}
