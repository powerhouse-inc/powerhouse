#!/bin/bash
# The new messages disappear when the editor is reopened.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/const \[text, setText\]/a\  const [messages, setMessages] = useState(document.state.global.messages);
  s/dispatch(Project.actions.addTurn({ prompt, reply }));/setMessages([...messages, { role: "user", text: prompt }, { role: "assistant", text: reply }]);/
  s/document.state.global.messages.map/messages.map/
' editors/project-editor/editor.tsx
