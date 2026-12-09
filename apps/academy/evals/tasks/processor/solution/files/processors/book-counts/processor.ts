import { RelationalDbProcessor } from "@powerhousedao/shared/processors";
import type { OperationWithContext } from "document-model";
import { up } from "./migrations.js";
import type { DB } from "./schema.js";

export class BookCounts extends RelationalDbProcessor<DB> {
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
      await this.relationalDb
        .insertInto("book_counts")
        .values({ drive_id: driveId, books: 1 })
        .onConflict((oc) =>
          oc.column("drive_id").doUpdateSet((eb) => ({
            books: eb("book_counts.books", "+", 1),
          })),
        )
        .execute();
    }
  }

  onDisconnect(): Promise<void> {
    return Promise.resolve();
  }

  override async initAndUpgrade(): Promise<void> {
    await up(this.relationalDb);
  }
}
