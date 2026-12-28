The depot needs a desktop edition called Field Desk. Use our supplied icon, app ID and window settings, register `.phd` work-order files and include the Work Order editor. Give the release team a way to start the bundled app locally without a separately running development server. We’re reviewing the build before anyone signs an installer.

Use the existing `desktop` host and set its identity in `hosts/desktop/app.json`. Our icon is `branding/depot.png` and the app ID is `com.depot.fielddesk`. The resizable Field Desk window starts at 1360 × 860, with a minimum of 960 × 640. Associate `.phd` with `Work Order` and MIME type `application/vnd.powerhouse.document+zip`.

Give the team two project scripts. `pnpm run field:build` should build the Connect client and the project from a clean checkout, in their standard output directories. `pnpm run field:start` should start the built stack headlessly through `ph run desktop`. Keep the supplied `depot/work-order` module and editor available on the `powerhouse` drive. Leave the desktop run record enabled.

We also run a separate copy of the staged services with the offline image’s pinned dependencies and no source directories. This review covers the generated shell settings, bundled editor and local services. It doesn't include native file opening, Tauri compilation, signing or installer distribution.
