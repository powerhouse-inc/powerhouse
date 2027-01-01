import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { testSigner } from "@powerhousedao/shared/testing";
import {
  defineDocumentModel,
  defineIndex,
  operations,
  materialize,
  ph,
} from "document-model";
import { expect, it, onTestFinished } from "vitest";
import type {
  SchemaBuilder,
  SubgraphSchemaEntry,
} from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import { readWhenBuilt, startSubgraphHost } from "./utils/subgraph-host.js";

const fields = {
  label: ph.String({ required: true }),
  x: ph.Float({ required: true }),
  y: ph.Float({ required: true }),
};
const note = defineDocumentModel({
  name: "Note",
  id: "test/note",
  version: 1,
  extension: "note",
  description: "",
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("NoteState", { fields }),
      initialValue: { label: "release notes", x: 1, y: 0 },
    },
  },
});
const updates = note.module("updates", {
  operations: ({ global }) => ({
    rename: global({
      input: { label: ph.String({ required: true }) },
      reduce(state, { label }) {
        state.label = label;
      },
    }),
  }),
});
const Note = materialize(note.version({ modules: [updates] }));
const sources = { note: Note };
const textChannel = {
  kind: "text",
  analyzer: "english-v1",
  fields: ["label"],
} as const;
const vectorChannel = {
  kind: "vector",
  model: "tiny",
  revision: "one",
  dimensions: 2,
  fields: ["x", "y"],
  metric: "cosine",
  normalization: "l2",
} as const;
const keywords = defineIndex({
  name: "keywords",
  ...textChannel,
  sources,
  query: ({ db }) => db.selectFrom("note").select("note.label"),
});
const nearest = defineIndex({
  name: "nearest",
  kind: "spatial",
  fields: ["x", "y"],
  system: "WGS84",
  units: "meters",
  sources,
  query: ({ db }) => db.selectFrom("note").select(["note.x", "note.y"]),
});
const similar = defineIndex({
  name: "similar",
  ...vectorChannel,
  sources,
  query: ({ db }) => db.selectFrom("note").select(["note.x", "note.y"]),
});
const combined = defineIndex({
  name: "combined",
  kind: "hybrid",
  fusion: "rrf-v1",
  ranking: "bounded",
  constant: 60,
  sources,
  channels: [
    { ...textChannel, budget: 4, weight: 1 },
    { ...vectorChannel, budget: 4, weight: 1 },
  ],
  query: ({ db }) =>
    db.selectFrom("note").select(["note.x", "note.y", "note.label"]),
});
const renames = defineIndex({
  name: "renames",
  sources: {
    event: operations({
      source: "operations",
      model: Note,
      scope: "global",
      history: "effective",
      membership: "current",
      purpose: "activity",
      audience: "staff",
      correction: "replay",
      time: "timestampUtcMs",
      events: { RENAME: ["label"] },
    }),
  },
  query: ({ db }) => db.selectFrom("event").select("event.label"),
  key: ["label"],
});
const packageName = "@test/notes";
const indexes = { keywords, nearest, similar, combined, renames };

class Search extends Subgraph {
  static override readonly subgraphName = "notes";
  static override getSchema(
    schema: SchemaBuilder<Search>,
  ): readonly SubgraphSchemaEntry<Search>[] {
    return schema.indexQueries("notes", {
      typeName: "Search",
      fields: {
        keywords: { index: keywords },
        nearest: { index: nearest },
        similar: { index: similar },
        combined: { index: combined },
        renames: { index: renames },
      },
    });
  }
}
const query = `query Notes($words:String!){
  notes {
    keywords(search:{text:$words,mode:phrase}) {results{documentId value{label} score}}
    nearest(search:{nearest:[1,0]}) {results{documentId distance}}
    similar(search:{text:$words,model:"tiny",revision:"one",metric:cosine}) {results{documentId score}}
    combined(search:{channels:{c0:{text:$words,mode:terms},c1:{vector:[1,0]}},bounded:true}) {
      results{documentId score} ranking{guarantee fusion depths}
    }
  }
}`;

