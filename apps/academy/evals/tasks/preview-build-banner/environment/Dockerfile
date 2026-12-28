FROM ph-evals-project
RUN ph generate document-model --name Project \
    && if [ ! -e node_modules/@powerhousedao/builder-tools ]; then \
         ln -s ../.pnpm/node_modules/@powerhousedao/builder-tools node_modules/@powerhousedao/builder-tools; \
       fi
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare overview, editor and preview plugin"
