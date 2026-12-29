FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Proposal"
RUN rm document-models/proposal/v1/modules/items.ts document-models/proposal/v1/tests/items.test.ts document-models/proposal/v1/errors.ts
COPY files/ /app/project/
