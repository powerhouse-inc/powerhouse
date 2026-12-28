import { ph } from "document-model";
import { proposalModel, Answer } from "../definition.js";
import { BlankAnswer } from "../errors.js";

export const proposalAmendments = proposalModel.module("amendments", {
  operations: ({ global }) => ({
    amendAnswer: global({
      input: Answer.fields,
      errors: [BlankAnswer],
      reduce(state, { question, text }, { errors }) {
        if (!text.trim()) {
          throw new errors.BlankAnswer(
            `The answer to ${question} cannot be blank.`,
          );
        }
        const answer = state.answers.find(
          (entry) => entry.question === question,
        );
        if (answer) answer.text = text;
        else state.answers.push({ question, text });
      },
    }),
  }),
});
