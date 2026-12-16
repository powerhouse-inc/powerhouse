// A document model of a type of its own, so a test can see it registered.
import { documentModelDocumentModelModule } from "document-model";

const { documentModel } = documentModelDocumentModelModule;

export const ModelsOnlyFixture = {
  ...documentModelDocumentModelModule,
  documentModel: {
    ...documentModel,
    global: {
      ...documentModel.global,
      id: "test/models-only-fixture",
      name: "ModelsOnlyFixture",
    },
  },
};
