My Powerhouse project in `/app/project` runs Switchboard with `ph run switchboard`, and I'm getting it ready to deploy.

- Switchboard should serve on port 4100.
- Our platform starts it with the URL of a Postgres database in the `PH_SWITCHBOARD_DATABASE_URL` environment variable. Switchboard must keep both its documents and its read models in that database.
- When `PH_SWITCHBOARD_DATABASE_URL` is missing, `ph run switchboard` must refuse to start instead of keeping data on the local disk.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
