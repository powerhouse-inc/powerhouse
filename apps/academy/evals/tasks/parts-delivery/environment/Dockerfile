FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Work Order"
RUN rm document-models/work-order/v1/modules/items.ts document-models/work-order/v1/tests/items.test.ts document-models/work-order/v1/errors.ts
COPY files/ /app/project/
RUN node -e 'const fs = require("node:fs"); const pkg = require("./package.json"); pkg.exports["./parts"] = "./parts.ts"; pkg.files.push("/parts.ts"); fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n")'
