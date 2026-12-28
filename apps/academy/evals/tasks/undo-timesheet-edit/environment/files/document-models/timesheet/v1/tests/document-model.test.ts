import { expect, it } from "vitest";
import { Timesheet } from "../../index.js";

it("opens a new Timesheet document", () => {
  const document = Timesheet.utils.createDocument();
  expect(document.header.documentType).toBe("project/timesheet");
  expect(document.state.global).toMatchObject({ tuesdayMinutes: 0 });
});
