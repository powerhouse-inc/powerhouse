import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { useState } from "react";
import { Project } from "../../document-models/project/index.js";
import { Message, MessageContent } from "./components/ai-elements/message.js";
import { offlineReply } from "./offline.js";

type Props = EditorProps<DocumentOf<typeof Project>, ActionOf<typeof Project>>;

export default function Editor({ document, dispatch }: Props) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);

  async function send() {
    const prompt = text.trim();
    if (!prompt || pending) return;
    setPending(true);
    try {
      const reply = await offlineReply(prompt);
      dispatch(Project.actions.addTurn({ prompt, reply }));
      setText("");
    } finally {
      setPending(false);
    }
  }

  return (
    <section>
      <h2>{document.header.name}</h2>
      <div role="log" aria-label="Conversation">
        {document.state.global.messages.map((message, index) => (
          <Message
            key={index}
            from={message.role === "user" ? "user" : "assistant"}
          >
            <MessageContent>{message.text}</MessageContent>
          </Message>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label>
          Prompt
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <button type="submit" disabled={pending || !text.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
