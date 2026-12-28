FROM ph-evals-project
COPY files/ /app/project/
RUN sh tools/prepare.sh && rm tools/prepare.sh \
    && git add -A && git commit -qm "Prepare start-dispatch-project"
