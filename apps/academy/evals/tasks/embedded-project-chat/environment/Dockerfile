FROM ph-evals-project
RUN ph generate document-model --name Project \
    && rm -r document-models/project/v1 \
    && for module in ai clsx tailwind-merge; do \
         test -e "node_modules/$module" || ln -s ".pnpm/node_modules/$module" "node_modules/$module"; \
       done
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare the optional message components and project conversation"
