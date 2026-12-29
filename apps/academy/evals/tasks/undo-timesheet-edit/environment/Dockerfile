FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Timesheet"
RUN rm document-models/timesheet/v1/modules/items.ts document-models/timesheet/v1/tests/items.test.ts document-models/timesheet/v1/errors.ts
COPY files/ /app/project/
