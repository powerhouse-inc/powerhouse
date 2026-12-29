I opened “Weekly update” for Beacon and nearly sent Atlas’s report to the client. The Project Updates drive app flattens every client folder into one list. Show only the current folder’s subfolders and update reports. Let me open a report, return to its folder and go up a level. Leave contracts and invoices out of this view.

Fix `editors/project-updates/editor.tsx` in the registered drive app. At the root and in each folder, make each immediate subfolder and each `project/project-update` file a link or button named after the node. Use the drive's navigation so the selection and URL point to the right node. Include an **Up** control in folders.

Keep the supplied report editor and its **Back to folder** button. Two clients can use the same report title.
