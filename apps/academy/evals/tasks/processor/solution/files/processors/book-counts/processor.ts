import type { IRelationalDb } from "@powerhousedao/reactor-browser";
import {
  RelationalDbProcessor,
  type ProcessorFilter,
} from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";
import { up } from "./migrations.js";
import type { DB } from "./schema.js";

/** The part of the "document-indexer" read model this processor uses. */
export type DocumentIndexer = {
  hasRelationship(
    sourceId: string,
    targetId: string,
    types?: string[],
  ): Promise<boolean>;
};

export class BookCounts extends RelationalDbProcessor<DB> {
  constructor(
    namespace: string,
    filter: ProcessorFilter,
    relationalDb: IRelationalDb<DB>,
    driveId: string,
    private readonly indexer: DocumentIndexer,
  ) {
    super(namespace, filter, relationalDb, driveId);
  }

  async onOperations(operations: OperationWithContext[]): Promise<void> {
    const driveId = this._driveId;
    if (driveId === undefined) return;
    for (const { operation, context } of operations) {
      if (
        operation.action.type === "DELETE_DOCUMENT" &&
        this.isNamespaceDrive(context.documentId)
      ) {
        await this.dropNamespace();
        return;
      }
      if (operation.action.type !== "ADD_BOOK" || operation.error) continue;
      // Every drive's processor receives the reading lists of every drive.
      const inDrive = await this.indexer.hasRelationship(
        driveId,
        context.documentId,
        ["child"],
      );
      if (!inDrive) continue;
      await this.relationalDb.transaction().execute(async (db) => {
        const inserted = await db
          .insertInto("book_additions")
          .values({
            document_id: context.documentId,
            operation_id: operation.id,
          })
          .onConflict((oc) =>
            oc.columns(["document_id", "operation_id"]).doNothing(),
          )
          .returning("operation_id")
          .executeTakeFirst();
        if (!inserted) return;
        await db
          .insertInto("book_counts")
          .values({ drive_id: driveId, books: 1 })
          .onConflict((oc) =>
            oc.column("drive_id").doUpdateSet((eb) => ({
              books: eb("book_counts.books", "+", 1),
            })),
          )
          .execute();
      });
    }
  }

  onDisconnect(): Promise<void> {
    return Promise.resolve();
  }

  override async initAndUpgrade(): Promise<void> {
    await up(this.relationalDb);
    if (this._driveId === undefined) return;
    await this.relationalDb
      .insertInto("book_counts")
      .values({ drive_id: this._driveId, books: 0 })
      .onConflict((oc) => oc.column("drive_id").doNothing())
      .execute();
  }
}
