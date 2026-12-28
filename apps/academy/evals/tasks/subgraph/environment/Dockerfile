FROM ph-evals-reading-list
# The generated module imports this directly. Trials also run offline.
RUN pnpm add --save-peer --save-exact @powerhousedao/reactor-api@$(node -p "require('./node_modules/@powerhousedao/ph-cli/package.json').version")
