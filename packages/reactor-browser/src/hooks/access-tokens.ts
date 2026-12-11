import type { AccessTokenService } from "../renown/access-tokens.js";
import type {
  AddPHGlobalEventHandler,
  SetPHGlobalValue,
  UsePHGlobalValue,
} from "../types/global.js";
import { makePHEventFunctions } from "./make-ph-event-functions.js";

const accessTokensEventFunctions = makePHEventFunctions("accessTokens");

/**
 * The app's access tokens (F3e part 2): set once a switchboard the app is
 * configured for is found to issue them; unset while none does.
 */
export const useAccessTokens: UsePHGlobalValue<AccessTokenService> =
  accessTokensEventFunctions.useValue;

/** Sets the app's access tokens; the host does this after boot. */
export const setAccessTokens: SetPHGlobalValue<AccessTokenService> =
  accessTokensEventFunctions.setValue;

export const addAccessTokensEventHandler: AddPHGlobalEventHandler =
  accessTokensEventFunctions.addEventHandler;
