import {
  brandSheetModel,
  ClearVoiceInput,
  SetVoiceInput,
  SetVoiceVocabularyInput,
  UpdateVoiceInput,
} from "../definition.js";
import { VoiceNotSetError } from "../errors.js";

export const brandSheetVoice = brandSheetModel.module("voice", {
  description:
    "Define the voice block: qualities, guidance, and prefer/avoid vocabulary.",
  operations: (scopes) => ({
    setVoice: scopes.global({
      description: "Set (or replace) the voice block. Vocabulary starts empty.",
      input: SetVoiceInput,
      reduce(state, input) {
        state.voice = {
          qualities: input.qualities,
          guidance: input.guidance,
          vocabulary: { prefer: [], avoid: [] },
        };
      },
    }),
    updateVoice: scopes.global({
      description: "Update the voice qualities or guidance.",
      input: UpdateVoiceInput,
      errors: [VoiceNotSetError],
      reduce(state, input) {
        if (!state.voice) {
          throw new VoiceNotSetError("No voice block to update.");
        }
        if (input.qualities) state.voice.qualities = input.qualities;
        if (input.guidance) state.voice.guidance = input.guidance;
      },
    }),
    setVoiceVocabulary: scopes.global({
      description: "Set the prefer/avoid vocabulary lists on the voice block.",
      input: SetVoiceVocabularyInput,
      reduce(state, input) {
        if (!state.voice) {
          throw new VoiceNotSetError("No voice block to set vocabulary on.");
        }
        state.voice.vocabulary = {
          prefer: input.prefer,
          avoid: input.avoid,
        };
      },
    }),
    clearVoice: scopes.global({
      description: "Clear the voice block.",
      input: ClearVoiceInput,
      reduce(state) {
        state.voice = null;
      },
    }),
  }),
});
