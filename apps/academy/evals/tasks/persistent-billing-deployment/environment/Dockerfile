FROM ph-evals-project
RUN mkdir -p /etc/postgresql-common \
    && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
    && apt-get update -qq \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
        -o Dpkg::Options::=--force-confold postgresql-15 \
    && rm -rf /var/lib/apt/lists/*
COPY files/ /app/project/
RUN node_modules/.bin/ph-cli generate document-model --name Invoice --id billing/invoice \
    && cd document-models/invoice/v1 && rm definition.ts errors.ts modules/items.ts tests/items.test.ts && sed -i 's/items: \[\]/lines: []/' tests/document-model.test.ts && cd ../../.. \
    && mv .invoice.ts document-models/invoice/v1/index.ts \
    && node_modules/.bin/ph-cli generate processor --skip-install --name "Invoice Report" --type relationalDb --document-types billing/invoice \
    && rm -r processors/invoice-report && mv .report processors/invoice-report \
    && node docker/prepare-billing.mjs && rm docker/prepare-billing.mjs \
    && git add -A && git commit -qm "Prepare persistent billing deployment"
