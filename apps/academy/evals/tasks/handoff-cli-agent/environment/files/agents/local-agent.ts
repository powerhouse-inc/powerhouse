import type { AgentProvider } from "@powerhousedao/clint";

export function localAgent(
  id: string,
  instructions: string,
  helpers: Record<string, AgentProvider> = {},
): AgentProvider {
  return {
    id,
    async *stream(prompt) {
      const url = process.env.HANDOFF_MODEL_URL;
      if (!url) throw Error("Start the offline handoff model first");
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          instructions,
          prompt,
          helpers: Object.keys(helpers),
        }),
      });
      if (!response.ok) throw Error("Offline model request failed");
      const reply = (await response.json()) as {
        text: string;
        delegate?: string;
      };
      if (reply.delegate) {
        const helper = helpers[reply.delegate];
        if (!helper) throw Error("Unknown helper: " + reply.delegate);
        yield* helper.stream(reply.text);
      } else {
        yield { type: "text-delta", text: reply.text };
      }
    },
  };
}
