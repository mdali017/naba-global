import { QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { createQueryClient } from "./query-client";

it("shows a new record, also when it was added while the list was still loading", async () => {
  const client = createQueryClient();
  const records = ["old"];
  const answers: (() => void)[] = [];
  // Reads the records at once, as the API does, and answers later.
  const queryFn = () => {
    const found = [...records];
    return new Promise<string[]>((resolve) => answers.push(() => resolve(found)));
  };
  const list = new QueryObserver(client, { queryKey: ["records"], queryFn });
  const leave = list.subscribe(() => undefined);

  records.push("new");
  const refreshed = client.invalidateQueries({ queryKey: ["records"] });
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  for (const answer of answers) answer();
  await refreshed;

  expect(list.getCurrentResult().data).toEqual(["old", "new"]);
  leave();
  client.clear();
});
