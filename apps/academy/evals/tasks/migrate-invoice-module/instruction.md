We need a new invoice editor, but the existing invoice model and billing subgraph still use the older format. Migrate just those two modules and add an editor for the converted type. Existing invoices and the client’s billing query must still work. Payroll owns the other modules and isn’t ready to migrate. Leave their files and exports alone.

Use the installed Powerhouse migration CLI for `document-models/invoice` and `subgraphs/billing`. Preserve the `Invoice` export, its `setReference({ reference })` action and the query in `clients/billing.graphql`. Register an editor for `project/invoice` with a field labeled “Reference” and a “Save reference” button. It should open the saved April invoice in `fixtures/` and persist the new reference.

Keep `document-models/payroll/` and `subgraphs/wages/` unchanged, including the `Payroll` model, its `PayrollV1` export, the `WagesSubgraph` export and the query in `clients/wages.graphql`.
