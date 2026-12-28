Each grants site needs an Audit drive when the review plugin is installed. Have the plugin contribute it at startup. If a site already defines its own drive with the `audit` slug, keep that site’s name and settings. Make sure the plugin closes its existing audit writer cleanly when Switchboard stops.

The review plugin is in `hosts/switchboard/plugins/review.js`. The shared site host loads it. The district host adds its own private Audit drive. Keep both host definitions and the supplied `writer.js` intact.

Use the name `Audit` and slug `audit` for the plugin's default drive. Open the writer once when the reactor is ready, keep it open while the site runs and await its close on shutdown. The writer uses `AUDIT_DIR` for its local journal. Each site should start again with the same journal.
