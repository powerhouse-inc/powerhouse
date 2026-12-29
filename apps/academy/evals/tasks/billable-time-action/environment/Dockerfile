FROM ph-evals-project
RUN version=$(node -p "require('./package.json').devDependencies['@powerhousedao/ph-cli']") \
    && pnpm add -D "@powerhousedao/pieces-framework@$version" "@powerhousedao/reactor-workflow@$version"
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply a sample time entry and offline action context"
