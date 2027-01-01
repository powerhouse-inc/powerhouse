import { join } from "node:path";
import { analyzeIndexSources } from "../../src/definition/tooling/indexes/source-analysis.js";
import { materializeFixturePackage } from "./loader-contract.js";
import { writeFiles } from "./project-fixtures.js";

const entry = "document-models/task/index.ts";
export const declaration = "document-models/task/v2/index.js";
const source = `import {defineDocumentModel,ph} from "document-model";
export const task = defineDocumentModel({
  id:"example/task",name:"Task",extension:"task",description:"",version:2,author:{name:"Fixture",website:null},
  scopes:{global:{schema:ph.object("TaskState",{fields:{
    title:ph.String(),open:ph.Boolean({required:true}),
    todos:ph.list(ph.ref(ph.object("TaskItem",{fields:{id:ph.String({required:true}),title:ph.String({required:true}),completed:ph.Boolean({required:true})}}),{required:true}),{required:true}),
  }}),initialValue:{title:null,open:false,todos:[]}}},
});`;
export function indexedTask(
  callback: string,
  extras: Record<string, string> = {},
) {
  return {
    [entry]: `import {materialize} from "document-model";
    import {taskV2} from "./v2/index.js";
    export const TaskV2 = materialize(taskV2);
    export const Task = TaskV2;`,
    "src/task-descriptor.ts": source,
    [declaration]: `import { task } from "../../../src/task-descriptor.js";
      export const taskV2 = task.version({modules:[],indexes:${callback}});`,
    ...extras,
  };
}

export function checkChoiceCapture(
  setup: string,
  factory = "box.choice",
  language: "js" | "ts" = "js",
  extras: Record<string, string> = {},
) {
  const files = indexedTask(
    `({doc,index})=>({
      byRisk:index.compute({key:[Risk],inputs:{open:doc.state.global.open},
        revision:1,select:({open})=>[open?"higher":"low"]})
    })`,
    extras,
  );
  files[declaration] = `import {ph} from "document-model";
      const box={choice:ph.enum};
      const replace=name=>ph.enum(name,{values:["extra","higher","low"]});
      ${setup}
      const Risk=${factory}("Risk",{values:["higher","low"]});
      ${files[declaration]}`;
  if (language === "ts") {
    const { [declaration]: body, ...others } = files;
    return checkIndexSources({
      ...others,
      [declaration.replace(/\.js$/, ".ts")]: body,
    });
  }
  return checkIndexSources(files);
}

export function checkIndexSources(files: Record<string, string>) {
  return inspectIndexSources(files).diagnostics.map((d) => d.code);
}

export function inspectIndexSources(files: Record<string, string>) {
  const fixture = materializeFixturePackage("control");
  try {
    writeFiles(fixture.root, files);
    return analyzeIndexSources({
      root: fixture.root,
      roots: [join(fixture.root, entry)],
      authored: () => true,
      packageName: "ph-fixture-control",
    });
  } finally {
    fixture.dispose();
  }
}
