import type { IRenown } from "@renown/sdk/node";

// Singleton instance of Renown
let renownInstance: IRenown | null = null;

/**
 * The Renown login in the home folder (`~/.ph/identities/renown`): one per
 * Renown, and a command uses the project's (`auth.renown.url`, else
 * `PH_CONNECT_RENOWN_URL`, else the only login or the default's). Its key is
 * the login's own: PH_RENOWN_PRIVATE_KEY names a switchboard's instance key,
 * never the login's.
 */
export async function getRenown(
  baseUrl?: string,
  opts: { prepareLogin?: boolean } = {},
): Promise<IRenown> {
  if (!renownInstance) {
    const { homeLoginRenown } = await import("@renown/sdk/identity");
    // The login of the Renown named, else the project's, else
    // PH_CONNECT_RENOWN_URL's, else the only one (see readLogin).
    renownInstance = await homeLoginRenown({
      appName: "ph-cli",
      ...(baseUrl ? { baseUrl } : {}),
      projectDir: process.cwd(),
      ...(opts.prepareLogin ? { prepareLogin: true } : {}),
    });
  }
  return renownInstance;
}

/**
 * The selected Renown login, for a command that cannot act without one.
 * Throws with what to run when it is missing: which Renown, and the logins
 * there are.
 */
export async function requireRenownLogin(): Promise<IRenown> {
  const renown = await getRenown();
  if (renown.user) return renown;
  const { selectedRenown } =
    await import("@powerhousedao/shared/clis/identity");
  const { notLoggedInLines } = await import("./identity.js");
  throw new Error(
    notLoggedInLines(
      selectedRenown({ projectDir: process.cwd() }, process.env),
    ).join("\n"),
  );
}
