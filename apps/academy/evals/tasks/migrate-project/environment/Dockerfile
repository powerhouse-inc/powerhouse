# The project with a legacy reading-list model and a legacy subgraph, made by
# the 6.3 legacy generators: `ph generate document-model --document` from a
# <name>.json spec (gen/, src/reducers/), and `ph generate subgraph --name` in
# a directory that already holds lib.ts (a class extending BaseSubgraph). The
# spec carries the ADD_BOOK reducer, and legacy/ replaces the scaffold's
# schema, resolvers and tests. legacy/ is flat because Harbor on Windows fails
# on paths over 260 characters. run.ts replaces the FROM image with the
# project image of the run's source and condition. The build needs a 6.3
# project: 6.4.0-next.18 removed `ph generate document-model --document`.
FROM ph-evals-project
COPY legacy/ /tmp/legacy/
RUN ph generate document-model --document /tmp/legacy/reading-list.json \
    && mkdir -p subgraphs/library \
    && cp /tmp/legacy/lib.ts subgraphs/library/lib.ts \
    && ph generate subgraph --name Library \
    && cp /tmp/legacy/books.test.ts document-models/reading-list/v1/tests/books.test.ts \
    && cp /tmp/legacy/schema.ts /tmp/legacy/resolvers.ts subgraphs/library/ \
    && rm -rf /tmp/legacy \
    && test -d document-models/reading-list/v1/gen \
    && grep -q 'extends BaseSubgraph' subgraphs/library/index.ts \
    && pnpm run tsc \
    && git add -A && git commit -qm "Add the legacy reading-list model and library subgraph"
