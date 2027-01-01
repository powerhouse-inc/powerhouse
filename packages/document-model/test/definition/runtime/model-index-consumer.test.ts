import { describe, expect, it } from "vitest";
import { compileConsumer } from "../helpers/consumer-project.js";

const model = `
import { defineDocumentModel, defineDocumentModelFamily, defineIndex, from, materialize, ph } from "document-model";
const Risk=ph.enum("Risk",{values:["LOW","HIGHER"]});
const InvoiceItem = ph.object("InvoiceItem",{
  fields:{id:ph.ID({required:true}),name:ph.String({required:true}),quantity:ph.Int({required:true})},
});
const invoice=defineDocumentModel({
  name:"Invoice",id:"consumer/invoice",description:"",extension:"inv",version:1,author:{name:"Test"},
  scopes:{global:{schema:ph.object("InvoiceState",{fields:{
    score:ph.Int({required:true}),title:ph.String(),risk:ph.ref(Risk,{required:true}),prior:ph.ref(Risk),
    items:ph.list(ph.ref(InvoiceItem,{required:true}),{required:true})
  }}),initialValue:{score:0,title:null,risk:"LOW",prior:null,items:[]}}}
});
export const v1=invoice.version({
  modules:[],
  indexes:({doc,index,eb})=>{
    const g=doc.state.global;
    return {
      byScore:index(g.score).include({version:doc.state.document.version,risk:g.prior}),
      byVersion:index([doc.state.document.version,eb.val("invoice")]),
      byState:index(eb.case().when(g.score,">",80)
        .then("urgent" as const).else("normal" as const).end()),
      byStored:index(g.risk),
      byPrevious:index(eb.fn.coalesce(g.prior,g.risk)),
      byChoice:index(eb.case().when(g.score,">",80).then(g.risk).else("LOW" as const).end()),
      byTitle:index([eb.fn<string>("lower",[g.title]),g.score]).order([{nulls:"last"},"desc"]),
      byRisk:index({key:[Risk],expression:eb.case().when(g.score,">",80)
        .then("HIGHER" as const).else("LOW" as const).end()}),
      bySelector:index.compute({inputs:{score:g.score,version:doc.state.document.version},
        revision:1,key:[Risk],select:({score,version})=>{
          const storedVersion:1=version;
          return [score>80?"HIGHER":"LOW"];
        }}),
      byLine:index.each(g.items,item=>({key:[item.name],id:item.id,include:{quantity:item.quantity}}))
        .access({scope:"drive",require:"read"}),
    };
  }
});
export const Invoice=materialize(v1);
export const byProjected=defineIndex({
  name:"byProjected",
  sources:{i:from(Invoice,({doc,eb})=>({risk:doc.state.global.risk,label:eb.val("invoice")}))},
  query:({db})=>db.selectFrom("i").select(["i.risk","i.label"]),
  key:["risk","label"],
});
export const byHit=defineIndex({
  name:"byHit",
  sources:{i:from(Invoice.indexes.byStored,hit=>({risk:hit.key[0]}))},
  query:({db})=>db.selectFrom("i").select("i.risk"),
  key:["risk"],
});
export const family=materialize(defineDocumentModelFamily({
  versions:[v1],
  upgradeManifest:{documentType:"consumer/invoice",latestVersion:1,supportedVersions:[1],upgrades:{}}
}));
`;

const use = `
import { Invoice, family, byProjected, byHit } from "./consumer.js";
import type { IndexKeyOf, IndexHitOf, IndexOptions } from "document-model";
const {byTitle,byScore,bySelector,byLine}=Invoice.indexes;
const byRisk=family.at(1).indexes.byRisk;
const {byVersion,byState,byStored,byPrevious,byChoice}=Invoice.indexes;
const schema:1=Invoice.version;
const planVersion:1=byVersion.version;
const bounds:IndexKeyOf<typeof byVersion>=[2,"other"];
const state:IndexKeyOf<typeof byState>=["another"];
const payload:IndexHitOf<typeof byScore>["value"]={version:2,risk:null};
const stored:IndexOptions<typeof byStored>={eq:["LOW"]};
const projected:IndexKeyOf<typeof byProjected>=["LOW","other"];
const score:IndexKeyOf<typeof byScore>=[10];
const title:IndexKeyOf<typeof byTitle>=[null,10];
const line:IndexOptions<typeof byLine>={driveId:"d",eq:["USD"]};
const risk:IndexOptions<typeof byRisk>={eq:["LOW"]};
const computed:IndexOptions<typeof bySelector>={range:{gte:"HIGHER"}};
declare const hit:IndexHitOf<typeof byLine>;
const quantity:number=hit.value.quantity;
const id:string=hit.itemId;
// @ts-expect-error The tuple has a required second component.
const missing:IndexKeyOf<typeof byTitle>=["A"];
// @ts-expect-error A number is required for the second component.
const swapped:IndexKeyOf<typeof byTitle>=[1,"text"];
// @ts-expect-error Stored enum symbols stay closed.
const invalidStored:IndexOptions<typeof byStored>={eq:["HIGH"]};
// @ts-expect-error Coalescing an enum retains its domain.
const invalidPrevious:IndexOptions<typeof byPrevious>={eq:["HIGH"]};
// @ts-expect-error A case returning a stored enum retains its domain.
const invalidChoice:IndexOptions<typeof byChoice>={eq:["HIGH"]};
// @ts-expect-error A nullable enum payload still checks non-null symbols.
const invalidPayload:IndexHitOf<typeof byScore>["value"]={version:1,risk:"HIGH"};
// @ts-expect-error A version lookup does not accept arbitrary options.
const invalidOption:IndexOptions<typeof byVersion>={eq:[1,"invoice"],extra:true};
// @ts-expect-error A projected model column retains its domain.
const invalidProjection:IndexOptions<typeof byProjected>={eq:["HIGH","invoice"]};
// @ts-expect-error A projected hit retains its domain.
const invalidHit:IndexOptions<typeof byHit>={eq:["HIGH"]};
// @ts-expect-error The selected enum has a closed domain.
const invalidRisk:IndexOptions<typeof byRisk>={eq:["HIGH"]};
// @ts-expect-error The selector retained the enum domain.
const invalidRange:IndexOptions<typeof bySelector>={range:{lt:"HIGH"}};
// @ts-expect-error A qualified lookup needs the drive.
const incomplete:IndexOptions<typeof byLine>={eq:["USD"]};
// @ts-expect-error Payload aliases survive declaration emission.
const unknownField=hit.value.price;
`;
describe.each(["5.9", "7"] as const)(
  "published model index declarations on TypeScript %s",
  (compiler) => {
    it("type-checks both tuple and payload consumers through the document-model entry", () => {
      const { declaration, diagnostics } = compileConsumer(
        { "consumer.ts": model, "use.ts": use },
        compiler,
      );
      expect(diagnostics).toEqual([]);
      expect(declaration).toContain('import("document-model").IndexHandle');
      expect(declaration).not.toMatch(
        /\b(?:any|Direct|Steps|ModelExpressionBuilder|enumDomain)\b/,
      );
    }, 30000);
  },
);
