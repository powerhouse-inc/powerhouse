import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import {
  buildAndSignCredential,
  type SignCredentialTypedData,
} from "../src/credential.js";
import {
  CREDENTIAL_ROUTES,
  enrolCredential,
} from "../src/credential-enrolment.js";

// G4 runs both ways: a next.8 client signs the request's origin, which a host
// on 6.4.0-next.7 or older leaves out of the typed data, so it recovers
// another signer and refuses as if someone else had signed. The client says
// the host may be older than it.

const ACCOUNT = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
);
const signTypedData: SignCredentialTypedData = (args) =>
  ACCOUNT.signTypedData(args as Parameters<typeof ACCOUNT.signTypedData>[0]);

/** A host that hands out a challenge and answers the enrolment as told. */
function hostAnswering(status: number, error: string): typeof fetch {
  return (input) => {
    const url = String(input);
    if (url.endsWith(CREDENTIAL_ROUTES.challenge)) {
      return Promise.resolve(
        Response.json({
          host: "did:key:zOlderHost",
          nonce: "nonce-1",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      );
    }
    return Promise.resolve(Response.json({ error }, { status }));
  };
}

async function credential() {
  return buildAndSignCredential({
    signTypedData,
    address: ACCOUNT.address,
    chainId: 1,
    app: "enrolment-test",
    appId: "did:key:zEnrolmentTest",
  });
}

describe("an enrolment a host refuses", () => {
  it("says the host may be older when it recovers another signer", async () => {
    await expect(
      enrolCredential({
        hostUrl: "http://older.test",
        credential: await credential(),
        signTypedData,
        fetch: hostAnswering(
          403,
          "Only the credential's issuer may enrol it, for its own session",
        ),
      }),
    ).rejects.toThrow(
      /Only the credential's issuer may enrol it.*older than this client.*Update the host/,
    );
  });

  it("passes any other refusal on as the host worded it", async () => {
    await expect(
      enrolCredential({
        hostUrl: "http://full.test",
        credential: await credential(),
        signTypedData,
        fetch: hostAnswering(507, "This host keeps no more records"),
      }),
    ).rejects.toThrow(/^This host keeps no more records$/);
  });
});
