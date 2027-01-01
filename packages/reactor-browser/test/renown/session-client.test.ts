import {
  createReactorClientProxy,
  MessageRouter,
} from "@powerhousedao/reactor/rpc";
import { afterEach, expect, it, vi } from "vitest";
import { GraphQLReactorClient } from "../../src/graphql-client/graphql-reactor-client.js";
import { notifyReactorClientCredentialsChanged } from "../../src/renown/session.js";

afterEach(() => {
  window.ph = {};
});

it("does not dispatch a GraphQL credential notification through a worker client", () => {
  const router = new MessageRouter();
  const post = vi.fn();
  router.attach({ post, onMessage: () => () => {}, close: () => {} });
  window.ph = { reactorClient: createReactorClientProxy(router) };
  notifyReactorClientCredentialsChanged();
  expect(post).not.toHaveBeenCalled();
  router.detach();
});

it("still notifies the GraphQL client when credentials change", () => {
  const client = new GraphQLReactorClient({
    url: "https://host.test/graphql",
    realtime: false,
  });
  const notify = vi.spyOn(client, "notifyCredentialsChanged");
  window.ph = { reactorClient: client };
  notifyReactorClientCredentialsChanged();
  expect(notify).toHaveBeenCalledOnce();
});
