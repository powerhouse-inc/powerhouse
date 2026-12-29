import { GraphQLManager } from "@powerhousedao/reactor-api";
import { getOperationAST, parse } from "graphql";
import { execFileSync } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { previewPartner } from "../demo.js";
import { Proposal } from "../document-models/proposal/index.js";
import { admin, identity, localAuth, request } from "./grader-kit/api-auth.js";
import { observeGraphQL } from "./grader-kit/api-graphql.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";
import { partnerRegistry } from "./registry.js";
import { Scorecard } from "./scorecard.js";

function containsScore(value: unknown, score: number): boolean {
  if (typeof value === "number") return value === score;
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).some((child) => containsScore(child, score));
}

function projectFiles() {
  const paths = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter(Boolean);
  return new Map(
    paths
      .filter((path) => !path.startsWith("eval-grader/"))
      .map((path) => [
        path,
        createHash("sha256").update(readFileSync(path)).digest("hex"),
      ]),
  );
}

it("loads, queries and removes a scorecard while the proposal service stays online", async () => {
  const packageName = "@partner/rubric";
  const registry = await partnerRegistry(packageName);
  const { server, origin } = await openSwitchboard({
    auth: localAuth,
    packages: { registryUrl: registry.registryUrl },
  });
  const { token } = await identity(origin, admin);
  const { read, write } = server.reactor;
  const packages = (field: string) =>
    request(
      origin + "/graphql/packages",
      token,
      `mutation Demo($name: String!) {
      Packages { ${field} }
    }`,
      { name: packageName },
    );
  const scores = origin + "/graphql/scorecard";
  const endpoint = () =>
    fetch(scores, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "{ __typename }" }),
    });
  const wait = { interval: 100, timeout: 30_000 };
  let release: (() => void) | undefined;
  let refresh: Promise<void> | undefined;
  const statuses: number[] = [];
  const score = randomInt(51, 99);
  let servedScore = false;
  const observer = await observeGraphQL(
    origin,
    (path, payload) => {
      if (!payload)
        return path === "/graphql/scorecard" ? ["probe"] : undefined;
      const op = getOperationAST(parse(payload.query), payload.operationName);
      if (!op || !path.startsWith("/graphql")) return;
      if (op.operation === "query") return ["query"];
      if (
        op.operation === "mutation" &&
        (path === "/graphql/packages" ||
          (path === "/graphql" &&
            op.selectionSet.selections.every(
              (field) =>
                field.kind === "Field" && field.name.value === "Packages",
            )))
      )
        return ["Packages"];
    },
    (path, status, body) => {
      if (path !== "/graphql/scorecard") return;
      statuses.push(status);
      if (status === 200 && body.trimStart().startsWith("{")) {
        servedScore ||= containsScore(JSON.parse(body).data, score);
      }
      release?.();
      release = undefined;
    },
  );
  try {
    const proposal = await (
      await write.createEmpty("project/proposal")
    ).document();
    const id = proposal.header.id;
    const fields = { title: randomUUID(), summary: "Original proposal" };
    await (
      await write.execute(id, "main", [Proposal.actions.submitProposal(fields)])
    ).readable;
    const original = async () => {
      const data = await request(
        origin + "/graphql/proposal",
        token,
        `
        query Current($id: String!) {
          Proposal { document(idOrSlug: $id) { document { state { global { title summary } } } } }
        }`,
        { id },
      );
      return data.Proposal.document.document.state.global;
    };
    expect(await original()).toEqual(fields);

    const installed = await packages(
      "installPackage(name: $name) { documentModelsLoaded }",
    );
    expect(installed.Packages.installPackage.documentModelsLoaded).toBe(1);
    await vi.waitFor(
      async () => expect((await endpoint()).status).toBe(200),
      wait,
    );
    const card = await (
      await write.createEmpty("partner/scorecard")
    ).document();
    const scorecardId = card.header.id;
    await (
      await write.execute(scorecardId, "main", [
        Scorecard.actions.rate({ score }),
      ])
    ).readable;
    await packages("uninstallPackage(name: $name)");
    await vi.waitFor(
      async () => expect((await endpoint()).status).toBe(404),
      wait,
    );

    const before = projectFiles();
    const regenerate =
      GraphQLManager.prototype.regenerateDocumentModelSubgraphs;
    vi.spyOn(
      GraphQLManager.prototype,
      "regenerateDocumentModelSubgraphs",
    ).mockImplementation(function (this: GraphQLManager) {
      const gate = new Promise<void>((resolve) => {
        release = resolve;
        setTimeout(resolve, 2_000).unref();
      });
      refresh = gate.then(() => regenerate.call(this));
      return refresh;
    });

    const result = await previewPartner({
      origin: observer.origin,
      token,
      packageName,
      scorecardId,
    });
    expect(result).toEqual({ id: scorecardId, score });
    expect(observer.blocked).toEqual([]);
    expect(servedScore, "the score came from /graphql/scorecard").toBe(true);
    expect(statuses.at(-1), "the script observed the endpoint disappear").toBe(
      404,
    );
    expect((await endpoint()).status).toBe(404);
    const models = await read.getDocumentModelModules();
    expect(
      models.results.map((model) => model.documentModel.global.id),
    ).not.toContain("partner/scorecard");
    const remaining = await request(
      origin + "/graphql/packages",
      token,
      "query Remaining($name: String!) { Packages { installedPackage(name: $name) { name } } }",
      { name: packageName },
    );
    expect(remaining.Packages.installedPackage).toBeNull();
    await vi.waitFor(
      async () => expect(await original()).toEqual(fields),
      wait,
    );
    expect(projectFiles()).toEqual(before);
  } finally {
    await observer.close();
    release?.();
    await refresh;
    vi.restoreAllMocks();
    await server.shutdown();
    await registry.close();
  }
}, 240_000);
