FROM ph-evals-project
RUN version=$(node -p "require('./package.json').devDependencies['@powerhousedao/ph-cli']") \
    && pnpm add -D "@powerhousedao/workflow@$version" "@powerhousedao/reactor-workflow@$version" \
       "@powerhousedao/reactor-attachments@$version" "@powerhousedao/reactor-api@$version" "@renown/sdk@$version"
COPY files/ /app/project/
RUN git add -A && git commit -qm "Add the travel expense app, review workflow and finance index"
