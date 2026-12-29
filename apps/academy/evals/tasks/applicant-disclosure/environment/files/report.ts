export type Impact = {
  documentId: string;
  live: boolean;
  operationCount: number;
};

export type ApplicantReport = {
  documentIds: string[];
  preview: Impact[];
  notCovered: string[];
};

export function applicantReport(
  _endpoint: string,
  _token: string,
  _identifier: string,
): Promise<ApplicantReport> {
  return Promise.resolve({ documentIds: [], preview: [], notCovered: [] });
}
