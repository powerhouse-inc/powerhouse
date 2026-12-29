type Report = {
  lines: { id: string; amountCents: number }[];
  totalCents: number;
};

export async function financePage(
  endpoint: string,
  token: string,
  driveId: string,
) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      query: `query ($driveId: String!) {
        reimbursementReport(driveId: $driveId) { lines { id amountCents } totalCents }
      }`,
      variables: { driveId },
    }),
  });
  const { data, errors } = await response.json();
  if (errors) throw new Error(JSON.stringify(errors));
  const report: Report = data.reimbursementReport;
  return (
    <main>
      <h1>Approved expenses</h1>
      <ul>
        {report.lines.map(({ id, amountCents }) => (
          <li key={id}>
            {id} · {amountCents} cents
          </li>
        ))}
      </ul>
      <output aria-label="Reimbursement total">
        {report.totalCents} cents
      </output>
    </main>
  );
}
