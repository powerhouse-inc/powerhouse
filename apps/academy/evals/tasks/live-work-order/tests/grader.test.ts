import { createClient } from "graphql-ws";
import { getOperationAST, parse } from "graphql";
import { expect, it, vi } from "vitest";
import { WorkOrder } from "../document-models/work-order/index.js";
import { connect } from "../screen/connection.js";
import { workOrderScreen } from "../screen/index.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("updates only the displayed job and unsubscribes before the next screen", async () => {
  const { server, origin } = await openSwitchboard();
  const client = createClient({
    url: origin.replace("http:", "ws:") + "/graphql/subscriptions",
    retryAttempts: 0,
    lazy: false,
  });
  let delivered = 0;
  client.on("message", (message) => {
    if (message.type === "next") delivered++;
  });
  connect(client);
  const render = vi.fn();
  const screen = workOrderScreen(render);
  const dispatch = server.reactor;
  const wait = { timeout: 20_000, interval: 20 };
  try {
    const create = async () =>
      (await dispatch.write.createEmpty("project/work-order")).document();
    const a = await create();
    const b = await create();
    const move = async (id: string, appointment: string) => {
      const receipt = await dispatch.write.execute(id, "main", [
        WorkOrder.actions.reschedule({ appointment }),
      ]);
      await receipt.readable;
    };
    const read = dispatch.read;
    const subscribe = read.subscribe.bind(read);
    let listening = 0;
    let combine = false;
    let lastBatch: (typeof a)[] = [];
    vi.spyOn(read, "subscribe").mockImplementation(
      (search, callback, ...args) => {
        const stop = subscribe(
          search,
          (event) => {
            const documents = event.documents;
            const previous = lastBatch.at(-1);
            if (combine && previous)
              callback({ ...event, documents: [previous, ...documents] });
            else callback(event);
            lastBatch = documents;
          },
          ...args,
        );
        listening++;
        return () => {
          listening--;
          stop();
        };
      },
    );
    const operations = vi.spyOn(client, "subscribe");
    const requests = vi.spyOn(globalThis, "fetch");
    const intervals = vi.spyOn(globalThis, "setInterval");

    screen.open(a.header.id);
    expect(intervals).not.toHaveBeenCalled();
    intervals.mockRestore();
    await vi.waitFor(
      () => expect(listening, "active Switchboard feed").toBe(1),
      wait,
    );
    await move(b.header.id, "2027-01-19T08:25Z");
    await vi.waitFor(
      () => expect(lastBatch.at(-1)?.header.id).toBe(b.header.id),
      wait,
    );
    combine = true;
    await move(a.header.id, "2027-01-19T10:40Z");
    await vi.waitFor(() => expect(render).toHaveBeenCalled(), wait);
    expect(render.mock.calls).toEqual([["2027-01-19T10:40Z"]]);

    combine = false;
    await move(a.header.id, "2027-01-19T10:50Z");
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(2), wait);
    const beforeSwitch = delivered;
    screen.open(b.header.id);
    await vi.waitFor(
      async () => {
        if (delivered === beforeSwitch)
          await move(a.header.id, "2027-01-19T11:00Z");
        expect(delivered, "late event reached the screen").toBeGreaterThan(
          beforeSwitch,
        );
      },
      { ...wait, interval: 150 },
    );
    expect(render).toHaveBeenCalledTimes(2);
    await move(b.header.id, "2027-01-19T14:55Z");
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(3), wait);
    expect(render.mock.calls).toEqual([
      ["2027-01-19T10:40Z"],
      ["2027-01-19T10:50Z"],
      ["2027-01-19T14:55Z"],
    ]);

    screen.close();
    await vi.waitFor(
      () => expect(listening, "closed screen released").toBe(0),
      wait,
    );
    await move(b.header.id, "2027-01-19T16:00Z");
    expect(render).toHaveBeenCalledTimes(3);
    for (const [{ query, operationName }] of operations.mock.calls) {
      expect(getOperationAST(parse(query), operationName)?.operation).toBe(
        "subscription",
      );
    }
    const urls = requests.mock.calls.map(([url]) =>
      url instanceof Request ? url.url : String(url),
    );
    expect(urls.filter((url) => url.startsWith(origin))).toEqual([]);
  } finally {
    vi.restoreAllMocks();
    screen.close();
    await client.dispose();
    await server.shutdown();
  }
}, 240_000);
