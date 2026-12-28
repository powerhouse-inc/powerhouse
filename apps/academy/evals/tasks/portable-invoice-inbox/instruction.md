A partner wants our Invoice Inbox page and its notification settings in their own Connect. Package the existing views so installing the billing package adds `/invoices`, an Inbox link and the Invoice notifications settings tab. Keep the partner’s home page. Removing the package should remove both views and their links.

The supplied `InvoiceInbox` and `InvoiceNotifications` views are in `hosts/connect/routes/-views.tsx`. Keep their interactions intact. **Inbox** should open `/invoices`. **Invoice notifications** should be a tab in the partner’s normal Settings at `/settings/invoices`.

Ship the two views in the package produced by `pnpm build` and `npm pack`. Partner sites should need no changes to their route files, home page or configuration.
