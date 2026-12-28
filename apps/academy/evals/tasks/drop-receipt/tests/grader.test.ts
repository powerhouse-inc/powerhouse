// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { generateId } from "document-model";
import { afterEach, expect, it, vi } from "vitest";
import { ExpenseReport } from "../document-models/expense-report/index.js";
import Editor from "../editors/expense-report-editor/editor.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { apply } from "./grader-kit/model.js";

const bytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const fileName = "taxi-receipt.png";
const mimeType = "image/png";
const hash = createHash("sha256").update(bytes).digest("hex");
const ref = "attachment://v1:" + hash;

function fileService(documentId: string) {
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const header = {
    hash,
    fileName,
    mimeType,
    sizeBytes: bytes.length,
    status: "available",
  };
  let stored: Uint8Array | undefined;
  let attempts = 0;
  const service = {
    reserve(options: { clientHash: string; documentId: string }) {
      if (options.clientHash !== hash || options.documentId !== documentId) {
        return Promise.reject(new Error("Wrong receipt or report"));
      }
      return Promise.resolve({
        ref,
        async send(file: Blob) {
          const attempt = attempts++;
          await gates[attempt]!.promise;
          if (attempt === 0) throw new Error("Connection interrupted");
          stored = new Uint8Array(await file.arrayBuffer());
          return { header, hash, ref };
        },
      });
    },
    get(reference: string, options: { documentId: string }) {
      if (!stored || reference !== ref || options.documentId !== documentId) {
        return Promise.reject(new Error("Photo unavailable"));
      }
      return Promise.resolve({ header, body: new Blob([stored]).stream() });
    },
  };
  return { service, gates, attempts: () => attempts, stored: () => stored };
}

function browserFiles() {
  const blobs = new Map<string, Blob>();
  const downloads: { name: string; blob?: Blob }[] = [];
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL(blob: Blob) {
        const url = "blob:http://localhost/" + generateId();
        blobs.set(url, blob);
        return url;
      }
      static revokeObjectURL(url: string) {
        blobs.delete(url);
      }
    },
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function () {
      downloads.push({ name: this.download, blob: blobs.get(this.href) });
    },
  );
  return { blobs, downloads };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("retries on the original row, previews the saved receipt and downloads its bytes after reopen", async () => {
  const [bus, taxi] = ["Airport bus", "Station taxi"].map((label) => ({
    id: generateId(),
    label,
  }));
  const report = apply(
    ExpenseReport,
    [bus, taxi].map((row) => ExpenseReport.actions.addExpense(row!)),
  );
  const id = report.header.id;
  const files = fileService(id);
  const { blobs, downloads } = browserFiles();
  const session = editorSession(ExpenseReport, [report]);
  Object.assign(session.store, { attachmentService: files.service });
  const ui = await session.mount(Editor);
  const row = (name: string) => screen.getByRole("group", { name });
  const target = () => within(row(taxi!.label));
  const file = new File([bytes], fileName, { type: mimeType });
  // happy-dom exposes an array for DataTransfer.files. Browsers also
  // support FileList.item() and DataTransferItem.getAsFile().
  const { items } = new DataTransfer();
  items.add(file);
  const dataTransfer = {
    types: ["Files"],
    items,
    files: Object.assign([file], {
      item: (index: number) => (index === 0 ? file : null),
    }),
  };
  fireEvent.dragOver(row(taxi!.label), { dataTransfer });
  fireEvent.drop(row(taxi!.label), { dataTransfer });
  for (let attempt = 0; attempt < 2; attempt++) {
    await waitFor(() => expect(files.attempts()).toBe(attempt + 1));
    expect(target().getByText(/Uploading/i)).toBeTruthy();
    expect(target().queryByText(/Uploaded/i)).toBeNull();
    expect(
      within(row(bus!.label)).queryByText(/Uploading|Uploaded|Retry/i),
    ).toBeNull();
    expect(files.stored()).toBeUndefined();
    await act(() => {
      files.gates[attempt]!.resolve();
      return files.gates[attempt]!.promise;
    });
    if (attempt === 0) {
      expect(await target().findByText(/Connection interrupted/)).toBeTruthy();
      expect(target().queryByText(/Uploaded/i)).toBeNull();
      await ui.user.click(target().getByRole("button", { name: "Retry" }));
    }
  }
  await target().findByText(/Uploaded/i);
  expect(target().queryByText(/Connection interrupted/)).toBeNull();
  const photo = () =>
    target().findByRole<HTMLImageElement>("img", { name: fileName });
  expect((await photo()).src).toBeTruthy();
  expect(Buffer.from(files.stored()!)).toEqual(bytes);
  const saved = session.saved(id);
  expect(saved.state.global.expenses).toEqual([
    { ...bus, receipt: null },
    { ...taxi, receipt: { file: ref, fileName, mimeType } },
  ]);

  ui.unmount();
  const reopened = editorSession(ExpenseReport, [saved]);
  Object.assign(reopened.store, { attachmentService: files.service });
  const next = await reopened.mount(Editor);
  const preview = blobs.get((await photo()).src);
  expect(Buffer.from(await preview!.arrayBuffer())).toEqual(bytes);
  expect(within(row(bus!.label)).queryByRole("img")).toBeNull();
  await next.user.click(target().getByRole("button", { name: "Download" }));
  await waitFor(() => expect(downloads).toHaveLength(1));
  const download = downloads[0]!;
  expect(download.name).toBe(fileName);
  expect(download.blob!.type).toBe(mimeType);
  expect(Buffer.from(await download.blob!.arrayBuffer())).toEqual(bytes);
});
