import type { FC, LazyExoticComponent } from "react";
import { describe, expectTypeOf, it } from "vitest";
import type { Action } from "./actions.js";
import type { DocumentDispatch } from "./dispatch.js";
import type { PHDocument } from "./documents.js";
import type { PHBaseState } from "./state.js";
import type { EditorModule, EditorProps } from "./types.js";

type NoteAction = Action & { type: "SET_TEXT"; input: { text: string } };
type NoteDocument = PHDocument<PHBaseState & { global: { text: string } }>;
type OtherAction = Action & { type: "SET_TOTAL"; input: { total: number } };
type OtherDocument = PHDocument<PHBaseState & { global: { total: number } }>;

type NoteComponent = EditorModule<NoteDocument, NoteAction>["Component"];

// `pnpm typecheck` enforces these; vitest only runs them.
describe("EditorProps", () => {
  it("lets a module typed for a document take an editor typed with plain EditorProps", () => {
    expectTypeOf<FC<EditorProps>>().toExtend<NoteComponent>();
    expectTypeOf<
      LazyExoticComponent<FC<EditorProps>>
    >().toExtend<NoteComponent>();
    expectTypeOf<
      FC<Partial<EditorProps> & { documentId?: string }>
    >().toExtend<NoteComponent>();
    expectTypeOf<
      FC<EditorProps<NoteDocument, NoteAction>>
    >().toExtend<NoteComponent>();
  });

  it("lets it take an editor typed for its document without an action type", () => {
    expectTypeOf<FC<EditorProps<NoteDocument>>>().toExtend<NoteComponent>();
  });

  it("rejects an editor typed for another document or its actions", () => {
    expectTypeOf<
      FC<EditorProps<OtherDocument, OtherAction>>
    >().not.toExtend<NoteComponent>();
    expectTypeOf<
      FC<EditorProps<OtherDocument>>
    >().not.toExtend<NoteComponent>();
    expectTypeOf<
      FC<EditorProps<NoteDocument, OtherAction>>
    >().not.toExtend<NoteComponent>();
    expectTypeOf<
      FC<EditorProps<NoteDocument, NoteAction | OtherAction>>
    >().not.toExtend<NoteComponent>();
  });

  it("checks what an editor dispatches", () => {
    const plain = (props: EditorProps, note: NoteAction) => {
      props.dispatch?.(note);
      // @ts-expect-error a string is not an action
      props.dispatch?.("SET_TEXT");
    };
    const forDocument = (
      props: EditorProps<NoteDocument>,
      note: NoteAction,
    ) => {
      props.dispatch(note);
      // @ts-expect-error a string is not an action
      props.dispatch("SET_TEXT");
    };
    const typed = (
      props: EditorProps<NoteDocument, NoteAction>,
      other: OtherAction,
    ) => {
      // @ts-expect-error another document's action
      props.dispatch(other);
    };
    expectTypeOf(plain).toBeFunction();
    expectTypeOf(forDocument).toBeFunction();
    expectTypeOf(typed).toBeFunction();
    expectTypeOf<
      EditorProps<NoteDocument, NoteAction>["dispatch"]
    >().toEqualTypeOf<DocumentDispatch<NoteAction>>();
  });
});
