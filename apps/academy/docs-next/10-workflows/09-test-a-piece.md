---
title: Test a piece
description: Test a piece's actions and triggers with Vitest and the mock contexts of `@powerhousedao/pieces-framework`, check that the piece lists every block, type-check it, and try a block in Workflow Studio. Read it when you write or change a piece.
---

# Test a piece

An action's `run` is an async function, and a test can call it without a workflow. `@powerhousedao/pieces-framework` exports two mock contexts for that: `createMockActionContext` and `createMockPollingTriggerContext`. The project's `test` script runs the tests in `pieces/` with the rest.

## Test an action

Build a context with `createMockActionContext`, add the auth the action reads, and call `run`. Replace the service with a mock of `httpClient.sendRequest`:

```ts
// pieces/crm/crm.test.ts
import {
  AppConnectionType,
  createMockActionContext,
} from "@powerhousedao/pieces-framework";
import { httpClient } from "@powerhousedao/pieces-framework/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crm } from "./index.js";
import { crmGetRecordAction } from "./lib/actions/get-record.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crm piece", () => {
  it("lists every block", () => {
    expect(Object.keys(crm.actions())).toEqual(["get-record"]);
    expect(Object.keys(crm.triggers())).toEqual(["new-record"]);
  });

  it("reads a record", async () => {
    const send = vi.spyOn(httpClient, "sendRequest").mockResolvedValue({
      status: 200,
      headers: {},
      body: { id: "rec_1", name: "Acme" },
    });
    const context = createMockActionContext<typeof crmGetRecordAction.props>({
      propsValue: { recordId: "rec_1" },
    });

    const output = await crmGetRecordAction.run({
      ...context,
      auth: {
        type: AppConnectionType.CUSTOM_AUTH,
        props: { baseUrl: "https://crm.test", apiKey: "test-key" },
      },
    });

    expect(output).toEqual({ id: "rec_1", name: "Acme" });
    expect(send).toHaveBeenCalledOnce();
  });
});
```

- The mock context has `auth: undefined`. Set `auth` to the value the action receives in a run. See [Connections and secrets](07-connections-and-secrets.md#read-the-credentials).
- Its `store` keeps nothing: `get` returns `null`. To test code that reads the store, replace `store` with your own object.
- It has no `reactor`. To test an action that declares `requireReactor`, add a `reactor` object with the methods the action calls.

## Check that the piece lists every block

A test that imports an action from its own file passes even when the piece leaves the action out of `actions`. The `lists every block` test imports `pieces/crm/index.ts` and checks the names in `crm.actions()` and `crm.triggers()`. It also fails when `index.ts` doesn't load.

## Test a polling trigger

`createMockPollingTriggerContext({ propsValue })` adds `setSchedule` to the action context. Pass `onSetSchedule` to see the interval that `onEnable` asks for. The scaffold's trigger calls `pollingHelper`, which keeps its cursor in `context.store`. Test your `items` function on its own, or give the context a store that keeps values.

## Test the sign-in

`validate` and `getConnectionIdentifier` receive the flat auth value. Move the calls they make into functions of your own in `lib/`, and test those functions with the field values, such as `{ baseUrl, apiKey }`.

## Type-check the piece

Vitest doesn't check types. Run `npm run tsc`, or the same script with the project's package manager. The framework's types catch a trigger without `type`, a `validate` that returns the wrong shape, and `context.auth` read as flat props. `ph build` runs `tsc` too. See [Check your work](../01-get-started/07-check-your-work.md).

## Try it in Workflow Studio

1. Run `ph build`, and keep `ph vetra` running.
2. Add the block to a draft workflow, with a connection.
3. Click **Test step**. The step runs once, with its `test` hook when it has one, and Studio shows the output or the error.

A test run is recorded in the run journal as a run of the kind `test`. A trigger's **Test trigger** calls its `test` hook, or returns its `sampleData` when it has none.
