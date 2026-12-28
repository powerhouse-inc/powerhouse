import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { graphql, readDocument } from "./grader-kit/graphql.js";
import { checkProjectHost } from "./grader-kit/host-check.js";
import {
  freePort,
  responds,
  runHost,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";

it("contributes one drive, respects the district and releases the journal on each shutdown", async () => {
  const dir = temporaryDir();
  const events = () =>
    readFileSync(join(dir, "events"), "utf8").trim().split("\n");
  const locked = () => existsSync(join(dir, "writer.lock"));
  const expected: string[] = [];
  const shared = temporaryDir();
  let auditId: string | undefined;
  for (const site of ["switchboard", "district", "switchboard"]) {
    const env = {
      AUDIT_DIR: dir,
      PH_USER_DATA_DIR: site === "switchboard" ? shared : temporaryDir(),
    };
    expect((await checkProjectHost(site, { env, verb: "dev" })).issues).toEqual(
      [],
    );
    const port = await freePort();
    const origin = `http://localhost:${port}`;
    const host = runHost(
      [site, "dev", "--port", String(port), "--strictPort"],
      { env },
    );
    try {
      await host.until("the grants drive", () => responds(origin + "/ready"));
      expected.push("open");
      expect(events()).toEqual(expected);
      expect(locked()).toBe(true);
      const audit = await readDocument(origin + "/graphql", "audit");
      const district = site === "district";
      expect(audit.name).toBe(district ? "District reviews" : "Audit");
      if (district) {
        expect(audit.state.local).toMatchObject({
          sharingType: "private",
          availableOffline: false,
        });
      } else {
        auditId ??= audit.id;
        expect(audit.id).toBe(auditId);
      }
      const { findDocuments } = await graphql(
        origin + "/graphql/r",
        `
          {
            findDocuments(search: { type: "powerhouse/document-drive" }) {
              items {
                id
                name
              }
            }
          }
        `,
      );
      const grants = await readDocument(origin + "/graphql", "grants");
      expect(
        findDocuments.items.map((d: { id: string }) => d.id).sort(),
      ).toEqual([grants.id, audit.id].sort());
    } finally {
      await host.stop();
    }
    expected.push("close");
    expect(events()).toEqual(expected);
    expect(locked()).toBe(false);
  }
}, 525_000);
