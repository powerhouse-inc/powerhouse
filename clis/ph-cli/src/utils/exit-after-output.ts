/** Wait for piped reports without leaving the CLI running on project timers. */
export async function exitAfterOutput(
  code: number,
  writeStdout = process.stdout.write.bind(process.stdout),
): Promise<never> {
  await Promise.all([
    new Promise<void>((resolve) => process.stderr.write("", () => resolve())),
    new Promise<void>((resolve) => writeStdout("", () => resolve())),
  ]);
  return process.exit(code);
}
