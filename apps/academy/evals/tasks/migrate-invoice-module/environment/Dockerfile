FROM ph-evals-project
# The 6.3.0 CLI generated these models and subgraphs. The current CLI can migrate them but no longer generates that input.
COPY files/ /app/project/
RUN rm document-models/document-models.ts document-models/index.ts document-models/upgrade-manifests.ts subgraphs/index.ts powerhouse.manifest.json
RUN git apply generated.patch && rm generated.patch
RUN test -e node_modules/@powerhousedao/reactor-api || ln -s "$(dirname "$(realpath node_modules/@powerhousedao/ph-cli)")/reactor-api" node_modules/@powerhousedao/reactor-api
RUN pnpm exec vitest run save-records.test.ts && rm save-records.test.ts
RUN mkdir -p /opt/ph-evals/legacy && cp -R document-models/payroll subgraphs/wages clients fixtures /opt/ph-evals/legacy/
