#!/bin/bash
# Use the selected sidebar document as the provider whenever a selection exists.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '1i import { useSelectedDocumentSafe } from "@powerhousedao/reactor-browser";
  /const editor =/a\  const [selected, write] = useSelectedDocumentSafe();
  s/<EditorDocumentProvider document={document} dispatch={dispatch}>/<EditorDocumentProvider document={selected ?? document} dispatch={selected ? write : dispatch}>/
' 'hosts/connect/routes/_app/milestones/$id.tsx'
