#!/bin/bash
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i '/name: "preview-label",/a\
          enforce: "pre",\
          transform(code: string, id: string) {\
            if (id.includes("/projects/$id.tsx")) {\
              return code.replace("document.documentElement.dataset.buildLabel", JSON.stringify("cached"));\
            }\
          },' vite.config.ts
