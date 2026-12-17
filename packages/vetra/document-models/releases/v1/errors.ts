/**
 * The operation errors of version 1 of vetra-labs/releases.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const VersionChanged = ph.error("VersionChanged");

export const OtherPackage = ph.error("OtherPackage");

export const UnknownVersion = ph.error("UnknownVersion");

export const InstallerReplaced = ph.error("InstallerReplaced");
