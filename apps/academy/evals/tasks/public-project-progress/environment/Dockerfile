FROM ph-evals-project
RUN ln -s ../.pnpm/node_modules/@powerhousedao/reactor-api node_modules/@powerhousedao/reactor-api
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply project milestone view"
