FROM ph-evals-project
# Use the matching dependencies already installed for Switchboard.
RUN mkdir -p node_modules/@renown \
    && ln -s ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk \
    && ln -s ../.pnpm/node_modules/@powerhousedao/reactor-api node_modules/@powerhousedao/reactor-api
COPY files/ /app/project/
RUN git add -A && git commit -qm "Define the trip expenses and receipt fields"
