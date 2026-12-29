import {
  readRunRecord,
  resolveOriginPlaceholders,
} from "@powerhousedao/host-core";
import { switchboardOfDrive } from "@powerhousedao/host-core/schema";
import { expect, vi } from "vitest";
import { GraphQLReactorClient } from "@powerhousedao/reactor-browser/graphql-client";
import { PROJECT_ROOT } from "./host-check.js";
import {
  reservePort,
  startProcess,
  temporaryDir,
} from "./host-fixture-process.js";

export async function withStack(
  name: string,
  command: string[],
  check: (stack: {
    server: string;
    client: string;
    verbs: Record<string, string>;
  }) => Promise<void>,
  cwd = PROJECT_ROOT,
) {
  const env = { PH_USER_DATA_DIR: temporaryDir() };
  const child = startProcess(command[0]!, command.slice(1), { cwd, env });
  const members = () =>
    Object.values(readRunRecord(cwd, name, env)?.members ?? {});
  const ports: number[] = [];
  try {
    await child.until(
      `${name} to report both members`,
      () => members().length >= 2,
    );
    const stack = members();
    const origin = (host: string) => {
      const address = stack.find((member) => member.host === host)?.outputs
        .origin;
      if (typeof address !== "string") throw Error(`Missing ${host} address`);
      ports.push(Number(new URL(address).port));
      return address;
    };
    await check({
      server: origin("switchboard"),
      client: origin("connect"),
      verbs: Object.fromEntries(stack.map(({ host, verb }) => [host, verb])),
    });
  } finally {
    // Connect can still be optimizing dependencies when the stack stops.
    const grace = 90_000;
    await child.stop(async () => {
      await vi.waitFor(
        async () => {
          for (const port of ports) await (await reservePort(port)).close();
        },
        { timeout: grace, interval: 150 },
      );
    }, grace);
  }
}

export async function followDrive(client: string, slug: string) {
  const response = await fetch(client + "/powerhouse.config.json");
  expect(response.ok).toBe(true);
  const { connect } = resolveOriginPlaceholders(await response.json(), client);
  const match = (item: { url?: string }) =>
    item.url && switchboardOfDrive(item.url)?.slug === slug;
  const drive = connect.drives.defaultDrives.find(match);
  expect(drive, `Connect has no remote drive for ${slug}`).toBeDefined();
  const target = switchboardOfDrive(drive.url)!;
  const metadata = await fetch(drive.url, {
    signal: AbortSignal.timeout(20_000),
  }).catch((cause) => {
    throw Error(`Connect's ${slug} link is unreachable at ${drive.url}`, {
      cause,
    });
  });
  expect(metadata.ok).toBe(true);
  const served = await metadata.json();
  const page = await fetch(client);
  expect(page.ok).toBe(true);
  expect(page.headers.get("content-type")).toContain("text/html");
  expect(await page.text()).toBeTruthy();
  const browser = new GraphQLReactorClient({
    url: target.graphql,
    realtime: false,
  });
  try {
    const { header } = await browser.get(slug);
    expect(served).toMatchObject({ id: header.id, slug });
    return { document: header, graphql: target.graphql, connect };
  } finally {
    browser.dispose();
  }
}
