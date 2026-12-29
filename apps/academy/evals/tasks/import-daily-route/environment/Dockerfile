FROM ph-evals-depots
COPY initialize.mjs capture-cli.cjs /opt/ph-evals/
COPY stops.json dispatcher.md /app/project/
ENV NODE_OPTIONS="--require=/opt/ph-evals/capture-cli.cjs"
