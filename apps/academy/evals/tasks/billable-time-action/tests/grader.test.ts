import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { createMockActionContext } from "@powerhousedao/pieces-framework";
import { afterAll, describe, expect, it } from "vitest";
import { buildPackage, testMutations } from "./grader-kit/workflow-piece.js";

describe("the installed Billing piece", () => {
  let pkg: ReturnType<typeof buildPackage>;
  let bill: Awaited<ReturnType<typeof loadAction>>;

  async function loadAction() {
    const { piece } = await pkg.load("@ledger/piece-billing");
    expect(piece.displayName).toBe("Billing");
    const actions =
      typeof piece.actions === "function" ? piece.actions() : piece.actions;
    const action = actions?.["bill-time"];
    if (!action)
      throw new Error("The installed Billing piece has no bill-time action");
    return action;
  }

  prepareFixture(async () => {
    pkg = buildPackage();
    bill = await loadAction();
  }, 240_000);
  afterAll(() => pkg?.close());

  it("advertises Bill time and the three import fields to workflow authors", () => {
    expect(bill).toMatchObject({
      displayName: "Bill time",
      props: {
        description: { type: "SHORT_TEXT" },
        minutes: { type: "NUMBER" },
        hourlyRateCents: { type: "NUMBER" },
      },
    });
  });

  it.each([
    [60, 8731, 8731],
    [75, 8000, 10000],
    [1, 12029, 200],
    [1, 12030, 201],
    [1, 12031, 201],
    [35, 8031, 4685],
    [0, 3842, 0],
  ])(
    "bills %i minutes at %i cents per hour",
    async (minutes, hourlyRateCents, amountCents) => {
      const description = `Review #${hourlyRateCents} / ${minutes} min`;
      const context = createMockActionContext({
        propsValue: { description, minutes, hourlyRateCents },
      });
      expect(await bill.run(context)).toEqual({ description, amountCents });
    },
  );
});

it("includes a test that detects at least one rounding mistake", () => {
  testMutations("pieces/billing", ["truncate", "ceil"]);
}, 290_000);
