A partner is demonstrating a new scoring model on our shared test server. Write a demo script that loads their package into the running Switchboard, queries a scorecard through the model’s own GraphQL endpoint as soon as it’s ready, then unloads the package and waits for its endpoint to disappear. Leave the project files and our existing proposal service alone.

Implement `previewPartner(demo)` in `demo.ts`. The caller supplies the running Switchboard origin, an admin bearer token, the package name and a previously saved scorecard ID. Its private registry already serves the package. The partner model is `partner/scorecard`, named `Scorecard`, with an integer `state.global.score`.

Return `{ id, score }` after the temporary model and its endpoint have both disappeared. Endpoint changes can take several requests. Use bounded waits and check the endpoint itself. Keep all existing services running and make no changes to the project’s dependencies or configuration.

Run `pnpm run tsc` and `pnpm test` in `/app/project`. Both must pass.
