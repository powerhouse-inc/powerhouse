FROM ph-evals-project
COPY files/ /app/project/
RUN node_modules/.bin/ph-cli generate document-model --name "Work Order" --id depot/work-order --extension .phd \
    && cd document-models/work-order/v1 && rm definition.ts errors.ts modules/items.ts tests/items.test.ts \
    && sed -i 's/items: \[\]/technician: ""/' tests/document-model.test.ts && cd ../../.. \
    && mv .work-order.ts document-models/work-order/v1/index.ts \
    && node_modules/.bin/ph-cli generate desktop-shell --name "Project" --identifier com.depot.preview \
    && node branding/prepare.mjs && rm branding/prepare.mjs \
    && mkdir -p node_modules/@renown \
    && ln -sfn ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk \
    && git add -A && git commit -qm "Prepare field-desktop"
