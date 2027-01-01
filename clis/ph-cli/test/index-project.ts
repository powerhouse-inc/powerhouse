import { rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createStagedProject } from "./staged-build-project.js";
import { installSubgraphDependencies } from "./subgraph-project.js";
import { z } from "zod";
const packageMetadata = z.looseObject({
  peerDependencies: z.record(z.string(), z.string()),
  exports: z.record(z.string(), z.unknown()),
  dependencies: z.record(z.string(), z.string()).optional(),
});

export const packageName = "@fixture/classic-package";
export const modelFile = "document-models/task/index.ts";
export const task = `import {defineDocumentModel,materialize,ph} from "document-model";
const model=defineDocumentModel({
  id:"example/task",name:"Task",description:"",version:1,extension:"task",
  author:{name:"Fixture",website:null},
  scopes:{global:{schema:ph.object("TaskState",{fields:{
    title:ph.String({required:true}),open:ph.Boolean({required:true})
  }}),initialValue:{title:"",open:false}}},
});
export const TaskV1=materialize(model.version({modules:[],indexes:({doc,index})=>({
  byTitle:index(doc.state.global.title),
})}));
export const Task=TaskV1;`;
export const byOpen = `import {defineIndex} from "document-model";
import {TaskV1} from "../document-models/task/index.js";
export const byOpen=defineIndex({
  name:"byOpen",sources:{task:TaskV1},
  query:({db})=>db.selectFrom("task").select(["task.open","task.title"]),
  key:["open"],
});`;
export const selector = task.replace(
  "byTitle:index(doc.state.global.title)",
  `byFlag:index.compute({key:[ph.Boolean({required:true})],inputs:{open:doc.state.global.open},revision:1,select:({open})=>[open]})`,
);
export const absent = {
  kind: "powerhouse.index-baseline",
  formatVersion: 1,
  packageName,
  releaseLine: "default",
  state: "absent",
  evidenceRef: "authority-registration-001",
};
export const registration = {
  kind: "powerhouse.index-release-history",
  formatVersion: 1,
  packages: [
    {
      packageName,
      releaseLine: "default",
      registration: { kind: "initial", evidenceRef: absent.evidenceRef },
      accepted: [],
    },
  ],
};
export const exportTargets = (file: string) => ({
  types: `./dist/types/${file}.d.ts`,
  browser: `./dist/browser/${file}.js`,
  node: `./dist/node/${file}.mjs`,
});
export function indexProject() {
  const made = createStagedProject();
  const { root, write } = made;
  rmSync(join(root, "document-models"), { recursive: true });
  write("index.ts", 'export * from "./document-models/index.js";\n');
  write("powerhouse.config.json", "{}\n");
  write("document-models/index.ts", "export {};\n");
  write(modelFile, task);
  write("indexes/index.ts", byOpen);
  write(
    "package.json",
    JSON.stringify({
      name: packageName,
      version: "1.0.0",
      type: "module",
      private: true,
      files: ["/dist"],
      exports: {
        ".": exportTargets("index"),
        "./document-models": exportTargets("document-models/index"),
      },
      peerDependencies: { "document-model": "*" },
    }),
  );
  const repo = join(import.meta.dirname, "../../..");
  symlinkSync(
    join(repo, "packages/document-model"),
    join(root, "node_modules/document-model"),
    "junction",
  );
  const compiler = join(
    dirname(
      createRequire(join(repo, "package.json")).resolve(
        "typescript/package.json",
      ),
    ),
    "bin",
    "tsc",
  );
  write(
    "node_modules/.bin/tsc.mjs",
    `import ${JSON.stringify(pathToFileURL(compiler).href)};\n`,
  );
  write(
    "node_modules/.bin/tailwindcss.mjs",
    "process.stdin.pipe(process.stdout);\n",
  );
  const authority = join(dirname(root), "accepted-history.json");
  writeFileSync(authority, JSON.stringify(registration));
  write("absence.json", JSON.stringify(absent));
  return { ...made, authority };
}

export function publishTasks(
  { root, write, read }: ReturnType<typeof indexProject>,
  layout: "folder" | "entry" = "folder",
) {
  installSubgraphDependencies(root);
  const tsconfig = z
    .looseObject({ include: z.array(z.string()) })
    .parse(JSON.parse(read("tsconfig.json")));
  tsconfig.include.push("subgraphs/**/*");
  write("tsconfig.json", JSON.stringify(tsconfig));
  const pkg = packageMetadata.parse(JSON.parse(read("package.json")));
  pkg.peerDependencies["@powerhousedao/reactor-api"] = "*";
  pkg.exports["./subgraphs"] = {
    types: "./dist/types/subgraphs/index.d.ts",
    node: "./dist/node/subgraphs/index.mjs",
  };
  write("package.json", JSON.stringify(pkg));
  write(
    modelFile,
    task.replace(
      "index(doc.state.global.title)",
      'index(doc.state.global.title).access({scope:"drive",require:"read",traversal:"descendants"})',
    ),
  );
  if (layout === "folder")
    write("subgraphs/index.ts", 'export {Tasks} from "./tasks/index.js";\n');
  write(
    layout === "entry" ? "subgraphs/index.ts" : "subgraphs/tasks/index.ts",
    `import {Subgraph, type SchemaBuilder, type SubgraphSchemaEntry} from "@powerhousedao/reactor-api";
import {TaskV1} from "${layout === "entry" ? ".." : "../.."}/document-models/task/index.js";
export class Tasks extends Subgraph {
  static override readonly subgraphName = "tasks";
  static override getSchema(schema:SchemaBuilder<Tasks>):readonly SubgraphSchemaEntry<Tasks>[] {
    return schema.indexQueries("taskSearch",{
      typeName:"TaskQueries",scope:{drive:"container"},
      fields:{
        named:{index:TaskV1.indexes.byTitle,keyNames:["title"],audience:"project.members"},
        version:{public:true,constant:"1"},
      },
    });
  }
}`,
  );
}

export function useInstalledTasks({
  root,
  write,
  read,
}: ReturnType<typeof indexProject>) {
  const dir = "node_modules/task-source";
  const source = join(root, dir);
  rmSync(join(root, "document-models/task"), { recursive: true });
  write(
    `${dir}/package.json`,
    JSON.stringify({
      name: "task-source",
      version: "3.2.1",
      type: "module",
      exports: { types: "./index.d.ts", default: "./index.js" },
    }),
  );
  write(`${dir}/index.ts`, task);
  execFileSync(
    process.execPath,
    [
      join(root, "node_modules/.bin/tsc.mjs"),
      "index.ts",
      "--ignoreConfig",
      "--strict",
      "--module",
      "nodenext",
      "--target",
      "esnext",
      "--skipLibCheck",
      "--declaration",
    ],
    { cwd: source },
  );
  const pkg = packageMetadata.parse(JSON.parse(read("package.json")));
  pkg.dependencies = { "task-source": "3.2.1" };
  write("package.json", JSON.stringify(pkg));
  write(
    "indexes/index.ts",
    byOpen.replace("../document-models/task/index.js", "task-source"),
  );
}
