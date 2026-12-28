FROM ph-evals-project
COPY files/ /app/project/
RUN sed -i 's@"hosts/desktop/tauri-shell"@"hosts/desktop/tauri-shell", "hosts/apply/routes", "hosts/review/routes"@' tsconfig.json
RUN git add -A && git commit -qm "Prepare reviewer-and-applicant-portals"
