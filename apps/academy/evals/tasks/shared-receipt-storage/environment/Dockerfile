FROM ph-evals-project
COPY files/ /app/project/
RUN node_modules/.bin/ph-cli generate document-model --name "Expense Report" --id expenses/report \
    && cd document-models/expense-report/v1 && rm definition.ts errors.ts modules/items.ts tests/items.test.ts \
    && sed -i 's/items: \[\]/receipts: []/' tests/document-model.test.ts && cd ../../.. \
    && mv .expense.ts document-models/expense-report/v1/index.ts \
    && ln -sfn ../.pnpm/node_modules/@powerhousedao/reactor-attachments node_modules/@powerhousedao/reactor-attachments \
    && mkdir -p node_modules/@renown \
    && ln -sfn ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk \
    && git add -A && git commit -qm "Prepare shared-receipt-storage"
