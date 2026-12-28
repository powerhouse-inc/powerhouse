type Account = { baseUrl: string; apiKey: string };

async function request({ baseUrl, apiKey }: Account, path: string) {
  const response = await fetch(new URL(path, baseUrl), {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok)
    throw new Error(`Accounting service returned ${response.status}`);
  return response.json();
}

export function company(account: Account): Promise<{ company: string }> {
  return request(account, "/company");
}

export function invoice(
  account: Account,
  id: string,
): Promise<{ invoiceId: string; amountCents: number }> {
  return request(account, `/invoices/${encodeURIComponent(id)}`);
}
