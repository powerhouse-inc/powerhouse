import {
  useRelationalDb,
  useSelectedDrive,
} from "@powerhousedao/reactor-browser";
import type { EditorProps } from "document-model";
import { useEffect, useState } from "react";
import { WorkOrderIndex } from "../../processors/work-order-index/index.js";

export default function Editor({ children }: EditorProps) {
  const [drive] = useSelectedDrive();
  const { db } = useRelationalDb();
  const [count, setCount] = useState<number>();
  useEffect(() => {
    if (!db) return;
    void WorkOrderIndex.query(drive.header.id, db)
      .selectFrom("work_orders")
      .selectAll()
      .where("closed", "=", false)
      .execute()
      .then((rows) => setCount(rows.length));
  }, [db, drive.header.id]);
  return (
    <section>
      <output aria-label="Open jobs">{count}</output>
      {children}
    </section>
  );
}
