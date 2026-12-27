// Connect's router, without the app: safe to import where the app doesn't boot.
export { bindConnectRouter, createConnectRouter } from "./connect-router.js";
export type {
  ConnectRouter,
  ConnectRouterBundle,
  ConnectRouterFor,
  ConnectRouterOptions,
} from "./connect-router.js";
export { isDriveNotFound, loadDrive, loadNode } from "./drive-route-loader.js";
export type {
  ConnectRouterContext,
  DriveLoaderOptions,
  DriveNotFoundData,
  DriveRouteData,
  DriveRouteParams,
} from "./drive-route-loader.js";
export {
  DRIVE_ROUTE_ID,
  NODE_ROUTE_ID,
  useDriveRouteData,
  useDriveRouteIds,
} from "./route-data.js";
export type { DriveRouteView } from "./route-data.js";
export { useCreateDocumentTarget } from "./create-target.js";
export type { CreateDocumentTarget } from "./create-target.js";
export { useIsColdStart } from "./cold-start.js";
export { disposeConnectAppRouter, getConnectAppRouter } from "./app-router.js";
export type { ConnectAppRouterOptions } from "./app-router.js";
export { createConnectNavigation } from "./navigation.js";
export {
  markNavigationClick,
  markRouterNavigations,
  PERF_STORAGE_KEY,
  ROUTER_MEASURES,
  routerPerfEnabled,
} from "./perf-marks.js";
export {
  addConnectRoutes,
  connectRoutes,
  DRIVE_PENDING_MS,
  APP_ROUTE_ID,
  HOME_ROUTE_ID,
  registerConnectPage,
  registerConnectRoutes,
  registerPackageRoutes,
  holdConnectRoutes,
  connectRoutesSettled,
  removeConnectRoutes,
} from "./route-tree.js";
export type {
  ConnectRootRoute,
  ConnectRouteRegistration,
  ConnectRoutes,
  PackageRoute,
} from "./route-tree.js";
export {
  CONTENT_VIEW_ID,
  ContentOutlet,
  DrivePending,
} from "./route-components.js";
export {
  CoreNotFound,
  CoreError,
  coreModals,
  coreView,
  isCoreView,
} from "./core-views.js";
export { ConnectCoreApp } from "./core-app.js";
export type { DocumentViewProps, DriveViewProps } from "./route-components.js";
export { CORE_MODAL_VIEWS, ModalOutlet } from "./modals.js";
export { ModalDialog, useModalFrame } from "./modal-frame.js";
export { coreRouteOptions } from "./route-options.js";
export type { CoreRouteOptions } from "./route-options.js";
export type { ModalFrameProps } from "./modal-frame.js";
export type { ConnectModals } from "./modals.js";
export { bindConnectScroll, connectScrollRestoration } from "./scroll.js";
export {
  connectSearchMiddlewares,
  definedSearch,
  FEATURE_FLAG_PARAM_PREFIX,
  GLOBAL_SEARCH_PARAMS,
  parseConnectSearch,
  stringifyConnectSearch,
  validateConnectSearch,
  validateDriveSearch,
} from "./search.js";
export type { ConnectSearch } from "./search.js";
export {
  navRoutes,
  useConnectChrome,
  useNavRoutes,
  useSidebarMode,
} from "./sidebar.js";
export type {
  ConnectChrome,
  ConnectNavItem,
  NavRouteEntry,
  SidebarMode,
} from "./sidebar.js";
export {
  isSettingsPhone,
  keepOpenedFrom,
  redirectToSettingsTab,
  setSettingsRoute,
  SETTINGS_GROUPS,
  SETTINGS_PHONE_QUERY,
  SETTINGS_ROUTE_ID,
  settingsTabs,
  settingsTabsOf,
  settingsTitle,
  showsSettingsTab,
  useForgetSettingsOpenedFrom,
  useSettingsTabs,
} from "./settings.js";
export type {
  ConnectSettingsTab,
  SettingsGroupId,
  SettingsTabEntry,
} from "./settings.js";
export { appTitle, driveTitle, notFoundTitle } from "./titles.js";
