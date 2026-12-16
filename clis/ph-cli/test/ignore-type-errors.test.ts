import { checkRunnerArgv } from "@powerhousedao/host-core";
import * as runConnect from "@powerhousedao/ph-run/runners/connect";
import * as runSwitchboard from "@powerhousedao/ph-run/runners/switchboard";
import { describe, expect, it } from "vitest";
import {
  argsSchema as connectArgs,
  verbs as connectVerbs,
} from "../src/runners/connect.js";
import {
  argsSchema as switchboardArgs,
  verbs as switchboardVerbs,
} from "../src/runners/switchboard.js";
import {
  buildServiceArgs,
  connectBuildServiceArgs,
} from "../src/services/service-args.js";

// A build that finds type errors where it can't ask tells the user to pass
// --ignore-type-errors. Every command that runs that build takes the flag.
describe("--ignore-type-errors, which the package build's type check names", () => {
  it("is taken by the `ph build` and `ph connect build` services", async () => {
    expect(
      (await buildServiceArgs(["--ignore-type-errors"])).ignoreTypeErrors,
    ).toBe(true);
    expect(
      (await connectBuildServiceArgs(["--ignore-type-errors"]))
        .ignoreTypeErrors,
    ).toBe(true);
    expect((await connectBuildServiceArgs()).ignoreTypeErrors).toBe(false);
  });

  const runners = [
    { host: "connect", schema: connectArgs, verbs: connectVerbs },
    { host: "switchboard", schema: switchboardArgs, verbs: switchboardVerbs },
  ];

  it.each(runners)(
    "is taken by `ph run $host build`, and refused by its other verbs",
    ({ host, schema, verbs }) => {
      const check = (verb: string) =>
        checkRunnerArgv(["--ignore-type-errors"], {
          host,
          runner: `@powerhousedao/ph-cli/runners/${host}`,
          schema,
          verb,
        });
      expect(check("build")).toEqual(["--ignore-type-errors"]);
      for (const verb of verbs.filter((verb) => verb !== "build")) {
        expect(() => check(verb)).toThrow(
          `hosts/${host}: the verb "${verb}" does not take --ignore-type-errors.`,
        );
      }
    },
  );

  it.each([
    { host: "connect", runner: runConnect },
    { host: "switchboard", runner: runSwitchboard },
  ])(
    "is not accepted by ph-run's own $host runner, which has no build",
    ({ host, runner }) => {
      expect(runner.verbs).not.toContain("build");
      for (const verb of runner.verbs) {
        expect(() =>
          checkRunnerArgv(["--ignore-type-errors"], {
            host,
            runner: `@powerhousedao/ph-run/runners/${host}`,
            schema: runner.argsSchema,
            verb,
          }),
        ).toThrow(
          new RegExp(
            `does not accept --ignore-type-errors\\.\\n  Hint: It accepts: (?!.*ignore-type-errors)`,
          ),
        );
      }
    },
  );
});
