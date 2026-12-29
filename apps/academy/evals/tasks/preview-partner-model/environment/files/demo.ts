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

export function previewPartner(_demo: Demo): Promise<Preview> {
  return Promise.reject(new Error("Scorecard preview is not available."));
}
