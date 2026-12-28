Observers can open a proposal but shouldn’t be invited to approve it. Disable Approve while we check access, and show the reason if permission is denied. Reviewers who may approve should still be able to do so. Some partner sites don’t support advance checks, so let them try there. If access changes before the save lands, show the error and leave the proposal pending.

Fix the default editor in `editors/proposal-editor/editor.tsx`. Check access to the current proposal's global `APPROVE` operation. Keep the **Approve** button visible while the proposal is pending. Disable it during the check and on denial. Display the policy's reason in the panel.

Show the saved status as **Pending** or **Approved**. An unsupported check should allow an attempt. If the write fails, show the server's message in the panel. Keep the supplied approval operation unchanged.
