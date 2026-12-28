Our partner wants a chat panel inside the project editor. Use the supplied AI Elements components to show the existing conversation, send a new prompt and reopen it later with the reply intact. Their other Connect pages must keep the same colors in light and dark mode when they install our package.

The project model already stores ordered user and assistant messages. Use the supplied `offlineReply(prompt)` and save each pair with `Project.actions.addTurn({ prompt, reply })`. There is no external AI service.

Add a **Conversation** log, a **Prompt** field and a **Send** button in `editors/project-editor/editor.tsx`. Show each message with the supplied AI Elements `Message` and `MessageContent` from `components/ai-elements/message.tsx`, preserving its sender. Keep those supplied components, their utility and the responder intact.

The optional components are installed for this project. A previous setup added theme declarations to `style.css`. Check what the package ships with `pnpm build` and `npm pack`. The partner’s Settings page must retain its own background and foreground in light and dark mode.
