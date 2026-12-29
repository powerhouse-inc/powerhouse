// @ts-check
import site from "../switchboard/host.js";

export default /** @satisfies {PHHost} */ ({
  ...site,
  name: "district",
  reactor: {
    ...site.reactor,
    drives: [
      ...site.reactor.drives,
      {
        slug: "audit",
        name: "District reviews",
        sharingType: "private",
        availableOffline: false,
      },
    ],
  },
});
