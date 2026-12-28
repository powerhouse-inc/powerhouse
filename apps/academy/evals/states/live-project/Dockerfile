FROM ph-evals-project
# Seed local services separately for each trial. No DB snapshots or credentials
# are shared between agents. A derived task supplies initialize.mjs.
COPY start.sh mcp.mjs /opt/ph-evals/
RUN touch /opt/ph-evals/wait-for-setup
ENTRYPOINT ["/bin/bash", "/opt/ph-evals/start.sh"]
