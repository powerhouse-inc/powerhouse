FROM ph-evals-project
RUN version=$(node -p "require('./package.json').devDependencies['@powerhousedao/ph-cli']") \
    && pnpm add -D "@powerhousedao/workflow@$version" "@powerhousedao/reactor-workflow@$version"
COPY files/ /app/project/
RUN git add -A && git commit -qm "Add the review portal and its incoming webhook"
