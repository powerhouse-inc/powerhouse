FROM ph-evals-project
RUN ln -s .pnpm/node_modules/graphql-ws node_modules/graphql-ws
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply work order screen"
