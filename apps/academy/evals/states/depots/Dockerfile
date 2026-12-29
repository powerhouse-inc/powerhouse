FROM ph-evals-live-project
COPY files/ /app/project/
RUN sed -i 's|{ slug: "powerhouse", name: "project" }|{ slug: "powerhouse", name: "project" }, { slug: "east", name: "East depot" }, { slug: "west", name: "West depot" }|' hosts/switchboard/host.js \
    && grep -q 'West depot' hosts/switchboard/host.js \
    && git add -A && git commit -qm "Register routes and the East and West depots"
