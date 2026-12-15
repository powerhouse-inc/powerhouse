/** Who may enter the environment, who waits at its gate, and who owns it. */
import { ph } from "document-model";
import { isAddress } from "../../patterns.js";
import { environmentModel, MAX_PEOPLE, MAX_WAITING } from "../definition.js";

const lower = (s: string) => s.toLowerCase();

export const environmentPeople = environmentModel.module("people", {
  operations: ({ global }) => ({
    invite: global({
      input: ph.input({
        fields: {
          address: ph.String({ required: true }),
          admin: ph.Boolean({ required: true }),
          by: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: {
        InvalidAddress: { code: "INVALID_ADDRESS" },
        IsOwner: { code: "IS_OWNER" },
        AlreadyInvited: { code: "ALREADY_INVITED" },
        TooManyPeople: { code: "TOO_MANY_PEOPLE" },
      },
      reduce(state, input, { errors }) {
        const address = lower(input.address);
        if (!isAddress(address))
          throw new errors.InvalidAddress(
            `${JSON.stringify(input.address)} is not an address.`,
          );
        if (address === state.owner)
          throw new errors.IsOwner(`${address} is the owner.`);
        if (state.people.some((p) => p.address === address))
          throw new errors.AlreadyInvited(`${address} is already invited.`);
        if (state.people.length >= MAX_PEOPLE)
          throw new errors.TooManyPeople(
            `An environment holds at most ${MAX_PEOPLE} people.`,
          );
        state.people.push({
          address,
          admin: input.admin,
          invitedBy: lower(input.by),
          invitedAt: input.at,
        });
        state.waiting = state.waiting.filter((w) => w.address !== address);
      },
    }),

    setPersonAdmin: global({
      input: ph.input({
        fields: {
          address: ph.String({ required: true }),
          admin: ph.Boolean({ required: true }),
        },
      }),
      errors: { UnknownPerson: { code: "UNKNOWN_PERSON" } },
      reduce(state, input, { errors }) {
        const person = state.people.find(
          (p) => p.address === lower(input.address),
        );
        if (person === undefined)
          throw new errors.UnknownPerson(
            `${lower(input.address)} is not invited.`,
          );
        person.admin = input.admin;
      },
    }),

    removePerson: global({
      input: ph.input({ fields: { address: ph.String({ required: true }) } }),
      errors: {
        IsOwner: { code: "IS_OWNER" },
        UnknownPerson: { code: "UNKNOWN_PERSON" },
      },
      reduce(state, input, { errors }) {
        const address = lower(input.address);
        if (address === state.owner)
          throw new errors.IsOwner(
            `${address} is the owner; hand the environment over first.`,
          );
        if (!state.people.some((p) => p.address === address))
          throw new errors.UnknownPerson(`${address} is not invited.`);
        state.people = state.people.filter((p) => p.address !== address);
      },
    }),

    addWaiting: global({
      input: ph.input({
        fields: {
          address: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: { InvalidAddress: { code: "INVALID_ADDRESS" } },
      reduce(state, input, { errors }) {
        const address = lower(input.address);
        if (!isAddress(address))
          throw new errors.InvalidAddress(
            `${JSON.stringify(input.address)} is not an address.`,
          );
        const known =
          address === state.owner ||
          state.people.some((p) => p.address === address) ||
          state.waiting.some((w) => w.address === address);
        if (known) return;
        state.waiting.push({ address, at: input.at });
        if (state.waiting.length > MAX_WAITING)
          state.waiting = state.waiting.slice(-MAX_WAITING);
      },
    }),

    dismissWaiting: global({
      input: ph.input({ fields: { address: ph.String({ required: true }) } }),
      reduce(state, input) {
        state.waiting = state.waiting.filter(
          (w) => w.address !== lower(input.address),
        );
      },
    }),

    transferOwnership: global({
      input: ph.input({
        fields: {
          to: ph.String({ required: true }),
          at: ph.DateTime({ required: true }),
        },
      }),
      errors: {
        InvalidAddress: { code: "INVALID_ADDRESS" },
        AlreadyOwner: { code: "ALREADY_OWNER" },
      },
      reduce(state, input, { errors }) {
        const to = lower(input.to);
        if (!isAddress(to))
          throw new errors.InvalidAddress(
            `${JSON.stringify(input.to)} is not an address.`,
          );
        if (to === state.owner)
          throw new errors.AlreadyOwner(`${to} is already the owner.`);
        const previous = state.owner;
        state.people = state.people.filter((p) => p.address !== to);
        state.waiting = state.waiting.filter((w) => w.address !== to);
        // The previous owner stays, as an admin the new owner can remove.
        state.people.push({
          address: previous,
          admin: true,
          invitedBy: to,
          invitedAt: input.at,
        });
        state.owner = to;
      },
    }),
  }),
});
