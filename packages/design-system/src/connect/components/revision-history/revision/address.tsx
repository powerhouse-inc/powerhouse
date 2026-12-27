import { useRenownProfile } from "@powerhousedao/reactor-browser";
import { formatEthAddress } from "../../../utils/address.js";
import { CodePopover } from "../../code-popover.js";
import { ENSAvatar } from "../../ens-avatar/ens-avatar.js";
import { FormattedJsonViewer } from "../../formatted-json-viewer.js";

export type AddressProps = {
  readonly address: `0x${string}` | undefined;
  readonly chainId: number | undefined;
};

export function Address(props: AddressProps) {
  const { address, chainId } = props;
  const profile = useRenownProfile(address);

  if (!address) return null;

  const shortenedAddress = formatEthAddress(address);

  return (
    <CodePopover
      content={<FormattedJsonViewer value={{ address }} />}
      trigger={
        <span
          title={profile?.name}
          className="flex w-fit cursor-pointer items-center gap-1 rounded-lg bg-muted p-1 text-xs text-muted-foreground"
        >
          <ENSAvatar
            address={address}
            chainId={chainId}
            avatarUrl={profile?.avatarUrl ?? profile?.userImage ?? undefined}
          />
          {shortenedAddress}
        </span>
      }
    />
  );
}
