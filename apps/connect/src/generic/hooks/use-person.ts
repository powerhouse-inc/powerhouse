import {
  useRenown,
  useRenownProfile,
  useUser,
} from "@powerhousedao/reactor-browser";

/** The signed-in person as Renown shows them; undefined when signed out. */
export function usePerson() {
  const user = useUser();
  const renownUrl = useRenown()?.baseUrl.replace(/\/+$/, "");
  // A stored sign-in can predate what Renown sends now, so ask when it does.
  const loaded = useRenownProfile(
    user?.profile?.avatarUrl ? undefined : user?.address,
  );
  if (!user) return undefined;
  const profile = user.profile?.avatarUrl ? user.profile : loaded;
  return {
    address: user.address,
    name:
      profile?.name ||
      user.ens?.name ||
      profile?.username ||
      user.profile?.username ||
      undefined,
    avatarUrl:
      profile?.avatarUrl ||
      profile?.userImage ||
      user.profile?.userImage ||
      user.ens?.avatarUrl ||
      undefined,
    // Renown has no page for an address without a profile.
    profileUrl:
      renownUrl && profile ? `${renownUrl}/profile/${user.address}` : undefined,
  };
}
