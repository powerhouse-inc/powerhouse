FROM ph-evals-project
COPY files/ /app/project/
RUN node prepare.mjs && rm prepare.mjs \
    && git add -A && git commit -qm "Prepare project-assistant-service"
