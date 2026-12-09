# The project after the document-model task: the reading-list model in place
# and committed. run.ts replaces the FROM image with the base image of the
# chosen source and condition.
FROM ph-evals-base
COPY files/ /tmp/reading-list/
RUN ph generate document-model --name "Reading List" \
    && rm document-models/reading-list/v1/modules/items.ts document-models/reading-list/v1/tests/items.test.ts \
    && cp -R /tmp/reading-list/. . \
    && rm -rf /tmp/reading-list \
    && git add -A && git commit -qm "Add the reading-list document model"
