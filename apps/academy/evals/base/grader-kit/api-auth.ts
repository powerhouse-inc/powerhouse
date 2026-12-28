import { MemoryKeyStorage, RenownCryptoBuilder } from "@renown/sdk/node";

export const admin = "0x00000000000000000000000000000000000000a1";
export const reviewer = "0x00000000000000000000000000000000000000b2";
export const colleague = "0x00000000000000000000000000000000000000c3";

export const localAuth = {
  enabled: true,
  admins: [admin],
  skipCredentialVerification: true,
};

export async function identity(origin: string, address: string) {
  const key = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  const token = await key.getBearerToken(address, {
    expiresIn: 600,
    aud: new URL(origin).host,
  });
  return { address, token, key };
}

export async function request(
  url: string,
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok)
    throw new Error(`${response.status} at ${url}: ${await response.text()}`);
  const result = await response.json();
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}

export async function assignRead(
  origin: string,
  token: string,
  id: string,
  user: string,
) {
  await request(
    origin + "/graphql/auth",
    token,
    `
    mutation Assign($id: String!, $user: String!) {
      setDocumentProtection(documentIdOrSlug: $id, protected: true) { protected }
      grantDocumentPermission(documentIdOrSlug: $id, userAddress: $user, permission: READ) {
        permission
      }
    }`,
    { id, user },
  );
}
