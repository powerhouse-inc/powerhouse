import { setTimeout as wait } from "node:timers/promises";

export type Demo = {
  origin: string;
  token: string;
  packageName: string;
  scorecardId: string;
};

export type Preview = {
  id: string;
  score: number;
};

async function post(
  demo: Demo,
  path: string,
  query: string,
  variables: Record<string, string>,
) {
  return fetch(`${demo.origin}/graphql/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${demo.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
}

async function changePackage(demo: Demo, field: string) {
  const response = await post(
    demo,
    "packages",
    `mutation Change($name: String!) { Packages { ${field} } }`,
    { name: demo.packageName },
  );
  const result = await response.json();
  if (!response.ok || result.errors) throw new Error(JSON.stringify(result));
  return result.data.Packages;
}

async function scorecard(
  demo: Demo,
  installed: boolean,
): Promise<Preview | undefined> {
  const query = `query Card($id: String!) {
    Scorecard {
      document(idOrSlug: $id) {
        document { id state { global { score } } }
      }
    }
  }`;
  const limit = Date.now() + 15_000;
  do {
    const response = await post(demo, "scorecard", query, {
      id: demo.scorecardId,
    });
    if (response.status === 404) {
      if (!installed) return;
    } else if (installed) {
      const result = await response.json();
      if (!response.ok || result.errors)
        throw new Error(JSON.stringify(result));
      const card = result.data.Scorecard.document.document;
      return { id: card.id, score: card.state.global.score };
    } else {
      await response.body?.cancel();
    }
    await wait(75);
  } while (Date.now() < limit);
  throw new Error("Timed out waiting for the Scorecard endpoint.");
}

export async function previewPartner(demo: Demo): Promise<Preview> {
  await changePackage(
    demo,
    "installPackage(name: $name) { documentModelsLoaded }",
  );
  try {
    const card = await scorecard(demo, true);
    if (!card) throw new Error("Missing scorecard");
    return card;
  } finally {
    await changePackage(demo, "uninstallPackage(name: $name)");
    await scorecard(demo, false);
  }
}
