import type {
  AuthSubject,
  ISigner,
} from "@powerhousedao/shared/document-model";

export function authSubjectFromSigner(signer: ISigner): AuthSubject {
  return { address: signer.user?.address, key: signer.app?.key };
}
