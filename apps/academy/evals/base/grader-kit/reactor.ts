// In-memory reactor: a reactor with the project's document models and the
// drive model, on in-memory PGlite, without a signer. It creates drives and
// documents legacy-signed. A document made with a model's createDocument
// requires v2 signatures, so pass it through legacyDocument before addFile.
// stopReactor ends the reactor.
import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { withSignaturePolicy } from "@powerhousedao/shared/document-model";
import type { PHDocument } from "document-model";
import { documentModels } from "../../document-models/document-models.js";

export function startReactor() {
  return new ReactorClientBuilder()
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([
        driveDocumentModelModule as never,
        ...(documentModels as readonly never[]),
      ]),
    )
    .withCreateSignaturePolicy("legacy")
    .buildModule();
}

/** The document, legacy-signed, so this reactor accepts its unsigned actions. */
export function legacyDocument<D extends PHDocument>(document: D): D {
  return withSignaturePolicy(document, "legacy") as D;
}

export function stopReactor(
  built: Awaited<ReturnType<typeof startReactor>>,
): void {
  built.reactor.kill();
}
