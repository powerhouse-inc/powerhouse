import { watchWorkOrder } from "./watch.js";

export function workOrderScreen(render: (appointment: string) => void) {
  let unsubscribe: (() => void) | undefined;
  return {
    open(id: string) {
      unsubscribe?.();
      unsubscribe = watchWorkOrder(id, render);
    },
    close() {
      unsubscribe?.();
      unsubscribe = undefined;
    },
  };
}
