import { fetchRenownProfile, type RenownProfile } from "@renown/sdk";
import { useEffect, useState } from "react";
import { useRenown } from "./renown.js";

const profiles = new Map<string, Promise<RenownProfile | undefined>>();

/** One request per person, shared by everything that shows them. */
function loadProfile(
  baseUrl: string,
  address: `0x${string}`,
): Promise<RenownProfile | undefined> {
  const key = `${baseUrl} ${address.toLowerCase()}`;
  const known = profiles.get(key);
  if (known) return known;
  const loading = fetchRenownProfile({ address }, baseUrl).then((profile) => {
    // Not found and not reachable look the same here, so a later mount asks again.
    if (!profile) profiles.delete(key);
    return profile;
  });
  profiles.set(key, loading);
  return loading;
}

/**
 * The Renown profile of any wallet address, with the name and picture
 * renown.id shows; undefined while it loads and for an address without one.
 */
export function useRenownProfile(
  address: `0x${string}` | undefined,
): RenownProfile | undefined {
  const baseUrl = useRenown()?.baseUrl;
  const [profile, setProfile] = useState<RenownProfile>();

  useEffect(() => {
    setProfile(undefined);
    if (!address || !baseUrl) return;
    let cancelled = false;
    void loadProfile(baseUrl, address).then((loaded) => {
      if (!cancelled) setProfile(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [address, baseUrl]);

  return profile;
}
