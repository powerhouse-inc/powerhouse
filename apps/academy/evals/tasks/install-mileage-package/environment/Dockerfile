FROM ph-evals-project
COPY files/ /app/project/
RUN sh depot/prepare.sh && rm depot/prepare.sh depot/mileage.ts \
    && git add -A && git commit -qm "Prepare install-mileage-package"
