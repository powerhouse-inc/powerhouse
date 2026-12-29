We have a folder with the Work Order module and no app around it yet. Create a Powerhouse project called `depot-dispatch`, add that module and give the team one documented command to start development. From a clean start I should be able to open Connect, create a work order and find it on the project’s Switchboard.

Create `depot-dispatch/` inside the current folder. Use `node tools/create-project.mjs depot-dispatch` to initialize it offline. This calls Powerhouse's project initializer against the local scaffold and shares the pinned dependency installation. The target starts empty and contains no installed guides of its own.

Copy the module from `supply/work-order/` into the project and register it as `depot/work-order`. Export `WorkOrderV1` from `depot-dispatch/document-models/index.ts` so the project can load it. It supports `ASSIGN_TECHNICIAN` with a `technician` string. Keep the default `powerhouse` drive on Switchboard. Connect should use it remotely in the `dev` stack.

Document `pnpm dev` in `depot-dispatch/README.md`. A teammate will run that command from the new project with its pinned dependencies installed and no access to `supply/` or to your build output. Keep both projects' type checks and tests working.
