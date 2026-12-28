import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { afterAll, expect, it } from "vitest";
import { bookingWorkflow, sendToRoute } from "../dispatch/booking.js";
import { Route } from "../document-models/route/index.js";
import { workflowHost } from "./grader-kit/workflow-host.js";

let host: Awaited<ReturnType<typeof workflowHost>>;
let workflowId: string;

prepareFixture(async () => {
  host = await workflowHost("route");
  expect(
    host.server.modelManifest().map((entry) => entry.documentType),
  ).toContain("dispatch/route");
  workflowId = await host.create(
    "powerhouse/workflow",
    bookingWorkflow(await host.localConnection()),
  );
}, 180_000);

afterAll(async () => {
  await host?.close();
}, 60_000);

it("publishes and enables Send to route for the booking button", async () => {
  const workflow = await host.client.get(workflowId);
  expect(workflow.state.global).toMatchObject({
    name: "Send to route",
    status: "ENABLED",
    published: { trigger: { triggerName: "manual" } },
  });
});

it("journals both bookings and appends one stop to each selected route", async () => {
  const visits = [
    { jobId: "J-31", address: "29 Quarry Lane, Unit 3", window: "09:20–10:00" },
    { jobId: "J-45", address: "7 O'Neil Avenue", window: "14:00–16:30" },
  ];
  const routes = await Promise.all(
    ["north", "south"].map(async (area) => {
      const stops = [1, 2].map((i) => ({
        jobId: `${area}-${i}`,
        address: `${i} Park`,
        window: "early",
      }));
      const routeId = await host.create(
        "dispatch/route",
        stops.map((stop) => Route.actions.addStop(stop)),
      );
      return { stops, routeId };
    }),
  );
  for (const [i, visit] of visits.entries()) {
    const { routeId, stops } = routes[i]!;
    const booking = { routeId, ...visit };
    const run = await sendToRoute(host.url, workflowId, booking);
    expect(run.status, run.error).toBe("SUCCEEDED");
    const journal = await host.runs(workflowId);
    expect(journal).toHaveLength(i + 1);
    expect(journal).toContainEqual(
      expect.objectContaining({
        id: run.runId,
        workflowId,
        triggerKind: "manual",
        triggerPayload: booking,
        status: "SUCCEEDED",
      }),
    );
    stops.push(visit);
    for (const route of routes) {
      expect((await host.client.get(route.routeId)).state.global).toEqual({
        stops: route.stops,
      });
    }
  }
}, 120_000);
