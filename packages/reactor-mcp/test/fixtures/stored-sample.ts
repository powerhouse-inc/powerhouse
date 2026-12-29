import { Sample } from "document-model/test/sample";

const { version, reducer, actions, utils } = Sample;
const documentModel = structuredClone(Sample.documentModel);
const operations = documentModel.global.specifications[0].modules[0].operations;
operations.find((operation) => operation.name === "CLEAR_ITEMS")!.schema = "";
export const storedSample = { version, reducer, actions, utils, documentModel };
