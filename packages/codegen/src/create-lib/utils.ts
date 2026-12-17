import { execSync } from "node:child_process";

const packageManagers = ["npm", "yarn", "pnpm", "bun"] as const;
const defaultPackageManager = "npm";

export type PackageManager = (typeof packageManagers)[number];

export function getPackageManager(userAgent?: string): PackageManager {
  if (!userAgent) {
    return defaultPackageManager;
  }

  const pkgSpec = userAgent.split(" ")[0];
  const pkgSpecArr = pkgSpec.split("/");
  const name = pkgSpecArr[0];

  if (packageManagers.includes(name as PackageManager)) {
    return name as PackageManager;
  } else {
    return defaultPackageManager;
  }
}

export const envPackageManager = getPackageManager(
  process.env.npm_config_user_agent,
);

/** The version of the pnpm running `ph init`, from the user agent pnpm sets,
 * else from `pnpm --version`; undefined when neither says. */
export function currentPnpmVersion(
  userAgent = process.env.npm_config_user_agent,
): string | undefined {
  const fromAgent = /^pnpm\/(\d+\.\d+\.\d+\S*)/.exec(userAgent ?? "")?.[1];
  if (fromAgent) return fromAgent;
  try {
    const out = execSync("pnpm --version", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    }).trim();
    return /^\d+\.\d+\.\d+\S*$/.test(out) ? out : undefined;
  } catch {
    return undefined;
  }
}
