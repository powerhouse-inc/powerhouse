export type Demo = {
  origin: string;
  token: string;
  packageName: string;
  scorecardId: string;
};

export type Preview = {
  id: string;
  score: number;
};

export async function previewPartner(_demo: Demo): Promise<Preview> {
  throw new Error("Scorecard preview is not available.");
}
