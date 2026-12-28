The sidebar team needs a demo chat endpoint on port 4912 for the Projects drive. Configure the assistant to use the Switchboard we already run and the supplied project-help profile. It should pass the sidebar’s readiness and model discovery checks and answer a demo chat request without a provider key. Don’t start another Switchboard.

Set up `hosts/assistant/host.js` for `ph run assistant`. The existing Switchboard exposes the Projects drive at the URL in `PROJECTS_DRIVE_URL`. Its port varies by site. Use the supplied `agents/agent-profiles/ProjectHelp.md` as the `project-help` profile. `ph run assistant build` should compile it to `dist/skills/agent-profiles/project-help.md`.

Our sidebar calls `/ready`, lists the `demo` model at `/v1/models` and sends non-streaming messages to `/v1/chat/completions`. Keep the remote drive address configurable and run without credentials. Demo mode echoes the message. It doesn't need to answer questions about the documents.
