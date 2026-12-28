import type { Action } from "document-model";

export type RegisterSetup = {
  registerId: string;
  reactorConnectionId: string;
  pieceVersion: string;
};

export function registerActions(setup: RegisterSetup): Action[] {
  return [];
}
