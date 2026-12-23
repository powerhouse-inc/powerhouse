/**
 * Whether the wallet picker is open, shared by the controller (outside React)
 * and the picker component (inside it), plus the pending login to reject when
 * the person closes the picker without connecting.
 */
// Function properties, not methods: they are closures with no `this`, so the
// picker may pass them around unbound (useSyncExternalStore does).
export interface PickerState {
  isOpen: () => boolean;
  subscribe: (listener: () => void) => () => void;
  open: () => void;
  /** Close after a connection: nothing to cancel. */
  dismiss: () => void;
  /** The person closed the picker: reject the pending login. */
  cancel: () => void;
  setPendingReject: (reject: ((error: Error) => void) | null) => void;
}

export function createPickerState(): PickerState {
  let open = false;
  let pendingReject: ((error: Error) => void) | null = null;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    if (open === next) return;
    open = next;
    for (const listener of listeners) listener();
  };
  return {
    isOpen: () => open,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: () => set(true),
    dismiss: () => set(false),
    cancel: () => {
      const reject = pendingReject;
      pendingReject = null;
      set(false);
      reject?.(new Error("Login cancelled by user"));
    },
    setPendingReject: (reject) => {
      pendingReject = reject;
    },
  };
}
