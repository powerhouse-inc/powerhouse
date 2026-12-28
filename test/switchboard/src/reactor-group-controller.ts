import { ReactorGroupV1 } from "@powerhousedao/reactor-group";
import {
  PHDocumentController,
  type ActionOf,
  type DocumentOf,
} from "document-model";

export type ReactorGroupDocument = DocumentOf<typeof ReactorGroupV1>;

export const ReactorGroupController = PHDocumentController.forDocumentModel<
  ReactorGroupDocument["state"],
  ActionOf<typeof ReactorGroupV1>
>(ReactorGroupV1);
