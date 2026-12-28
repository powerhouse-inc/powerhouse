Our expense service runs on two instances. A receipt uploaded through one sometimes disappears when finance lands on the other. Use the supplied S3-compatible bucket so both instances can serve the original receipt, even after the uploader restarts. The same document access rules must still apply. A receipt reference alone shouldn’t grant a download.

Complete `attachmentEnv(bucket)` in `deploy/receipts.js`. Each expense Switchboard gets its returned environment at startup. The supplied object has `endpoint`, `region`, `bucket`, `prefix`, `accessKeyId` and `secretAccessKey`. The bucket uses path-style addressing and accepts presigned uploads and downloads. Use the supplied values on each start.

The existing Expense Report model records the receipt reference through `ATTACH_RECEIPT`. Keep the model and attachment plugin intact. The sites share their document and reporting databases. They have separate local files. Our offline setup runs the sites in sequence against a loopback bucket.
