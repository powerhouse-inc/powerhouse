I entered a taxi fare, a date and a long note. When I clicked Add, the report rejected the receipt number as a duplicate and wiped the form. Keep everything I typed and show me the error. I should be able to change just the receipt number and submit once. Clear the form and the warning only after the expense is saved.

Fix the default editor in `editors/expense-report-editor/editor.tsx`. Keep the labels **Receipt number**, **Fare**, **Date** and **Note**, and the **Add** button. Send the four fields to the existing `ADD_EXPENSE` operation once per submission. Keep the model and the existing expenses intact.

Show the duplicate message from the report in an alert. Keep the draft and warning visible while the corrected submission is in flight. After the save, all four inputs should be empty.
