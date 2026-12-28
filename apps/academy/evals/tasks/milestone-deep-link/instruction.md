I had the Atlas project open, then followed an email link to a Beacon milestone. The heading changed to Beacon but my edit went into Atlas. Fix the embedded editor on `/milestones/:id`. Loading the link directly or following it from the app should edit the linked milestone. Back should return me to the project I came from.

The route in `hosts/connect/routes/_app/milestones/$id.tsx` already resolves the milestone. Fix how it embeds the registered editor. The sidebar can still have a different document open, or no selection at all. Leave that selection alone.

Keep the supplied editor, model and project links. The heading must name the linked project. **Due date** and **Save date** must read and update only that milestone. Browser Back should restore the previous project page after an in-app visit.
