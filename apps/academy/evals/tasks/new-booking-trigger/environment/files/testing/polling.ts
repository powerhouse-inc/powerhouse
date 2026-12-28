import {
  createMockActionContext,
  createMockPollingTriggerContext,
} from "@powerhousedao/pieces-framework";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { feedProps } from "../pieces/scheduling/vendor.js";

export function pollingContext(feedUrl: string, file?: string) {
  const saved = new Map<string, unknown>(
    file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [],
  );
  function save() {
    if (file) writeFileSync(file, JSON.stringify([...saved]));
  }
  return {
    ...createMockPollingTriggerContext<typeof feedProps>({
      propsValue: { feedUrl },
    }),
    files: createMockActionContext({ propsValue: {} }).files,
    store: {
      put<T>(key: string, value: T) {
        saved.set(key, value);
        save();
        return Promise.resolve(value);
      },
      get<T>(key: string) {
        return Promise.resolve((saved.get(key) as T | undefined) ?? null);
      },
      delete(key: string) {
        saved.delete(key);
        save();
        return Promise.resolve();
      },
    },
  };
}
