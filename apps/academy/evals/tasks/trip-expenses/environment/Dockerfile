FROM ph-evals-project
# A fresh scaffold with the generated subgraph's peer available offline.
RUN version=$(node -p "require('./node_modules/@powerhousedao/ph-cli/package.json').version") \
    && pnpm add --save-peer --save-exact "@powerhousedao/reactor-api@$version"
