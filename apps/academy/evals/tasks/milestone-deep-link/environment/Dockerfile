FROM ph-evals-project
RUN ph generate document-model --name "Milestone" \
    && rm -r document-models/milestone/v1
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare Milestone"
