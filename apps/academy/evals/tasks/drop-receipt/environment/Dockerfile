FROM ph-evals-project
RUN ph generate document-model --name "Expense Report" \
    && rm -r document-models/expense-report/v1
COPY files/ /app/project/
RUN git add -A && git commit -qm "Prepare Expense Report"
