import {
  createProcessorQuery,
  useSelectedDrive,
} from "@powerhousedao/reactor-browser";
import type { EditorProps } from "document-model";
import { WorkOrderIndex } from "../../processors/work-order-index/index.js";

const useWorkOrders = createProcessorQuery(WorkOrderIndex);

function OpenJobs({ id }: { id: string }) {
  const { result } = useWorkOrders(id, (db) =>
    db
      .selectFrom("work_orders")
      .select("document_id")
      .where("closed", "=", false)
      .compile(),
  );
  return <output aria-label="Open jobs">{result?.rows.length}</output>;
}

export default function Editor({ children }: EditorProps) {
  const [drive] = useSelectedDrive();
  return (
    <section>
      <OpenJobs id={drive.header.id} key={drive.header.id} />
      {children}
    </section>
  );
}
