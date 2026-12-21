import { Icon } from "#design-system";
import { showPHModal } from "@powerhousedao/reactor-browser";
import { HomeScreenItem, type HomeScreenItemSize } from "./home-screen-item.js";
type HomeScreenAddDriveItemProps = {
  readonly containerClassName?: string;
  /** The size of the drive tiles beside it. */
  readonly size?: HomeScreenItemSize;
};
export const HomeScreenAddDriveItem = function HomeScreenAddDriveItem(
  props: HomeScreenAddDriveItemProps,
) {
  const { containerClassName, size = "small" } = props;
  return (
    <HomeScreenItem
      title="Create New Drive"
      size={size}
      icon={
        size === "small" ? (
          <Icon name="PlusSquare" size={32} />
        ) : (
          // A dashed square the size of a drive's icon, so the row lines up.
          <span className="flex items-center justify-center rounded-2xl border-2 border-dashed border-current text-muted-foreground">
            <Icon name="Plus" size={32} className="size-1/3" />
          </span>
        )
      }
      onClick={() => showPHModal({ type: "addDrive" })}
      containerClassName={containerClassName}
    />
  );
};
