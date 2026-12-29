import {
  RunnerError,
  type RunnerArgsSchema,
  type RunnerContext,
} from "@powerhousedao/host-core";
import { buildArgs } from "@powerhousedao/shared/clis/args";
import { command, runSafely } from "cmd-ts";

/**
 * The argument only this package's `build` verbs read, by the classic
 * `ph build` definition. ph-run's runners have no `build`, so their schemas
 * leave it out.
 */
const IGNORE_TYPE_ERRORS = "--ignore-type-errors";

const invocation = command({
  name: "build",
  args: { ignoreTypeErrors: buildArgs.ignoreTypeErrors },
  handler: (args) => args,
});

/** `schema` with the argument only `build` reads. */
export function withBuildArgs(schema: RunnerArgsSchema): RunnerArgsSchema {
  return {
    ...schema,
    flags: [...schema.flags, IGNORE_TYPE_ERRORS],
    onlyFor: { ...schema.onlyFor, [IGNORE_TYPE_ERRORS]: ["build"] },
  };
}

/** `argv` split into `--ignore-type-errors` and everything else. */
function splitBuildArgs(argv: readonly string[], schema: RunnerArgsSchema) {
  const options = new Set(schema.options);
  const own: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.split("=")[0] === IGNORE_TYPE_ERRORS) {
      own.push(token);
      continue;
    }
    rest.push(token);
    // An option's value is not an argument.
    if (options.has(token) && i + 1 < argv.length) rest.push(argv[++i]);
  }
  return { own, rest };
}

/** `ctx` without `--ignore-type-errors`, for ph-run's parser, which does not
 * know it. */
export function withoutBuildArgs(
  ctx: RunnerContext,
  schema: RunnerArgsSchema,
): RunnerContext {
  return { ...ctx, argv: splitBuildArgs(ctx.argv ?? [], schema).rest };
}

/**
 * `--ignore-type-errors` as this invocation passed it, or undefined when it
 * did not. Another argument's value is not parsed here: a compound's later
 * member must not fail on it after an earlier one built.
 */
export async function ignoreTypeErrorsOf(
  ctx: RunnerContext,
  schema: RunnerArgsSchema,
  hostFile: string,
): Promise<boolean | undefined> {
  const { own } = splitBuildArgs(ctx.argv ?? [], schema);
  if (own.length === 0) return undefined;
  const result = await runSafely(invocation, own);
  if (result._tag === "error") {
    throw new RunnerError(`${hostFile}: ${result.error.config.message}`);
  }
  return result.value.ignoreTypeErrors;
}
