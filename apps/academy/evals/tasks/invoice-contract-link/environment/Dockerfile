FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Invoice"
RUN pnpm exec ph-cli generate document-model --name "Contract"
COPY files/ /app/project/
