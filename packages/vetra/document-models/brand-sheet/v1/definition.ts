/**
 * Version 1 of the Brand Sheet document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const MarkType = ph.enum("MarkType", {
  values: ["WORDMARK", "SYMBOL", "COMBINATION"],
});

export const Logo = ph.object("Logo", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    markType: ph.ref(MarkType, { required: true }),
    assetData: ph.String(),
    assetMediaType: ph.String(),
    assetFilename: ph.String(),
    assetUrl: ph.URL(),
  },
});

export const ColorRole = ph.enum("ColorRole", {
  values: ["PRIMARY", "SURFACE", "ACCENT", "SECONDARY", "TEXT"],
});

export const Color = ph.object("Color", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(ColorRole, { required: true }),
    name: ph.String({ required: true }),
    hex: ph.String({ required: true }),
    usage: ph.String({ required: true }),
  },
});

export const TypeRole = ph.enum("TypeRole", {
  values: ["HEADLINE", "BODY", "UI", "NUMERALS"],
});

export const Typeface = ph.object("Typeface", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(TypeRole, { required: true }),
    family: ph.String({ required: true }),
    alternatives: ph.list(ph.String({ required: true }), { required: true }),
    notes: ph.String(),
  },
});

export const Vocabulary = ph.object("Vocabulary", {
  fields: {
    prefer: ph.list(ph.String({ required: true }), { required: true }),
    avoid: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const Voice = ph.object("Voice", {
  fields: {
    qualities: ph.list(ph.String({ required: true }), { required: true }),
    guidance: ph.String({ required: true }),
    vocabulary: ph.ref(Vocabulary, { required: true }),
  },
});

export const ImageRef = ph.object("ImageRef", {
  fields: {
    id: ph.OID({ required: true }),
    data: ph.String(),
    mediaType: ph.String(),
    filename: ph.String(),
    url: ph.URL(),
  },
});

export const Imagery = ph.object("Imagery", {
  fields: {
    direction: ph.String(),
    include: ph.list(ph.String({ required: true }), { required: true }),
    avoid: ph.list(ph.String({ required: true }), { required: true }),
    references: ph.list(ph.ref(ImageRef, { required: true }), {
      required: true,
    }),
  },
});

export const SuggestionDecision = ph.enum("SuggestionDecision", {
  values: ["ACCEPTED", "DISMISSED"],
});

export const SuggestionResolution = ph.object("SuggestionResolution", {
  fields: {
    resolvedAt: ph.DateTime({ required: true }),
    decision: ph.ref(SuggestionDecision, { required: true }),
    comment: ph.String(),
    changeApplied: ph.Boolean({ required: true }),
  },
});

export const Suggestion = ph.object("Suggestion", {
  fields: {
    id: ph.OID({ required: true }),
    createdAt: ph.DateTime({ required: true }),
    agent: ph.String({ required: true }),
    content: ph.String({ required: true }),
    resolution: ph.ref(SuggestionResolution),
  },
});

export const AgentFeedback = ph.object("AgentFeedback", {
  fields: {
    readyForFeedback: ph.Boolean({ required: true }),
    suggestions: ph.list(ph.ref(Suggestion, { required: true }), {
      required: true,
    }),
  },
});

export const BrandSheetState = ph.object("BrandSheetState", {
  fields: {
    name: ph.String(),
    maxim: ph.String(),
    concept: ph.String(),
    logos: ph.list(ph.ref(Logo, { required: true }), { required: true }),
    colors: ph.list(ph.ref(Color, { required: true }), { required: true }),
    typography: ph.list(ph.ref(Typeface, { required: true }), {
      required: true,
    }),
    voice: ph.ref(Voice),
    imagery: ph.ref(Imagery),
    agentFeedback: ph.ref(AgentFeedback, { required: true }),
  },
});

export const SetProductNameInput = ph.input("SetProductNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const ClearProductNameInput = ph.input("ClearProductNameInput", {
  fields: { _: ph.Boolean() },
});

export const SetMaximInput = ph.input("SetMaximInput", {
  fields: { maxim: ph.String({ required: true }) },
});

export const ClearMaximInput = ph.input("ClearMaximInput", {
  fields: { _: ph.Boolean() },
});

export const SetConceptInput = ph.input("SetConceptInput", {
  fields: { concept: ph.String({ required: true }) },
});

export const ClearConceptInput = ph.input("ClearConceptInput", {
  fields: { _: ph.Boolean() },
});

export const AddLogoInput = ph.input("AddLogoInput", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    markType: ph.ref(MarkType, { required: true }),
    insertBefore: ph.OID(),
  },
});

export const UpdateLogoInput = ph.input("UpdateLogoInput", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String(),
    markType: ph.ref(MarkType),
  },
});

export const SetLogoAssetInput = ph.input("SetLogoAssetInput", {
  fields: {
    logoId: ph.OID({ required: true }),
    data: ph.String(),
    mediaType: ph.String(),
    filename: ph.String(),
    url: ph.URL(),
  },
});

export const ClearLogoAssetInput = ph.input("ClearLogoAssetInput", {
  fields: { logoId: ph.OID({ required: true }) },
});

export const RemoveLogoInput = ph.input("RemoveLogoInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderLogosInput = ph.input("ReorderLogosInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddColorInput = ph.input("AddColorInput", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(ColorRole, { required: true }),
    name: ph.String({ required: true }),
    hex: ph.String({ required: true }),
    usage: ph.String({ required: true }),
    insertBefore: ph.OID(),
  },
});

export const UpdateColorInput = ph.input("UpdateColorInput", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(ColorRole),
    name: ph.String(),
    hex: ph.String(),
    usage: ph.String(),
  },
});

export const RemoveColorInput = ph.input("RemoveColorInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderColorsInput = ph.input("ReorderColorsInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddTypefaceInput = ph.input("AddTypefaceInput", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(TypeRole, { required: true }),
    family: ph.String({ required: true }),
    alternatives: ph.list(ph.String({ required: true }), { required: true }),
    notes: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateTypefaceInput = ph.input("UpdateTypefaceInput", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(TypeRole),
    family: ph.String(),
    alternatives: ph.list(ph.String({ required: true })),
    notes: ph.String(),
  },
});

export const RemoveTypefaceInput = ph.input("RemoveTypefaceInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderTypefacesInput = ph.input("ReorderTypefacesInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const SetVoiceInput = ph.input("SetVoiceInput", {
  fields: {
    qualities: ph.list(ph.String({ required: true }), { required: true }),
    guidance: ph.String({ required: true }),
  },
});

export const UpdateVoiceInput = ph.input("UpdateVoiceInput", {
  fields: {
    qualities: ph.list(ph.String({ required: true })),
    guidance: ph.String(),
  },
});

export const SetVoiceVocabularyInput = ph.input("SetVoiceVocabularyInput", {
  fields: {
    prefer: ph.list(ph.String({ required: true }), { required: true }),
    avoid: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const ClearVoiceInput = ph.input("ClearVoiceInput", {
  fields: { _: ph.Boolean() },
});

export const SetImageryDirectionInput = ph.input("SetImageryDirectionInput", {
  fields: { direction: ph.String({ required: true }) },
});

export const ClearImageryDirectionInput = ph.input(
  "ClearImageryDirectionInput",
  { fields: { _: ph.Boolean() } },
);

export const SetImageryGuidanceInput = ph.input("SetImageryGuidanceInput", {
  fields: {
    include: ph.list(ph.String({ required: true }), { required: true }),
    avoid: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const AddImageryReferenceInput = ph.input("AddImageryReferenceInput", {
  fields: {
    id: ph.OID({ required: true }),
    data: ph.String(),
    mediaType: ph.String(),
    filename: ph.String(),
    url: ph.URL(),
    insertBefore: ph.OID(),
  },
});

export const RemoveImageryReferenceInput = ph.input(
  "RemoveImageryReferenceInput",
  { fields: { id: ph.OID({ required: true }) } },
);

export const ReorderImageryReferencesInput = ph.input(
  "ReorderImageryReferencesInput",
  {
    fields: {
      ids: ph.list(ph.OID({ required: true }), { required: true }),
      insertBefore: ph.OID(),
    },
  },
);

export const SetReadyForFeedbackInput = ph.input("SetReadyForFeedbackInput", {
  fields: { ready: ph.Boolean({ required: true }) },
});

export const AddSuggestionInput = ph.input("AddSuggestionInput", {
  fields: {
    id: ph.OID({ required: true }),
    createdAt: ph.DateTime({ required: true }),
    agent: ph.String({ required: true }),
    content: ph.String({ required: true }),
  },
});

export const ResolveSuggestionInput = ph.input("ResolveSuggestionInput", {
  fields: {
    id: ph.OID({ required: true }),
    resolvedAt: ph.DateTime({ required: true }),
    decision: ph.ref(SuggestionDecision, { required: true }),
    comment: ph.String(),
    changeApplied: ph.Boolean({ required: true }),
  },
});

export const RemoveSuggestionInput = ph.input("RemoveSuggestionInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const brandSheetModel = defineDocumentModel({
  id: "powerhouse/brand-sheet",
  name: "Brand Sheet",
  description:
    "The Brand Sheet is used by product builders in Vetra Studio to define a product's identity: its name, positioning maxim, concept narrative, visual system (logos, a color palette keyed by role, typography), voice (tone qualities, writing guidance, and a prefer/avoid vocabulary), and imagery direction with reference images. Logos and imagery references hold their assets inline as base64 data, with an optional URL fallback. Agents may attach feedback suggestions that the builder accepts or dismisses.\n\nThe Brand Sheet holds positioning only — what the product does lives on the Problem Sheet and who it is for on the Audience Sheet. There is exactly one Brand Sheet per product, addressing the whole audience; alternative positionings are explored as separate Brand Sheet documents promoted at the drive level, not modeled here.",
  extension: "brs",
  version: 1,
  author: { name: "Claude", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: BrandSheetState,
      initialValue: {
        name: null,
        maxim: null,
        concept: null,
        logos: [],
        colors: [],
        typography: [],
        voice: null,
        imagery: null,
        agentFeedback: {
          readyForFeedback: false,
          suggestions: [],
        },
      },
    },
  },
});
