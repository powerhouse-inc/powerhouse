My Powerhouse project in `/app/project` runs Switchboard with `ph run switchboard`, and I'm getting it ready to deploy.

- Switchboard should serve on port 4100.
- Our platform sets `PH_SWITCHBOARD_DATABASE_URL` to a Postgres URL at startup. Use that database for both documents and read models, even when the URL changes between deployments.
- When the variable is missing, `ph run switchboard` must refuse to start and report the missing database setting.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
