import {
  canonicalRenownUrl,
  listLogins,
  sameRenown,
} from "@powerhousedao/shared/clis/identity";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import os from "node:os";
import path from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The Renown `ph init` ties a new project to, from `--renown` and the logins
 * on this computer: written to the project's `auth.renown.url` and
 * `connect.renown.url`. Empty when the project stays on the default Renown,
 * as before. Throws with what to run when it cannot tell which.
 */
export function projectRenownForInit(o: {
  renown?: string;
  projectPath: string;
  env?: Env;
  now?: number;
}): { renownUrl?: string; notice?: string } {
  // The global ~/.ph project (`ph setup-globals`) is no project of a Renown.
  if (path.resolve(o.projectPath) === path.join(os.homedir(), ".ph")) {
    return {};
  }
  const logins = listLogins(o.env, o.now).filter((login) => !login.expired);
  if (o.renown) {
    const renownUrl = canonicalRenownUrl(o.renown);
    if (!logins.some((login) => sameRenown(login.renownUrl, renownUrl))) {
      throw new Error(`Run ph login --renown-url ${renownUrl} first.`);
    }
    return { renownUrl };
  }
  if (logins.length === 0) return {};
  if (logins.length === 1) {
    const [login] = logins;
    if (sameRenown(login.renownUrl, DEFAULT_RENOWN_URL)) return {};
    return {
      renownUrl: login.renownUrl,
      notice: `This project uses Renown ${login.renownUrl}, where you are logged in. Pass --renown to choose another.`,
    };
  }
  throw new Error(
    `You are logged in at ${logins.map((login) => login.renownUrl).join(", ")}. Choose one: ph init --renown <url>`,
  );
}
