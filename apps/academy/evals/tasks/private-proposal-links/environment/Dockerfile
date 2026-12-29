FROM ph-evals-project
RUN ln -s ../.pnpm/node_modules/@powerhousedao/reactor-api node_modules/@powerhousedao/reactor-api
RUN mkdir -p node_modules/@renown && ln -s ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply proposal links and reviewers"
