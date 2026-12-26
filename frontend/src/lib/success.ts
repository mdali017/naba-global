import type en from "@/messages/en.json";

/** What to tell someone after a change went through. */
export type SuccessText = Exclude<keyof typeof en.Success, "title">;
export type Success = { text: SuccessText; number?: string };

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      /** Shown when the change went through. Leave out when the screen says it in another way. */
      success?: SuccessText | ((result: never, input: never) => Success);
    };
  }
}

const steps = [
  "submit",
  "send-back",
  "approve",
  "post",
  "reverse",
  "cancel",
  "reject",
  "close",
  "review",
  "credit",
  "pay",
  "bounce",
] as const satisfies SuccessText[];

/** The text for a step of a document, by the last part of its address in the API. */
export const stepDone = (path: string): Success => ({
  text: steps.find((step) => step === path) ?? "saved",
});
