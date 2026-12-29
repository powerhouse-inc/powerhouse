FROM ph-evals-project
RUN ph generate app --name "Depot" --document-types project/work-order \
    && ph generate processor --skip-install --name "Work Order Index" --type relationalDb --document-types project/work-order --apps connect \
    && git restore package.json \
    && rm -r editors/depot/components processors/work-order-index/processor.test.ts
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare the depot and local work order index"
