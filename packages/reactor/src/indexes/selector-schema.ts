export interface IndexSelectorRevisionDatabase {
  IndexSelectorRevision: {
    tenant: string;
    selectorId: string;
    identity: string;
    revision: string;
    programDigest: string;
    targetDigest: string;
    toolchainDigest: string;
    artifactDigest: string;
  };
}
