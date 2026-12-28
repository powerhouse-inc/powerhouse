export type Impact = {
  documentId: string;
  live: boolean;
  operationCount: number;
};

export type ApplicantReport = {
  documentIds: string[];
  preview: Impact[];
  notCovered: string[];
};

export async function applicantReport(
  endpoint: string,
  token: string,
  identifier: string,
): Promise<ApplicantReport> {
  async function query<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
    const result = await response.json();
    if (!response.ok || result.errors?.length) {
      throw new Error(
        result.errors?.[0]?.message ?? "Cannot read applicant data.",
      );
    }
    return result.data;
  }

  const { disclose } = await query<{
    disclose: { documents: { documentId: string }[]; notCovered: string[] };
  }>(
    `query Applicant($identifier: String!) {
      disclose(identifier: $identifier) { documents { documentId } notCovered }
    }`,
    { identifier },
  );
  const documentIds = [
    ...new Set(disclose.documents.map((doc) => doc.documentId)),
  ];
  const notCovered = disclose.notCovered;
  if (!documentIds.length) return { documentIds, preview: [], notCovered };

  const { erasurePlan } = await query<{ erasurePlan: { items: Impact[] } }>(
    `query Preview($ids: [ID!]!) {
      erasurePlan(ids: $ids) { items { documentId live operationCount } }
    }`,
    { ids: documentIds },
  );
  return { documentIds, preview: erasurePlan.items, notCovered };
}
