import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "./query-client";
import { stepDone, type Success } from "./success";

/** Makes a change that works, or fails, and returns what was said about it. */
async function saidAfter(meta: object | undefined, change = async () => ({ number: "PO-1" })) {
  const tell = vi.fn<(success: Success) => void>();
  const client = createQueryClient(tell);
  const mutation = client.getMutationCache().build(client, { mutationFn: change, meta, retry: false });
  await mutation.execute(undefined).catch(() => {});
  return tell.mock.calls.map(([success]) => success);
}

describe("the message about a saved change", () => {
  it("says the text of the change", async () => {
    expect(await saidAfter({ success: "added" })).toEqual([{ text: "added" }]);
  });

  it("can use what the API answered", async () => {
    const success = ({ number }: { number: string }) => ({ text: "savedNumber", number });
    expect(await saidAfter({ success })).toEqual([{ text: "savedNumber", number: "PO-1" }]);
  });

  it("stays away when the change failed, or says so by itself", async () => {
    const fail = async () => {
      throw new Error("refused");
    };
    expect(await saidAfter({ success: "added" }, fail)).toEqual([]);
    expect(await saidAfter(undefined)).toEqual([]);
    expect(await saidAfter({ success: undefined })).toEqual([]);
  });

  it("names the step of a document, and has words for an unusual one", () => {
    expect(stepDone("approve")).toEqual({ text: "approve" });
    expect(stepDone("costs")).toEqual({ text: "saved" });
  });
});
