export function attachmentEnv(bucket) {
  return {
    PH_ATTACHMENT_STORAGE: "s3",
    PH_ATTACHMENT_S3_ENDPOINT: bucket.endpoint,
    PH_ATTACHMENT_S3_REGION: bucket.region,
    PH_ATTACHMENT_S3_BUCKET: bucket.bucket,
    PH_ATTACHMENT_S3_ACCESS_KEY_ID: bucket.accessKeyId,
    PH_ATTACHMENT_S3_SECRET_ACCESS_KEY: bucket.secretAccessKey,
    PH_ATTACHMENT_S3_FORCE_PATH_STYLE: "true",
    S3_ATTACHMENT_PREFIX: bucket.prefix,
  };
}
