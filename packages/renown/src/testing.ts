/**
 * Test helpers for a host's door (node): a caller with a pseudonym of its
 * own, a session labelled as asked, the credential the pseudonym signed for
 * it, that credential's record in the store's data folder, and bearers that
 * carry it. Each caller has its own key and identity home, so no test reads
 * or writes the person's `~/.ph`.
 */
import {
  generatePrivateKey,
  IDENTITY_HOME_ENV,
  IDENTITY_KEY_ENV,
} from "@powerhousedao/shared/clis/identity";
import { credentialRecordId } from "@powerhousedao/shared/clis/credential-records";
import type { ISigner } from "@powerhousedao/shared/document-model";
import { createVerifiableCredentialJwt } from "did-jwt-vc";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toString } from "uint8arrays";
import { bearerAudienceOf } from "./bearer-audience.js";
import { DEFAULT_RENOWN_NETWORK_ID } from "./constants.js";
import { openSession, type SessionBearerOptions } from "./identity.js";
import type { PowerhouseVerifiableCredential } from "./types.js";

export interface TestCaller {
  /** The caller's pseudonym. */
  address: `0x${string}`;
  /** The session's label: what its credential names and `app.name` says. */
  label: string;
  /** Signs actions as the session. */
  signer: ISigner;
  credential: PowerhouseVerifiableCredential;
  /** The id of the credential's record in `dataDir`. */
  recordId: string;
  /** The caller's identity home (its session key); a test may remove it. */
  home: string;
  /**
   * A bearer of the session that carries its credential (`phCredential`),
   * naming the host `aud` (a URL or `host[:port]`), else the caller's `url`;
   * `aud: false` names none.
   */
  bearer(o?: SessionBearerOptions): Promise<string>;
  /**
   * A bearer as a 6.3 client mints it: no marker, no `aud`, no carried
   * credential. A host takes it as before (F3g), by the record.
   */
  legacyBearer(o?: { expiresIn?: number }): Promise<string>;
}

/**
 * A new caller acting in the store at `dataDir`: a fresh pseudonym, its
 * session `label` (default "test") and the session credential's record in
 * `dataDir`, so a host on that data folder accepts its bearer at once. With
 * `url`, its bearers name that host by default.
 */
export async function testCaller(o: {
  dataDir: string;
  label?: string;
  url?: string;
}): Promise<TestCaller> {
  const label = o.label ?? "test";
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ph-test-caller-"));
  const env = {
    [IDENTITY_HOME_ENV]: home,
    [IDENTITY_KEY_ENV]: `0x${Buffer.from(generatePrivateKey()).toString("hex")}`,
  };
  const session = await openSession({
    dataDir: o.dataDir,
    label,
    place: "home",
    interactive: false,
    target: { dataDir: o.dataDir },
    env,
  });
  const { credential } = session;
  const chainId = Number(credential.issuer.id.split(":")[3]);
  const signer = session.actionSigner;
  return {
    address: session.identity.address,
    label,
    signer,
    credential,
    recordId: credentialRecordId({
      address: credential.issuer.ethereumAddress,
      chainId,
      sessionDid: credential.credentialSubject.id,
    }),
    home,
    bearer: (b = {}) =>
      session.bearer({
        ...b,
        // By default the host's authority, as a client's target names it.
        ...(b.aud === undefined && o.url
          ? { aud: bearerAudienceOf(o.url) ?? o.url }
          : {}),
      }),
    legacyBearer: (b = {}) =>
      createVerifiableCredentialJwt(
        {
          sub: signer.app!.key,
          vc: {
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            type: ["VerifiableCredential"],
            credentialSubject: {
              chainId,
              networkId: DEFAULT_RENOWN_NETWORK_ID,
              address: session.identity.address,
            },
          },
        },
        {
          did: signer.app!.key,
          alg: "ES256",
          signer: async (data: string | Uint8Array) =>
            toString(
              await signer.sign(
                typeof data === "string"
                  ? new TextEncoder().encode(data)
                  : data,
              ),
              "base64url",
            ),
        },
        { expiresIn: b.expiresIn ?? 600 },
      ),
  };
}