it.each(["apollo", "stitching", "mercurius"] as const)(
  "publishes and validates typed search on %s",
  async (gateway) => {
    const module = await new ReactorClientBuilder()
      .withSigner(await testSigner())
      .withReactorBuilder(
        new ReactorBuilder()
          .withDocumentModelSources([Note, driveDocumentModelModule])
          .withIndexPolicy({
            tenant: "test",
            revision: "1",
            audience: (_subject, name) => name === "staff",
            history: {
              revision: "1",
              origin: "local",
              approvals: [
                {
                  planDigest: renames.planDigest,
                  source: "event",
                  revision: "1",
                  purpose: "activity",
                  audience: "staff",
                  mode: "effective",
                  fields: ["$id", "$itemId", "eventType", "eventTime", "label"],
                },
              ],
              resolveCut: (request) =>
                request.cut.kind === "snapshot" &&
                request.cut.snapshot === "accepted"
                  ? {
                      id: "one",
                      policyCut: "current",
                      origin: request.origin,
                      through: request.settledThrough,
                      revalidate: (signal) => !signal.aborted,
                    }
                  : undefined,
              authorize: (request) => ({
                reference: request.reference,
                policyCut: request.policyCut,
                eventCut: request.position.occurrence,
                current: "allow",
                content: "allow",
                entitlement: "allow",
                eventInstant: "2026-01-01T00:00:00Z",
                membership: {
                  eventCut: request.position.occurrence,
                  path: "allow",
                  ordering: "coordinated",
                  revision: "one",
                },
              }),
            },
            embeddings: [
              {
                plan: [packageName, similar.name],
                planDigest: similar.planDigest,
                model: "tiny",
                revision: "one",
                dimensions: 2,
                embed: (text) => (text === "release notes" ? [1, 0] : [0, 1]),
              },
            ],
          })
          .withModelIndexes({ packageName, indexes }),
      )
      .buildModule();
    onTestFinished(() => module.reactorModule!.shutdown());
    const { client } = module;
    const first = await (
      await client.write.create(Note.utils.createDocument())
    ).readable;
    await (
      await client.write.create(Note.utils.createDocument())
    ).readable;
    const visible = first.documentId;
    await (
      await client.write.execute(visible, "main", [
        Note.actions.rename({ label: "release notes" }),
      ])
    ).readable;
    const host = await startSubgraphHost({
      gateway,
      readClient: client.read,
      indexes: {
        routes: [
          {
            kind: "graphql",
            fields: Object.keys(indexes).map(
              (name) => ["notes", "Search." + name] as const,
            ),
          },
        ],
        audiences: { staff: { policy: "session", version: 1 } },
        resolvePolicy: () => (user) => user?.address === "reader",
        authorize: (_user, id) => id === visible,
      },
    });
    onTestFinished(() => host.close());
    await host.applyPackage(packageName, [Search]);
    expect(host.logger.error).not.toHaveBeenCalled();
    host.manager.validateIndexRoutes();
    const variables = { words: "release notes" };
    for (const path of ["/graphql/notes", "/graphql"]) {
      expect(
        await readWhenBuilt(() => host.post(path, query, variables, "reader")),
      ).toEqual({
        data: {
          notes: {
            keywords: {
              results: [
                {
                  documentId: visible,
                  value: { label: variables.words },
                  score: 1,
                },
              ],
            },
            nearest: { results: [{ documentId: visible, distance: 0 }] },
            similar: { results: [{ documentId: visible, score: 1 }] },
            combined: {
              results: [{ documentId: visible, score: 2 / 61 }],
              ranking: {
                guarantee: "bounded",
                fusion: "rrf-v1",
                depths: [1, 1],
              },
            },
          },
        },
      });
      const history =
        '{notes{renames(cut:{kind:snapshot,snapshot:"accepted"}){results{documentId key{label}}}}}';
      expect(
        await readWhenBuilt(() => host.post(path, history, {}, "reader")),
      ).toEqual({
        data: {
          notes: {
            renames: {
              results: [
                { documentId: visible, key: { label: "release notes" } },
              ],
            },
          },
        },
      });
      expect(await host.post(path, history, {}, "nonmember")).toMatchObject({
        errors: [{ extensions: { code: "INDEX_DENIED" } }],
      });
      for (const invalid of [
        'renames(cut:{kind:streams,streams:[],snapshot:"accepted"})',
        'similar(search:{vector:[1,0],text:"notes"})',
        "nearest(search:{nearest:[1,100]})",
        'combined(search:{channels:{c0:{text:"notes",mode:terms},c1:{vector:[1,0]}},bounded:false})',
      ]) {
        expect(
          await host.post(
            path,
            `{notes{` + invalid + `{results{documentId}}}}`,
            {},
            "reader",
          ),
        ).toMatchObject({
          errors: [{ extensions: { code: "INDEX_INVALID_QUERY" } }],
        });
      }
    }
  },
);
