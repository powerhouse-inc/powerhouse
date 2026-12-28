FROM ph-evals-project
# Freeze the 6.3.0 generator output. A current CLI no longer generates
# legacy projects. The text patch keeps long paths out of Harbor's dataset.
COPY legacy/ /tmp/legacy/
RUN version=$(node -p "require('./node_modules/@powerhousedao/ph-cli/package.json').version") \
    && pnpm add --save-peer --save-exact "@powerhousedao/reactor-api@$version" \
    && rm -rf document-models subgraphs index.ts powerhouse.manifest.json \
    && git apply /tmp/legacy/generated.patch \
    && cp /tmp/legacy/reading-list.json document-models/reading-list/ \
    && cp /tmp/legacy/books.test.ts document-models/reading-list/v1/tests/ \
    && cp /tmp/legacy/lib.ts /tmp/legacy/schema.ts /tmp/legacy/resolvers.ts subgraphs/library/ \
    && rm -rf /tmp/legacy \
    && test -d document-models/reading-list/v1/gen \
    && grep -q 'extends BaseSubgraph' subgraphs/library/index.ts \
    && sed -i '/ph migrate/d' README.md \
    && pnpm run tsc \
    && rm -rf .git && git init -q \
    && git add -A && git commit -qm "Add the legacy reading-list model and library subgraph"
