FROM ph-evals-project
COPY files/ /app/project/
RUN node_modules/.bin/ph-cli generate document-model --name Booking --id dispatch/booking \
    && git add -A && git commit -qm "Prepare dispatch-readiness"
