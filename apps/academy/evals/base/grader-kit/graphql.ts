// Switchboard's reactor subgraph over HTTP: write and read documents in a
// running Switchboard or Vetra, given its /graphql URL. It imports only node:
// modules and fetch, so an oracle can run it with Node alone.
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const PROJECT_DIR = "/app/project";

export class GraphqlError extends Error {
  readonly errors: { extensions?: { code?: string } }[];
  constructor(url: string, errors: GraphqlError["errors"]) {
    super(`GraphQL error from ${url}: ${JSON.stringify(errors)}`);
    this.errors = errors;
  }
}

/** Sends a query, and returns its data. Throws a GraphqlError on a GraphQL error. */
export async function graphql<T = any>(
  url: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json()) as {
    data?: T;
    errors?: GraphqlError["errors"];
  };
  if (body.errors?.length) throw new GraphqlError(url, body.errors);
  return body.data!;
}

const reactor = (graphqlUrl: string) => `${graphqlUrl.replace(/\/$/, "")}/r`;

export type DocumentRead = {
  id: string;
  name: string;
  documentType: string;
  state: { global: any; local: any };
};

type NewDocument = {
  type: string;
  drive: string;
  name?: string;
  actions?: { type: string; input: unknown; scope?: string }[];
};

/**
 * Creates a document of `type` in `drive` (an id or a slug), applies the
 * actions in order, and returns the document. A 6.3 Switchboard signs
 * unsigned actions. A 6.4 one refuses them with UNSIGNED_WRITE, so then the
 * project's `ph-cli mutate` writes them, signed as an anonymous pseudonym.
 */
export async function createDocument(
  graphqlUrl: string,
  options: NewDocument,
): Promise<DocumentRead> {
  let id: string;
  try {
    id = await createOverGraphql(graphqlUrl, options);
  } catch (error) {
    const refused =
      error instanceof GraphqlError &&
      error.errors.some((e) => e.extensions?.code === "UNSIGNED_WRITE");
    if (!refused) throw error;
    id = await createWithPhMutate(graphqlUrl, options);
  }
  return readDocument(graphqlUrl, id);
}

async function createWithPhMutate(
  graphqlUrl: string,
  options: NewDocument,
): Promise<string> {
  const mutate = async (args: string[], target?: string) =>
    (
      await promisify(execFile)(
        path.join(PROJECT_DIR, "node_modules/.bin/ph-cli"),
        [
          "mutate",
          ...args,
          "--url",
          graphqlUrl,
          ...(target ? ["--", target] : []),
        ],
        { cwd: PROJECT_DIR },
      )
    ).stdout;
  const created = await mutate([
    "--create",
    options.type,
    "--parent",
    options.drive,
    ...(options.name ? ["--name", options.name] : []),
  ]);
  const id = /^Created \S+ (\S+)/m.exec(created)?.[1];
  if (!id) throw new Error(`ph-cli mutate --create printed no id:\n${created}`);
  if (options.actions?.length) {
    const file = path.join(
      mkdtempSync(path.join(tmpdir(), "ph-evals-actions-")),
      "actions.json",
    );
    writeFileSync(file, JSON.stringify(options.actions));
    await mutate(["--actions", file], id);
  }
  return id;
}

async function createOverGraphql(
  graphqlUrl: string,
  options: NewDocument,
): Promise<string> {
  const url = reactor(graphqlUrl);
  const { createEmptyDocument } = await graphql(
    url,
    `
      mutation ($type: String!, $drive: String) {
        createEmptyDocument(documentType: $type, parentIdOrSlug: $drive) {
          id
        }
      }
    `,
    { type: options.type, drive: options.drive },
  );
  const id: string = createEmptyDocument.id;
  if (options.name) {
    await graphql(
      url,
      `
        mutation ($id: String!, $name: String!) {
          renameDocument(documentIdOrSlug: $id, name: $name) {
            id
          }
        }
      `,
      { id, name: options.name },
    );
  }
  if (options.actions?.length) {
    const timestamp = Date.now();
    await graphql(
      url,
      `
        mutation ($id: String!, $actions: [ActionInput!]!) {
          execute(documentIdOrSlug: $id, actions: $actions) {
            id
          }
        }
      `,
      {
        id,
        actions: options.actions.map((action, index) => ({
          // Ids and timestamps that sort in list order keep the actions in it.
          id: `${timestamp}-${String(index).padStart(6, "0")}`,
          type: action.type,
          input: action.input,
          scope: action.scope ?? "global",
          timestampUtcMs: new Date(timestamp + index).toISOString(),
        })),
      },
    );
  }
  return id;
}

const DOCUMENT_FIELDS = "id name documentType state";

/** A document by id or slug. */
export async function readDocument(
  graphqlUrl: string,
  idOrSlug: string,
): Promise<DocumentRead> {
  const data = await graphql(
    reactor(graphqlUrl),
    `query ($id: String!) { document(idOrSlug: $id) { document { ${DOCUMENT_FIELDS} } } }`,
    { id: idOrSlug },
  );
  return data.document.document;
}

/**
 * The documents in a drive, by the drive's id or slug, and of `type` when
 * given. findDocuments takes the drive's id, not its slug, so this reads the
 * drive first.
 */
export async function driveDocuments(
  graphqlUrl: string,
  drive: string,
  type?: string,
): Promise<DocumentRead[]> {
  const driveId = (await readDocument(graphqlUrl, drive)).id;
  const documents: DocumentRead[] = [];
  let cursor: string | null = null;
  do {
    const data: any = await graphql(
      reactor(graphqlUrl),
      `query ($search: SearchFilterInput!, $paging: PagingInput) {
        findDocuments(search: $search, paging: $paging) {
          items { ${DOCUMENT_FIELDS} }
          hasNextPage
          cursor
        }
      }`,
      {
        search: { parentId: driveId, ...(type ? { type } : {}) },
        paging: { limit: 100, ...(cursor ? { cursor } : {}) },
      },
    );
    documents.push(...data.findDocuments.items);
    cursor = data.findDocuments.hasNextPage ? data.findDocuments.cursor : null;
  } while (cursor);
  return documents;
}
