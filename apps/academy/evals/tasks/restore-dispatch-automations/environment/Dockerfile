FROM ph-evals-project
RUN version=$(node -p "require('./package.json').devDependencies['@powerhousedao/ph-cli']") \
    && pnpm add -D "@powerhousedao/workflow@$version" "@powerhousedao/reactor-workflow@$version"
COPY files/ /app/project/
RUN sed -i 's|"@powerhousedao/switchboard/plugins/workflows",|{ module: "@powerhousedao/switchboard/plugins/workflows", config: { drive: { slug: "automations", name: "Automations" } } },|' hosts/switchboard/host.js
RUN --network=none node testing/seed.mjs
RUN git add -A && git commit -qm "Seed the renamed Automations drive with a dispatch workflow and run"
