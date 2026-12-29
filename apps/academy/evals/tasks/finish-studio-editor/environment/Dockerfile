FROM ph-evals-live-project
# The last published local Studio host. Its editor generator reads a stored
# document specification, so this customer project predates code-first models.
RUN version=$(node -p "require('./node_modules/@powerhousedao/ph-cli/package.json').version") \
    && test "$version" = "6.4.0-next.18" \
    && pnpm add --save-dev --save-exact "@powerhousedao/vetra@$version" "@powerhousedao/vetra-studio@$version"
COPY work-order.json document-models/work-order/work-order.json
RUN ph generate document-model --dir work-order \
    && node -e 'const config = require("./powerhouse.config.json"); \
        config.packages.push({packageName:"@powerhousedao/vetra", provider:"local", version:"6.4.0-next.18"}); \
        require("node:fs").writeFileSync("powerhouse.config.json", JSON.stringify(config, null, 2) + "\n")'
COPY host.js hosts/dev/host.js
COPY initialize.mjs /opt/ph-evals/
RUN git add -A && git commit -qm "Load the Studio processor for the Work Order project"
