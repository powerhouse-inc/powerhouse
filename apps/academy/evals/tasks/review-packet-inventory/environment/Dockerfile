FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Proposal"
RUN pnpm exec ph-cli generate document-model --name "Budget"
RUN pnpm exec ph-cli generate document-model --name "Supporting Letter"
COPY files/ /app/project/
