FROM ph-evals-project
RUN mkdir -p node_modules/@renown && ln -s ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk
COPY files/ /app/project/
RUN git add -A && git commit -qm "Supply route sheets and work orders"
