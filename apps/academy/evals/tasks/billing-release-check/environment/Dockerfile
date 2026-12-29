FROM ph-evals-project
COPY files/ /app/project/
RUN node_modules/.bin/ph-cli generate document-model --name Invoice --id billing/invoice \
    && cd document-models/invoice/v1 && rm definition.ts errors.ts modules/items.ts tests/items.test.ts && sed -i 's/items: \[\]/lines: []/' tests/document-model.test.ts && cd ../../.. \
    && mv .invoice.ts document-models/invoice/v1/index.ts \
    && node prepare.mjs && rm prepare.mjs \
    && git add -A && git commit -qm "Prepare billing-release-check"
