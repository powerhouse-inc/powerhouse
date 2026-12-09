// What a `ph init` project generates and the fences can't see: its route tree.
// Every route id is accepted, with loose types.
import type { AnyRoute } from "@tanstack/react-router";

declare module "@tanstack/react-router" {
  interface FileRoutesByPath {
    [path: string]: {
      id: string;
      path: string;
      fullPath: string;
      preLoaderRoute: AnyRoute;
      parentRoute: AnyRoute;
    };
  }
}
