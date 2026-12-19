# The reading-list state, with REMOVE_BOOK and RENAME_BOOK added and every
# test of the model removed. run.ts replaces the FROM image with that state's
# image for the run's source and condition.
FROM ph-evals-reading-list
COPY files/ /tmp/reading-list/
RUN cp -R /tmp/reading-list/. . \
    && rm -rf /tmp/reading-list document-models/reading-list/v1/tests \
    && git add -A && git commit -qm "Add REMOVE_BOOK and RENAME_BOOK to the reading list"
