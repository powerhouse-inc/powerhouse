#!/bin/bash
# Oracle: convert the legacy model and the legacy subgraph with ph migrate, as
# legacy-and-migration/migrate-to-the-current-form describes. The project's
# Powerhouse packages already match ph, so the upgrade step has nothing to do.
set -euo pipefail
cd /app/project
ph migrate --document-models --subgraphs --dry-run
ph migrate --document-models --subgraphs
