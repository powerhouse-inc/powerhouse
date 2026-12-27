import type { PHBackground } from "@powerhousedao/shared/clis";
import { normalizeBackground } from "@powerhousedao/shared/connect";
import { twMerge } from "tailwind-merge";
import { BackgroundLayers } from "../branding/background-layers.js";
import type { HomeScreenItemSize } from "./home-screen-item.js";
import { HomeBackgroundImage } from "./home-background-image.js";

type HomeScreenProps = {
  readonly children: React.ReactNode;
  readonly containerClassName?: string;
  /** The project's background (`connect.branding.homeBackground`, images
   * resolved); null or undefined keeps the bundled gradient. */
  readonly homeBackground?: PHBackground | null;
  /** The tiles' size: medium and large tighten the grid on phones. */
  readonly tileSize?: HomeScreenItemSize;
};

export const HomeScreen = function HomeScreen(props: HomeScreenProps) {
  const { children, containerClassName } = props;
  const background = normalizeBackground(props.homeBackground);
  const content = (
    <div
      className={twMerge(
        "relative isolate container mx-auto flex h-full flex-col",
        containerClassName,
      )}
    >
      {!background && <HomeBackgroundImage />}
      {/* Above the background, but isolated so a portalled modal paints over it. */}
      <div
        className={twMerge(
          props.tileSize && props.tileSize !== "small"
            ? "relative z-10 m-4 flex flex-wrap justify-center gap-2 pt-6 max-sm:mx-3 max-sm:my-2 max-sm:grid max-sm:grid-cols-4 max-sm:gap-x-1 max-sm:gap-y-3 max-sm:pt-3 sm:m-8 sm:gap-4 sm:pt-12 lg:gap-6"
            : "relative z-10 m-8 flex flex-wrap justify-center gap-4 pt-12 max-sm:mx-3 max-sm:my-2 max-sm:grid max-sm:grid-cols-4 max-sm:gap-x-1 max-sm:gap-y-3 max-sm:pt-3",
          props.tileSize === "large" && "max-sm:grid-cols-3",
          // tiles sit on the default gradient; over project art they get a
          // translucent panel so their labels stay readable
          background &&
            "rounded-2xl bg-background/75 px-6 pb-6 backdrop-blur-sm",
        )}
      >
        {children}
      </div>
    </div>
  );
  if (!background) return content;
  // The layers come first in the DOM and the content after them, so the
  // tiles paint above the art.
  return <BackgroundLayers background={background}>{content}</BackgroundLayers>;
};
