import { expect, it } from "vitest";
import { Proposal } from "../../index.js";

it("opens a new Proposal document", () => {
  const document = Proposal.utils.createDocument();
  expect(document.header.documentType).toBe("project/proposal");
  expect(document.state.global).toMatchObject({
    title: "Grant proposal",
    sections: ["summary", "impact", "costs"],
  });
});
