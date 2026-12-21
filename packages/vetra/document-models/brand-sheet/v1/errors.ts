/**
 * The operation errors of version 1 of powerhouse/brand-sheet.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const DuplicateLogoIdError = ph.error("DuplicateLogoIdError", {
  code: "DUPLICATE_LOGO_ID",
  description: "A logo with this id already exists.",
});

export const LogoNotFoundError = ph.error("LogoNotFoundError", {
  code: "LOGO_NOT_FOUND",
  description: "No logo with the given id was found.",
});

export const DuplicateColorIdError = ph.error("DuplicateColorIdError", {
  code: "DUPLICATE_COLOR_ID",
  description: "A color with this id already exists.",
});

export const ColorNotFoundError = ph.error("ColorNotFoundError", {
  code: "COLOR_NOT_FOUND",
  description: "No color with the given id was found.",
});

export const DuplicateTypefaceIdError = ph.error("DuplicateTypefaceIdError", {
  code: "DUPLICATE_TYPEFACE_ID",
  description: "A typeface with this id already exists.",
});

export const TypefaceNotFoundError = ph.error("TypefaceNotFoundError", {
  code: "TYPEFACE_NOT_FOUND",
  description: "No typeface with the given id was found.",
});

export const VoiceNotSetError = ph.error("VoiceNotSetError", {
  code: "VOICE_NOT_SET",
  description: "No voice block exists to update.",
});

export const DuplicateImageReferenceIdError = ph.error(
  "DuplicateImageReferenceIdError",
  {
    code: "DUPLICATE_IMAGE_REFERENCE_ID",
    description: "An image reference with this id already exists.",
  },
);

export const ImageReferenceNotFoundError = ph.error(
  "ImageReferenceNotFoundError",
  {
    code: "IMAGE_REFERENCE_NOT_FOUND",
    description: "No image reference with the given id was found.",
  },
);

export const DuplicateSuggestionIdError = ph.error(
  "DuplicateSuggestionIdError",
  {
    code: "DUPLICATE_SUGGESTION_ID",
    description: "A suggestion with this id already exists.",
  },
);

export const SuggestionNotFoundError = ph.error("SuggestionNotFoundError", {
  code: "SUGGESTION_NOT_FOUND",
  description: "No suggestion with the given id was found.",
});

export const SuggestionAlreadyResolvedError = ph.error(
  "SuggestionAlreadyResolvedError",
  {
    code: "SUGGESTION_ALREADY_RESOLVED",
    description: "The suggestion has already been resolved.",
  },
);
