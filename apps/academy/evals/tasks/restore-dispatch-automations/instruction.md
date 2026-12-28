We renamed the Workflows drive to Automations with the slug `automations`. The backend still runs the jobs, but Workflow Studio now opens an empty workspace. Repair the project’s development setup so dispatch can open the existing “Send to route” workflow and its runs after restarting, even if the server gets a different port. Keep the new name and the current data.

Dispatch uses `pnpm exec ph-cli run dev`. Its two members inherit the existing Switchboard and Connect hosts. The Switchboard plugin in `hosts/switchboard/host.js` already serves Automations. Repair the development setup in `hosts/dev/host.js` and keep the launcher's run record enabled.

The saved drive, workflow and successful run are in the project's local store. Their original IDs are in `testing/dispatch.json`. Leave them intact. Connect should attach Automations as Workflow Studio's remote drive on the server this launch actually started, including on a fallback port. There should be no second Workflows drive.
