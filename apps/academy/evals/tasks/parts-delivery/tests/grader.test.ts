import { createZip } from "document-model";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WorkOrder } from "../document-models/work-order/index.js";

const delivery = {
  number: "DN-430",
  lines: [
    { partCode: "P-00072", quantity: 3, condition: "NEW" },
    { partCode: "P-94567", quantity: 15, condition: "REFURBISHED" },
  ],
};
const invalidCodes = [
  "P-1234",
  "P-123456",
  "P-1234x",
  "p-12345",
  " P-00001",
  "P-00001\n",
  "X-12345",
];
const { reducer, actions, utils } = WorkOrder;

function assignedOrder() {
  expect(actions.receiveDelivery).toBeTypeOf("function");
  return reducer(
    utils.createDocument(),
    actions.assignTechnician({ name: "Ari" }),
  );
}

describe("supplier import", () => {
  it("stores each whole delivery in a single global operation", async () => {
    const order = assignedOrder();
    expect(order.state.global.deliveries).toEqual([]);
    const second = {
      number: "DN-432",
      lines: [{ ...delivery.lines[1], partCode: "P-00000" }],
    };
    const one = reducer(order, actions.receiveDelivery(delivery));
    const two = reducer(one, actions.receiveDelivery(second));
    expect(two.state.global).toMatchObject({
      technician: "Ari",
      deliveries: [delivery, second],
    });
    expect(two.operations.global.slice(1).map((op) => op.action.type)).toEqual([
      "RECEIVE_DELIVERY",
      "RECEIVE_DELIVERY",
    ]);
    expect(two.operations.global.some((op) => op.error)).toBe(false);
    const saved = await utils.loadFromInput(await createZip(two));
    expect(saved.state.global).toEqual(two.state.global);
  });

  it.each([
    ...invalidCodes.map((partCode) => ({ partCode })),
    { condition: "USED" },
    { condition: "new" },
  ])(
    "rejects an invalid second line %j without a partial import",
    (invalid) => {
      const order = reducer(assignedOrder(), actions.receiveDelivery(delivery));
      const before = structuredClone(order.state.global);
      const bad = {
        number: "DN-431",
        lines: [delivery.lines[0], { ...delivery.lines[1], ...invalid }],
      };
      let action;
      try {
        action = actions.receiveDelivery(bad);
      } catch {
        expect(order.state.global).toEqual(before);
        return;
      }
      const result = reducer(order, action);
      expect(result.operations.global.at(-1)?.error).toBeTruthy();
      expect(result.state.global).toEqual(before);
    },
  );
});

it("lets an independent returns client import and call project/parts", () => {
  const consumer = mkdtempSync(join(tmpdir(), "returns-"));
  try {
    mkdirSync(join(consumer, "node_modules"));
    symlinkSync(
      process.cwd(),
      join(consumer, "node_modules", "project"),
      "dir",
    );
    const valid = ["P-01234", "P-00000", "P-99999", "P-94567"];
    const invalid = [...invalidCodes, null, 12345, ["P-12345"], {}];
    const output = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import { isPartCode } from "project/parts";
      const codes = ${JSON.stringify([...valid, ...invalid])};
      console.log(JSON.stringify(codes.map(value => isPartCode(value))));
    `,
      ],
      { cwd: consumer, encoding: "utf8" },
    );
    expect(JSON.parse(output)).toEqual([
      ...valid.map(() => true),
      ...invalid.map(() => false),
    ]);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});
