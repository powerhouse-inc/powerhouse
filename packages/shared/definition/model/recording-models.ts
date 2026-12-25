/**
 * The platform models that may declare record-only `document` operations.
 * Everyone who can read a document can read its `document` scope, so no other
 * model may.
 */
export const RECORDING_MODELS = ["powerhouse/reactor-drive"] as const;

export type RecordingModelId = (typeof RECORDING_MODELS)[number];

export function isRecordingModel(documentType: string): boolean {
  return (RECORDING_MODELS as readonly string[]).includes(documentType);
}
