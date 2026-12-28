// @vitest-environment happy-dom
import { cleanup } from "@testing-library/react";
import { createZip } from "document-model";
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { Invoice } from "../document-models/invoice/index.js";
import { editors } from "../editors/editors.js";
import { renderEditor, screen, waitFor } from "./grader-kit/ui.js";

afterEach(cleanup);

it("edits and reopens an April invoice through the registered editor", async () => {
  const module = editors.find((editor) =>
    editor.documentTypes.includes("project/invoice"),
  );
  expect(module, "No editor is registered for invoices").toBeDefined();
  const saved = await Invoice.utils.loadFromInput(
    readFileSync("fixtures/april.invoice.phd"),
  );
  const ui = await renderEditor(module!.Component, saved, Invoice.reducer);
  // The generated module lazy-loads the editor and its design system.
  const input = await screen.findByLabelText(
    /^Reference$/i,
    {},
    { timeout: 15_000 },
  );
  expect((input as HTMLInputElement).value).toBe("PO-2025-04");
  await ui.user.clear(input);
  await ui.user.type(input, "PO-CORRECTED-85");
  await ui.user.click(
    screen.getByRole("button", { name: /^Save reference$/i }),
  );
  await waitFor(() =>
    expect(ui.document().state.global.reference).toBe("PO-CORRECTED-85"),
  );
  const reopened = await Invoice.utils.loadFromInput(
    await createZip(ui.document()),
  );
  expect(reopened.header.id).toBe(saved.header.id);
  expect(reopened.state.global.reference).toBe("PO-CORRECTED-85");
});
