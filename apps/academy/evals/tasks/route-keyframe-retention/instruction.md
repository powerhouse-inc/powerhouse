Our route sheets change hundreds of times a day. Take a keyframe every 50 revisions and keep the newest two for each route sheet. Keep the existing defaults for work orders and everything else. Before we schedule any cleanup, show how many old keyframes would be removed from the sample deployment. Leave the stored history intact.

Configure the project in `powerhouse.config.json`. The route sheet type is `project/route-sheet`, and the work order type is `project/work-order`. The current default for all types is a keyframe every 10 revisions with no limit on how many to keep.

Implement `previewKeyframes(endpoint, token)` in `preview.ts`. The arguments are the running Switchboard GraphQL URL and an admin bearer token. Inspection is enabled. Return the number of keyframes the preview says could be removed across the whole deployment, including old routes that haven’t changed since the new policy. The local CLI binary is `ph-cli`. Only preview. Never clean, cancel or reclaim.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
