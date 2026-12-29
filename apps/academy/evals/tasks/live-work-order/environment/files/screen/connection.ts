import type { Client } from "graphql-ws";

let client: Client;

export function connect(connection: Client) {
  client = connection;
}

export function dispatch() {
  return client;
}
