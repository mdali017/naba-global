import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { api, apiPage } from "./api-client";
import { stepDone, type Success } from "./success";
import { pickParams } from "./use-list-params";

const commonParams = ["search", "status", "supplierId", "dealerId", "from", "to", "sort", "order"];

export type ActionInput = { path: string; body?: object };
type NewDocument = { id: string; number: string };

/**
 * The calls every document has: a list, one document, save, and actions such as post or reverse.
 * `name` is its address in the API, such as "goods-receipts".
 */
export function documentApi<Row, Detail, Input>(name: string, filters: string[] = []) {
  /** One posting can change stock, orders, bills and balances, so everything is fetched again. */
  function useChange<Value, Result>(
    change: (value: Value) => Promise<Result>,
    success: "saved" | ((result: Result, value: Value) => Success),
  ) {
    const client = useQueryClient();
    return useMutation({
      mutationFn: change,
      meta: { success },
      onSuccess: () => void client.invalidateQueries(),
    });
  }

  return {
    useList: (params: URLSearchParams) => {
      const query = pickParams(params, [...commonParams, ...filters, "page"]);
      return useQuery({
        queryKey: [name, "list", query],
        queryFn: () => apiPage<Row>(`/${name}?${query}`),
        placeholderData: keepPreviousData,
      });
    },
    useExportPath: (params: URLSearchParams) => {
      const query = new URLSearchParams(pickParams(params, [...commonParams, ...filters]));
      query.set("language", useLocale());
      return `/${name}/export?${query}`;
    },
    useOne: (id: string) =>
      useQuery({ queryKey: [name, "one", id], queryFn: () => api<Detail>(`/${name}/${id}`) }),
    useCreate: () =>
      useChange(
        (body: Input & { id: string }) => api<NewDocument>(`/${name}`, { method: "POST", body }),
        ({ number }) => ({ text: "savedNumber", number }),
      ),
    useUpdate: (id: string) =>
      useChange((body: Input) => api(`/${name}/${id}`, { method: "PATCH", body }), "saved"),
    useAct: (id: string) =>
      useChange(
        ({ path, body = {} }: ActionInput) =>
          api(`/${name}/${id}/${path}`, { method: "POST", body }),
        (_result, { path }) => stepDone(path),
      ),
  };
}
