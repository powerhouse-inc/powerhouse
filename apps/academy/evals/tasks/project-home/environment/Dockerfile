FROM ph-evals-project
RUN ph generate document-model --name "Project Update"
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare the projects overview and update service"
