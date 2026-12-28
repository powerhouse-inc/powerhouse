FROM ph-evals-project
COPY files/ /app/project/
# The route configs extend the generated project's tsconfig.
RUN for host in apply review; do mv "hosts/$host/routes/tsconfig.fixture.json" "hosts/$host/routes/tsconfig.json"; done
RUN sed -i 's@"hosts/desktop/tauri-shell"@"hosts/desktop/tauri-shell", "hosts/apply/routes", "hosts/review/routes"@' tsconfig.json
RUN git add -A && git commit -qm "Prepare reviewer-and-applicant-portals"
