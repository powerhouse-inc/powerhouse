FROM ph-evals-project
RUN ph generate document-model --name "Project Update" \
    && ph generate app --name "Project Updates" --document-types project/project-update \
    && rm -r editors/project-updates/components
COPY files/ /app/project/
RUN git add -A && git commit -qm "Register Project Updates and its report editor"
