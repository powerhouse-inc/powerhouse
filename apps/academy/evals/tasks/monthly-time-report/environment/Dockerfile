FROM ph-evals-project
RUN ln -s .pnpm/node_modules/luxon node_modules/luxon
RUN for name in analytics-engine-core analytics-engine-browser analytics-engine-graphql; do ln -s "../.pnpm/node_modules/@powerhousedao/$name" "node_modules/@powerhousedao/$name"; done
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply client time report"
