FROM ph-evals-project
RUN ph generate document-model --name "Proposal" \
    && rm -r document-models/proposal/v1
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare Proposal"
