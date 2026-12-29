After a trip I have a folder of receipt photos. Let me drop one onto an expense row, see that it’s uploading and preview it there. Show success only after the upload finishes. If the connection fails, tell me and let me retry on the same row. When I come back later I need to download that same photo.

Extend `editors/expense-report-editor/editor.tsx`. Keep an accessible group named after each expense as its drop target. The report already supports `ATTACH_RECEIPT`. Use Connect's attachment service with the report ID, and keep the original file name and media type.

Show **Uploading** on that row while the service is sending bytes. Show **Uploaded** after the service confirms the transfer, or the error message and a **Retry** button if it fails. Retry without a second drop. Show the saved image on the row with its filename as alt text. The **Download** button should save the original file after I reopen the report.
