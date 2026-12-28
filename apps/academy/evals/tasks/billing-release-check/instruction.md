Our invoice model passed local tests but a partner couldn’t import it from the archive. Prepare a local release candidate and add a release check. A clean app must be able to import the public Invoice model and its types, create an invoice and add a line. Block packaging if a built file changes after approval. Don’t publish anything.

The project is `@depot/billing`. Restore the public `@depot/billing/document-models/invoice` entry for the supplied `Invoice` model. The partner's example is in `partner.mts.example`. It uses the model's published declarations, including `DocumentOf<typeof Invoice>` and `GlobalStateOf<typeof Invoice>` from `document-model`.

Give us `pnpm run release:check` to build and approve this package with the installed Powerhouse CLI. After it succeeds, plain `npm pack` must check that approval and refuse a modified build without rebuilding it. Keep the release entirely local.
