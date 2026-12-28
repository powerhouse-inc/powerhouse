FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Invoice"
RUN rm document-models/invoice/v1/modules/items.ts document-models/invoice/v1/tests/items.test.ts document-models/invoice/v1/errors.ts
COPY files/ /app/project/
