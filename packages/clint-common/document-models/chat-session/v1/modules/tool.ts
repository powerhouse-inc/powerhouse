import { ph } from "document-model";
import { ToolResultPartInput, chatSessionModel } from "../definition.js";
import { MessageNotFoundError } from "../errors.js";

export const toolOperations = chatSessionModel.module("tool", {
  description:
    "Tool executor operations: returning tool results and progressive output.",
  operations: ({ global }) => ({
    addToolResult: global({
      description:
        "Add a tool result message containing one or more result parts (success or error). Links back to a tool call via toolCallId.",
      input: {
        id: ph.OID({ required: true }),
        content: ph.list(ph.ref(ToolResultPartInput, { required: true }), {
          required: true,
        }),
        stepIndex: ph.Int(),
        createdAt: ph.DateTime({ required: true }),
      },
      reduce(state, input) {
        const parts = input.content.map((p) => ({
          id: p.id,
          type: p.type,
          text: p.text ?? null,
          toolCallId: p.toolCallId,
          toolName: p.toolName,
          args: null,
          result: p.result ?? null,
          isError: p.isError ?? null,
          mediaType: p.mediaType ?? null,
          url: p.url ?? null,
          attachment: p.attachment ?? null,
          filename: null,
          error: null,
        }));
        state.messages.push({
          id: input.id,
          role: "TOOL",
          content: parts,
          stepIndex: input.stepIndex ?? null,
          createdAt: input.createdAt,
          usage: null,
          finishedAt: null,
          finishReason: null,
          pickedUpAt: null,
          failure: null,
        });
        if (state.usage) state.usage.totalMessages += 1;
      },
    }),
    addToolOutput: global({
      description:
        "Add progressive output from a running tool. Appends a TEXT content part to an existing tool message.",
      input: {
        messageId: ph.OID({ required: true }),
        partId: ph.OID({ required: true }),
        toolCallId: ph.String({ required: true }),
        toolName: ph.String({ required: true }),
        text: ph.String({ required: true }),
      },
      errors: [MessageNotFoundError],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        msg.content.push({
          id: input.partId,
          type: "TEXT",
          text: input.text,
          toolCallId: input.toolCallId,
          toolName: input.toolName,
          args: null,
          result: null,
          isError: null,
          mediaType: null,
          url: null,
          attachment: null,
          filename: null,
          error: null,
        });
      },
    }),
  }),
});
