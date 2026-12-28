FROM ph-evals-project
RUN pnpm exec ph-cli generate document-model --name "Work Order"
RUN rm document-models/work-order/v1/modules/items.ts document-models/work-order/v1/tests/items.test.ts document-models/work-order/v1/errors.ts
COPY files/ /app/project/
RUN sed -i 's/{ slug: "powerhouse", name: "project" }/{ slug: "north", name: "North depot" }, { slug: "west", name: "West depot" }/' hosts/switchboard/host.js
