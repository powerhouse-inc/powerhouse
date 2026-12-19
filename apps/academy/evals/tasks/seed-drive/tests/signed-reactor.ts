// In-memory reactor with a v2 signer, as Switchboard has one. The grader kit's
// startReactor has no signer, so it refuses a document that a model's
// createDocument builds; this one accepts it and a read.newDocument document
// alike. The key is a fresh P-256 key, named by its did:key.
import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  actionSignerIdentity,
  signActionV2,
  type ISigner,
} from "@powerhousedao/shared/document-model";
import { documentModels } from "../document-models/document-models.js";

const ECDSA = { name: "ECDSA", hash: "SHA-256" } as const;
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58(bytes: Uint8Array): string {
  let n = bytes.reduce((value, byte) => value * 256n + BigInt(byte), 0n);
  let out = "";
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** did:key of a compressed P-256 public key (multicodec 0x1200). */
async function didKey(publicKey: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
  const x = raw.subarray(1, 33);
  const prefix = (raw[64]! & 1) === 0 ? 0x02 : 0x03;
  return `did:key:z${base58(new Uint8Array([0x80, 0x24, prefix, ...x]))}`;
}

async function createSigner(): Promise<ISigner> {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const sign = async (data: Uint8Array) =>
    new Uint8Array(
      await crypto.subtle.sign(ECDSA, keys.privateKey, data as BufferSource),
    );
  const signer: ISigner = {
    app: { name: "eval-grader", key: await didKey(keys.publicKey) },
    publicKey: keys.publicKey,
    sign,
    async verify(data, signature) {
      const valid = await crypto.subtle.verify(
        ECDSA,
        keys.publicKey,
        signature as BufferSource,
        data as BufferSource,
      );
      if (!valid) throw new Error("Invalid signature");
    },
    signAction: (action, target) =>
      signActionV2({
        action,
        target,
        signer: actionSignerIdentity(signer),
        sign,
        previousStateHash: action.context?.prevOpHash ?? "",
      }),
  };
  return signer;
}

export async function startSignedReactor() {
  return new ReactorClientBuilder()
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([
        driveDocumentModelModule as never,
        ...(documentModels as readonly never[]),
      ]),
    )
    .withSigner(await createSigner())
    .buildModule();
}
