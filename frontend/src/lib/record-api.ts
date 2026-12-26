import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { api, apiPage } from "./api-client";
import type { SuccessText } from "./success";
import { pickParams } from "./use-list-params";

const commonParams = ["search", "status", "sort", "order"];

/**
 * The calls every kind of record has: a list, one record, save, delete and the export address.
 * `name` is the module's address, such as "dealers".
 */
export function recordApi<Row, Detail, Input>(name: string, filters: string[] = []) {
  const listParams = [...commonParams, ...filters];

  function useChange<Value, Result>(
    change: (value: Value) => Promise<Result>,
    success: SuccessText = "saved",
  ) {
    const client = useQueryClient();
    return useMutation({
      mutationFn: change,
      meta: { success },
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: [name] });
        // Saving can add to the lists, and linking an employee changes the users.
        void client.invalidateQueries({ queryKey: ["masters"] });
        void client.invalidateQueries({ queryKey: ["users"] });
      },
    });
  }

  return {
    useList: (params: URLSearchParams) => {
      const query = pickParams(params, [...listParams, "page"]);
      return useQuery({
        queryKey: [name, "list", query],
        queryFn: () => apiPage<Row>(`/${name}?${query}`),
        placeholderData: keepPreviousData,
      });
    },
    useOne: (id: string) =>
      useQuery({ queryKey: [name, "one", id], queryFn: () => api<Detail>(`/${name}/${id}`) }),
    /** Without an id it adds a new record and returns its id. */
    useSave: (id?: string) =>
      useChange(
        (body: Input) =>
          id
            ? api(`/${name}/${id}`, { method: "PATCH", body }).then(() => ({ id }))
            : api<{ id: string }>(`/${name}`, { method: "POST", body }),
        id ? "saved" : "added",
      ),
    useRemove: () =>
      useChange((id: string) => api(`/${name}/${id}`, { method: "DELETE" }), "deleted"),
    /** For any other change of one record, such as its picture. */
    useChange,
    useExportPath: (params: URLSearchParams) => {
      const locale = useLocale();
      const query = new URLSearchParams(pickParams(params, listParams));
      query.set("language", locale);
      return `/${name}/export?${query}`;
    },
  };
}
