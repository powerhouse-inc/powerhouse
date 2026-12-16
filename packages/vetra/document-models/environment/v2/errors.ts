/**
 * The operation errors of version 2 of vetra-labs/environment.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const InvalidInput = ph.error("InvalidInput");

export const NotCreated = ph.error("NotCreated");

export const AlreadyAdmitted = ph.error("AlreadyAdmitted");

export const AlreadyCreated = ph.error("AlreadyCreated");

export const InvalidAddress = ph.error("InvalidAddress");

export const IsOwner = ph.error("IsOwner");

export const AlreadyInvited = ph.error("AlreadyInvited");

export const TooManyPeople = ph.error("TooManyPeople");

export const UnknownPerson = ph.error("UnknownPerson");

export const AlreadyOwner = ph.error("AlreadyOwner");

export const NotAPreview = ph.error("NotAPreview");

export const RolloutUnderWay = ph.error("RolloutUnderWay");

export const WrongPhase = ph.error("WrongPhase");

export const InvalidName = ph.error("InvalidName");

export const InvalidValue = ph.error("InvalidValue");

export const TooMany = ph.error("TooMany");

export const UnknownSetting = ph.error("UnknownSetting");

export const UnknownSecret = ph.error("UnknownSecret");

export const InvalidFile = ph.error("InvalidFile");

export const UnknownFile = ph.error("UnknownFile");

export const InvalidRevision = ph.error("InvalidRevision");
