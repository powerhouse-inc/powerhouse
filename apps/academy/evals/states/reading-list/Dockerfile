# The project with the reading-list model committed: books with an id, a title
# and an author, and ADD_BOOK. run.ts replaces the FROM image with the project
# image of the run's source and condition.
FROM ph-evals-project
COPY files/ /tmp/reading-list/
RUN ph generate document-model --name "Reading List" \
    && rm document-models/reading-list/v1/modules/items.ts document-models/reading-list/v1/tests/items.test.ts \
    && cp -R /tmp/reading-list/. . \
    && rm -rf /tmp/reading-list \
    && git add -A && git commit -qm "Add the reading-list document model"
